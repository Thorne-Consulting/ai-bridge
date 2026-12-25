import type { AuthProps } from "@ai-bridge/auth-core";
import { createMcpWorker } from "@ai-bridge/mcp-kit";
import { KIMAI_SCOPES, kimaiAuthHandler } from "./auth";
import { createKimaiServer } from "./tools";
import type { Env } from "./types";

export default createMcpWorker<Env, AuthProps>({
  resourceName: "Kimai Time Tracking MCP Server",
  scopesSupported: KIMAI_SCOPES,
  defaultHandler: kimaiAuthHandler,
  createServer: createKimaiServer,
});
