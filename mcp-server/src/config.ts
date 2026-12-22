export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
export const GOOGLE_CHAT_API_BASE = "https://chat.googleapis.com/v1";

/**
 * Minimal Google OAuth 2.0 scopes required to identify the developer
 * and list spaces + post messages in Google Chat on their behalf.
 */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/chat.spaces.readonly",
  "https://www.googleapis.com/auth/chat.messages.create",
] as const;

export const OAUTH_STATE_KV_PREFIX = "oauth_state:";
export const GOOGLE_TOKENS_KV_PREFIX = "google_tokens:";

export const OAUTH_CSRF_COOKIE = "gchat_mcp_csrf";
export const OAUTH_STATE_COOKIE = "gchat_mcp_state";

export const OAUTH_STATE_TTL_SECONDS = 600; // 10 minutes
export const TOKEN_REFRESH_BUFFER_MS = 60_000; // Refresh 60s before expiry
export const MAX_SPACE_PAGES = 20;
export const DEFAULT_SPACE_PAGE_SIZE = 100;
export const MAX_MESSAGE_LENGTH = 32_000;
