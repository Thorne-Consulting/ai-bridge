import type { AuthProps } from "@ai-bridge/auth-core";
import { createMcpWorker } from "@ai-bridge/mcp-kit";
import { OUTLINE_SCOPES, outlineAuthHandler } from "./auth";
import { createOutlineServer } from "./tools";
import type { Env } from "./types";

export default createMcpWorker<Env, AuthProps>({
  resourceName: "Outline Docs MCP Server",
  scopesSupported: OUTLINE_SCOPES,
  defaultHandler: outlineAuthHandler,
  createServer: createOutlineServer,
});
