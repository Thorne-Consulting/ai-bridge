import type { BaseAuthEnv } from "@ai-bridge/auth-core";
import type { McpWorkerEnv } from "@ai-bridge/mcp-kit";

export interface Env extends BaseAuthEnv, McpWorkerEnv {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Optional Google Workspace domain restriction (e.g., "company.com"). */
  ALLOWED_HOSTED_DOMAIN?: string;
  /** Optional GitHub token for `check_updates`. Read-only access to public repositories is enough. */
  GITHUB_TOKEN?: string;
}

export interface ChatSpace {
  name: string;
  displayName: string;
  spaceType: string;
}

export interface ImageAttachmentInput {
  filename: string;
  mimeType?: string;
  /** Base64-encoded image bytes (raw base64 or data: URI). Legacy fallback; prefer create_upload_urls. */
  base64?: string;
  /** Public HTTPS URL to fetch media bytes from (private/metadata IPs blocked). */
  url?: string;
}

export interface UploadedAttachment {
  filename: string;
  attachmentUploadToken: string;
}

export interface SendMessageOptions {
  /** Pre-uploaded attachment tokens from PUT /attachments/upload (fastest path for images & videos). */
  attachmentTokens?: UploadedAttachment[];
  /** Optional HTTPS URLs or legacy base64 images to upload during send_message. */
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
