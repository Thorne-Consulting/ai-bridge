import type { AuthProps } from "@ai-bridge/auth-core";
import { createMcpWorker } from "@ai-bridge/mcp-kit";
import { GOOGLE_SCOPES, googleOAuthHandler } from "./auth";
import { createGoogleChatServer } from "./tools";
import type { Env } from "./types";

export default createMcpWorker<Env, AuthProps>({
  resourceName: "Google Chat MCP Server",
  scopesSupported: GOOGLE_SCOPES,
  defaultHandler: googleOAuthHandler,
  createServer: createGoogleChatServer,
});
