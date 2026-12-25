import { createTokenLinkHandler, getStoredApiToken } from "@ai-bridge/auth-core";
import { getMe } from "./client";
import type { Env } from "./types";

const TOKEN_KEY_PREFIX = "kimai_tokens:";

export const KIMAI_SCOPES = ["kimai:read", "kimai:write"] as const;

export function getKimaiApiToken(env: Env, userId: string): Promise<string> {
  return getStoredApiToken(env, userId, TOKEN_KEY_PREFIX);
}

export const kimaiAuthHandler = createTokenLinkHandler<Env>({
  serviceName: "kimai-mcp-server",
  displayName: "Kimai Time Tracking MCP",
  tokenFieldLabel: "Kimai 2 API Token",
  keyPrefix: TOKEN_KEY_PREFIX,
  instructionsHtml:
    "In Kimai, open your <strong>Profile → API Access</strong> and create a Bearer API token. Paste it below once to connect.",
  async verifyToken(apiToken, env) {
    if (!env.KIMAI_BASE_URL) {
      throw new Error("KIMAI_BASE_URL is not configured on the Worker.");
    }
    const user = await getMe(env.KIMAI_BASE_URL, apiToken);
    return {
      userId: String(user.id),
      email: user.email ?? `${user.username}@kimai.local`,
      name: user.alias ?? user.username,
    };
  },
});
