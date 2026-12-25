import type { BaseAuthEnv } from "@ai-bridge/auth-core";
import type { McpWorkerEnv } from "@ai-bridge/mcp-kit";

export interface Env extends BaseAuthEnv, McpWorkerEnv {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Optional Google Workspace domain restriction (e.g. "mythorneai.com"). */
  ALLOWED_HOSTED_DOMAIN?: string;
  /** Upstream official Google Calendar MCP endpoint. */
  GOOGLE_CALENDAR_MCP_URL?: string;
}
