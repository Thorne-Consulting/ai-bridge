import { createTokenLinkHandler, getStoredApiToken } from "@ai-bridge/auth-core";
import { getAuthInfo } from "./client";
import type { Env } from "./types";

const TOKEN_KEY_PREFIX = "outline_tokens:";

export const OUTLINE_SCOPES = ["outline:read", "outline:write"] as const;

export function getOutlineApiToken(env: Env, userId: string): Promise<string> {
  return getStoredApiToken(env, userId, TOKEN_KEY_PREFIX);
}

export const outlineAuthHandler = createTokenLinkHandler<Env>({
  serviceName: "outline-mcp-server",
  displayName: "Outline Docs MCP",
  tokenFieldLabel: "Outline API Token",
  keyPrefix: TOKEN_KEY_PREFIX,
  instructionsHtml:
    "In Outline, open <strong>Settings → API &amp; Apps → New API Key</strong>. Paste the token below once to connect.",
  async verifyToken(apiToken, env) {
    if (!env.OUTLINE_BASE_URL) {
      throw new Error("OUTLINE_BASE_URL is not configured on the Worker.");
    }
    const info = await getAuthInfo(env.OUTLINE_BASE_URL, apiToken);
    return {
      userId: info.user.id,
      email: info.user.email,
      name: info.user.name,
    };
  },
});
