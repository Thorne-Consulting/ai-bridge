import type { AuthProps } from "@ai-bridge/auth-core";
import { createMcpWorker } from "@ai-bridge/mcp-kit";
import { GITHUB_SCOPES, githubAuthHandler } from "./auth";
import { createGitHubServer } from "./tools";
import type { Env } from "./types";

export default createMcpWorker<Env, AuthProps>({
  resourceName: "GitHub MCP Server",
  scopesSupported: GITHUB_SCOPES,
  defaultHandler: githubAuthHandler,
  createServer: createGitHubServer,
});
