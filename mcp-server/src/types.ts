import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  COOKIE_ENCRYPTION_KEY: string;
  /** Optional Google Workspace domain restriction (e.g., "company.com"). */
  ALLOWED_HOSTED_DOMAIN?: string;
  /**
   * Canonical RFC 9728 HTTPS URL of the MCP endpoint, e.g.
   * "https://gchat-mcp-server.<SUBDOMAIN>.workers.dev/mcp".
   * Recommended in production; falls back to `<request.origin>/mcp` for local dev.
   */
  MCP_RESOURCE_URL?: string;
}

/**
 * Non-sensitive user identity properties embedded in the Worker-issued
 * OAuth grant. Mutable Google access/refresh tokens live encrypted in OAUTH_KV
 * so background token refreshes persist across requests.
 */
export interface AuthProps {
  userId: string;
  email: string;
  name: string;
}

export interface StoredGoogleTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix epoch milliseconds
  scope?: string;
  updatedAt: number;
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
  id_token?: string;
}

export interface GoogleUserInfo {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  hd?: string;
}

export interface PendingOAuthState {
  oauthReqInfo: AuthRequest;
  codeVerifier: string;
  createdAt: number;
}

export interface ChatSpace {
  name: string;
  displayName: string;
  spaceType: string;
}

export interface SentMessage {
  messageId: string;
  spaceName: string;
  createTime: string;
  threadName?: string;
}
