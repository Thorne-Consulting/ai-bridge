import {
  createOAuthProxyHandler,
  getValidOAuthAccessToken,
  type UpstreamTokenResponse,
  type UpstreamUserProfile,
} from "@ai-bridge/auth-core";
import type { Env } from "./types";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const TOKEN_KEY_PREFIX = "gcal_tokens:";

export const GOOGLE_CALENDAR_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
] as const;

class GoogleOAuthError extends Error {
  constructor(
    message: string,
    public readonly oauthErrorCode?: string
  ) {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

async function postGoogleToken(params: URLSearchParams, action: string): Promise<UpstreamTokenResponse> {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  if (!response.ok) {
    const raw = await response.text();
    let code: string | undefined;
    let description = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; error_description?: string };
      code = parsed.error;
      description = parsed.error_description ?? parsed.error ?? raw;
    } catch {
      // keep raw
    }
    throw new GoogleOAuthError(`Google token ${action} failed (${response.status}): ${description}`, code);
  }

  return (await response.json()) as UpstreamTokenResponse;
}

async function fetchGoogleUserProfile(accessToken: string): Promise<UpstreamUserProfile> {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new GoogleOAuthError(`Failed to fetch Google user profile (${response.status}).`);
  }
  const user = (await response.json()) as {
    sub: string;
    email: string;
    email_verified?: boolean;
    name?: string;
    hd?: string;
  };
  return {
    userId: user.sub,
    email: user.email,
    name: user.name ?? user.email,
    emailVerified: user.email_verified,
    hostedDomain: user.hd,
  };
}

export function getValidGoogleCalendarAccessToken(env: Env, userId: string): Promise<string> {
  return getValidOAuthAccessToken({
    env,
    userId,
    keyPrefix: TOKEN_KEY_PREFIX,
    refreshToken: (refreshToken, currentEnv) =>
      postGoogleToken(
        new URLSearchParams({
          client_id: currentEnv.GOOGLE_CLIENT_ID,
          client_secret: currentEnv.GOOGLE_CLIENT_SECRET,
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        }),
        "refresh"
      ),
    isInvalidGrant: (error) =>
      error instanceof GoogleOAuthError && error.oauthErrorCode === "invalid_grant",
  });
}

export const googleCalendarAuthHandler = createOAuthProxyHandler<Env>({
  serviceName: "gcal-mcp-server",
  displayName: "Google Calendar MCP",
  providerLabel: "Google Workspace",
  formActionOrigin: "https://accounts.google.com",
  keyPrefix: TOKEN_KEY_PREFIX,
  requireRefreshToken: true,
  permissionBullets: [
    "View your Google Workspace profile (email and name)",
    "View your Google Calendars and events",
    "Create, update, respond to, or delete events you confirm",
  ],
  validateConfig(env) {
    if (!env.GOOGLE_CLIENT_ID) return "GOOGLE_CLIENT_ID secret is not configured.";
    if (!env.GOOGLE_CLIENT_SECRET) return "GOOGLE_CLIENT_SECRET secret is not configured.";
    if (!env.COOKIE_ENCRYPTION_KEY) return "COOKIE_ENCRYPTION_KEY secret is not configured.";
    return null;
  },
  getAllowedHostedDomain: (env) => env.ALLOWED_HOSTED_DOMAIN?.trim() || undefined,
  buildAuthUrl({ env, redirectUri, state, codeChallenge }) {
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", GOOGLE_CALENDAR_SCOPES.join(" "));
    url.searchParams.set("state", state);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "false");
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    if (env.ALLOWED_HOSTED_DOMAIN) {
      url.searchParams.set("hd", env.ALLOWED_HOSTED_DOMAIN);
    }
    return url.toString();
  },
  exchangeCode: ({ env, code, codeVerifier, redirectUri }) =>
    postGoogleToken(
      new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
      "exchange"
    ),
  fetchUserProfile: (accessToken) => fetchGoogleUserProfile(accessToken),
});
