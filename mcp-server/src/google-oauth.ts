import {
  GOOGLE_AUTH_URL,
  GOOGLE_SCOPES,
  GOOGLE_TOKEN_URL,
  GOOGLE_TOKENS_KV_PREFIX,
  GOOGLE_USERINFO_URL,
  TOKEN_REFRESH_BUFFER_MS,
} from "./config";
import { decryptJson, encryptJson } from "./crypto";
import type {
  Env,
  GoogleTokenResponse,
  GoogleUserInfo,
  StoredGoogleTokens,
} from "./types";

export class GoogleOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly oauthErrorCode?: string
  ) {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

export class GoogleReauthRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleReauthRequiredError";
  }
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  hostedDomain?: string;
}): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_SCOPES.join(" "));
  url.searchParams.set("state", params.state);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "false");
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");

  if (params.hostedDomain) {
    url.searchParams.set("hd", params.hostedDomain);
  }

  return url.toString();
}

interface GoogleErrorBody {
  error?: string;
  error_description?: string;
}

function parseGoogleOAuthError(bodyText: string): GoogleErrorBody {
  try {
    return JSON.parse(bodyText) as GoogleErrorBody;
  } catch {
    return {};
  }
}

export async function exchangeCodeForTokens(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    grant_type: "authorization_code",
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    const raw = await response.text();
    const parsed = parseGoogleOAuthError(raw);
    throw new GoogleOAuthError(
      `Google token exchange failed (${response.status}): ${parsed.error_description ?? parsed.error ?? raw}`,
      response.status,
      parsed.error
    );
  }

  return (await response.json()) as GoogleTokenResponse;
}

export async function refreshGoogleAccessToken(params: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    refresh_token: params.refreshToken,
    grant_type: "refresh_token",
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    const raw = await response.text();
    const parsed = parseGoogleOAuthError(raw);
    throw new GoogleOAuthError(
      `Google token refresh failed (${response.status}): ${parsed.error_description ?? parsed.error ?? raw}`,
      response.status,
      parsed.error
    );
  }

  return (await response.json()) as GoogleTokenResponse;
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo> {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const raw = await response.text();
    throw new GoogleOAuthError(
      `Failed to fetch Google user profile (${response.status}): ${raw}`,
      response.status
    );
  }

  const user = (await response.json()) as GoogleUserInfo;
  if (!user.sub || !user.email) {
    throw new GoogleOAuthError("Google userinfo response missing required sub or email claim.");
  }
  return user;
}

function tokensKvKey(userId: string): string {
  return `${GOOGLE_TOKENS_KV_PREFIX}${userId}`;
}

async function readStoredGoogleTokens(
  env: Env,
  userId: string
): Promise<StoredGoogleTokens | null> {
  const encrypted = await env.OAUTH_KV.get(tokensKvKey(userId));
  if (!encrypted) {
    return null;
  }
  return decryptJson<StoredGoogleTokens>(env.COOKIE_ENCRYPTION_KEY, encrypted);
}

export async function storeGoogleTokens(
  env: Env,
  userId: string,
  tokenResponse: GoogleTokenResponse
): Promise<StoredGoogleTokens> {
  const existing = await readStoredGoogleTokens(env, userId).catch(() => null);
  const refreshToken = tokenResponse.refresh_token ?? existing?.refreshToken;

  if (!refreshToken) {
    throw new GoogleOAuthError(
      "Google did not return a refresh_token. Revoke access at https://myaccount.google.com/permissions and sign in again."
    );
  }

  const stored: StoredGoogleTokens = {
    accessToken: tokenResponse.access_token,
    refreshToken,
    expiresAt: Date.now() + tokenResponse.expires_in * 1000,
    scope: tokenResponse.scope ?? existing?.scope,
    updatedAt: Date.now(),
  };

  const encrypted = await encryptJson(env.COOKIE_ENCRYPTION_KEY, stored);
  await env.OAUTH_KV.put(tokensKvKey(userId), encrypted);
  return stored;
}

/**
 * Returns a valid Google OAuth access token for `userId`, transparently
 * refreshing it via Google's token endpoint when expired or within 60s of expiry.
 */
export async function getValidGoogleAccessToken(env: Env, userId: string): Promise<string> {
  const stored = await readStoredGoogleTokens(env, userId);
  if (!stored) {
    throw new GoogleReauthRequiredError(
      "No Google credentials found for your account. Please run /mcp in Claude Code and re-authenticate."
    );
  }

  if (stored.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS) {
    return stored.accessToken;
  }

  try {
    const refreshed = await refreshGoogleAccessToken({
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      refreshToken: stored.refreshToken,
    });

    const updated = await storeGoogleTokens(env, userId, refreshed);
    return updated.accessToken;
  } catch (error) {
    if (error instanceof GoogleOAuthError && error.oauthErrorCode === "invalid_grant") {
      await env.OAUTH_KV.delete(tokensKvKey(userId));
      throw new GoogleReauthRequiredError(
        "Your Google Workspace session has expired or been revoked. Please run /mcp in Claude Code and click Authenticate."
      );
    }
    throw error;
  }
}
