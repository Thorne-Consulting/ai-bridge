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

export interface ImageAttachmentInput {
  filename: string;
  mimeType?: string;
  /** Base64-encoded image bytes (raw base64 or data: URI). */
  base64?: string;
  /** Public HTTPS URL to fetch image bytes from (private/metadata IPs blocked). */
  url?: string;
}

export interface UploadedAttachment {
  filename: string;
  attachmentUploadToken: string;
}

export interface SendMessageOptions {
  images?: ImageAttachmentInput[];
  threadName?: string;
  formatMarkdown?: boolean;
}

export interface SentMessage {
  messageId: string;
  spaceName: string;
  createTime: string;
  threadName?: string;
  attachmentCount: number;
  text: string;
}
