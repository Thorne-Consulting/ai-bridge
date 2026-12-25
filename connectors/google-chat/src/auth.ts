import {
  createOAuthProxyHandler,
  getValidOAuthAccessToken,
  type UpstreamTokenResponse,
  type UpstreamUserProfile,
} from "@ai-bridge/auth-core";
import {
  MAX_DIRECT_UPLOAD_BYTES,
  SPACE_NAME_REGEX,
  uploadAttachmentStream,
} from "./client";
import type { Env } from "./types";
import { UPLOAD_NONCE_KV_PREFIX, verifyUploadTicket } from "./upload-ticket";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const TOKEN_KEY_PREFIX = "google_tokens:";

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/chat.spaces.readonly",
  "https://www.googleapis.com/auth/chat.messages.create",
] as const;

class GoogleOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly oauthErrorCode?: string
  ) {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

interface GoogleErrorBody {
  error?: string;
  error_description?: string;
}

function parseGoogleOAuthError(raw: string): GoogleErrorBody {
  try {
    return JSON.parse(raw) as GoogleErrorBody;
  } catch {
    return {};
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
    const parsed = parseGoogleOAuthError(raw);
    throw new GoogleOAuthError(
      `Google token ${action} failed (${response.status}): ${parsed.error_description ?? parsed.error ?? raw}`,
      response.status,
      parsed.error
    );
  }

  return (await response.json()) as UpstreamTokenResponse;
}

interface GoogleUserInfo {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  hd?: string;
}

async function fetchGoogleUserProfile(accessToken: string): Promise<UpstreamUserProfile> {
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

  return {
    userId: user.sub,
    email: user.email,
    name: user.name ?? user.email,
    emailVerified: user.email_verified,
    hostedDomain: user.hd,
  };
}

export function getValidGoogleAccessToken(env: Env, userId: string): Promise<string> {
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

const baseOAuthHandler = createOAuthProxyHandler<Env>({
  serviceName: "gchat-mcp-server",
  displayName: "Google Chat MCP",
  providerLabel: "Google Workspace",
  formActionOrigin: "https://accounts.google.com",
  keyPrefix: TOKEN_KEY_PREFIX,
  requireRefreshToken: true,
  permissionBullets: [
    "View your Google Workspace profile (email and name)",
    "List Google Chat spaces you belong to",
    "Send messages and upload images/videos to spaces you confirm",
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
    url.searchParams.set("scope", GOOGLE_SCOPES.join(" "));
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

async function handleDirectMediaUpload(request: Request, env: Env): Promise<Response> {
  if (request.method !== "PUT" && request.method !== "POST") {
    return Response.json({ error: "Method Not Allowed. Use PUT with raw binary body." }, { status: 405 });
  }

  const url = new URL(request.url);
  const ticketParam = url.searchParams.get("ticket");
  if (!ticketParam) {
    return Response.json({ error: "Missing upload ticket." }, { status: 401 });
  }

  let ticket;
  try {
    ticket = await verifyUploadTicket(env.COOKIE_ENCRYPTION_KEY, ticketParam);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid upload ticket.";
    return Response.json({ error: message }, { status: 401 });
  }

  if (!SPACE_NAME_REGEX.test(ticket.spaceName)) {
    return Response.json({ error: "Invalid space_name in upload ticket." }, { status: 400 });
  }

  // Single-use nonce enforcement (prevents replay)
  const nonceKey = `${UPLOAD_NONCE_KV_PREFIX}${ticket.nonce}`;
  const storedNonce = await env.OAUTH_KV.get(nonceKey);
  if (!storedNonce) {
    return Response.json(
      { error: "Upload ticket was already used or expired. Call create_upload_urls again." },
      { status: 401 }
    );
  }
  await env.OAUTH_KV.delete(nonceKey);

  if (!request.body) {
    return Response.json({ error: "Empty upload body." }, { status: 400 });
  }

  const rawContentLength = request.headers.get("content-length");
  const contentLength = rawContentLength ? Number(rawContentLength) : undefined;
  if (contentLength !== undefined && (!Number.isFinite(contentLength) || contentLength <= 0)) {
    return Response.json({ error: "Invalid Content-Length header." }, { status: 400 });
  }
  if (contentLength !== undefined && contentLength > MAX_DIRECT_UPLOAD_BYTES) {
    return Response.json(
      { error: "File exceeds Google Chat's 200 MB attachment limit." },
      { status: 413 }
    );
  }

  try {
    const accessToken = await getValidGoogleAccessToken(env, ticket.userId);
    const uploaded = await uploadAttachmentStream(accessToken, ticket.spaceName, {
      filename: ticket.filename,
      mimeType: ticket.mimeType,
      stream: request.body,
      contentLength,
    });

    return Response.json({
      filename: uploaded.filename,
      mimeType: ticket.mimeType,
      attachmentUploadToken: uploaded.attachmentUploadToken,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to upload media to Google Chat.";
    return Response.json({ error: message }, { status: 502 });
  }
}

export const googleOAuthHandler: ExportedHandler<Env> = {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/attachments/upload") {
      return handleDirectMediaUpload(request, env);
    }
    return baseOAuthHandler.fetch!(request, env, ctx);
  },
};
