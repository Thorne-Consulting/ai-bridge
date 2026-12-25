import type { AuthProps } from "@ai-bridge/auth-core";
import { createMcpProxyWorker } from "@ai-bridge/mcp-kit";
import {
  GOOGLE_CALENDAR_SCOPES,
  getValidGoogleCalendarAccessToken,
  googleCalendarAuthHandler,
} from "./auth";
import type { Env } from "./types";

const DEFAULT_GCAL_MCP_URL = "https://calendarmcp.googleapis.com/mcp/v1";

export default createMcpProxyWorker<Env, AuthProps>({
  resourceName: "Google Calendar MCP Server",
  scopesSupported: GOOGLE_CALENDAR_SCOPES,
  defaultHandler: googleCalendarAuthHandler,
  upstreamUrl: (env) => env.GOOGLE_CALENDAR_MCP_URL?.trim() || DEFAULT_GCAL_MCP_URL,
  getAccessToken: (env, props) => getValidGoogleCalendarAccessToken(env, props.userId),
});
