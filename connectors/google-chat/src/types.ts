import type { BaseAuthEnv } from "@ai-bridge/auth-core";
import type { McpWorkerEnv } from "@ai-bridge/mcp-kit";

export interface Env extends BaseAuthEnv, McpWorkerEnv {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Optional Google Workspace domain restriction (e.g., "company.com"). */
  ALLOWED_HOSTED_DOMAIN?: string;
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
