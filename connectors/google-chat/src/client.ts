import { normalizeGoogleChatMarkdown } from "./markdown";
import type {
  ChatSpace,
  ImageAttachmentInput,
  SendMessageOptions,
  SentMessage,
  UploadedAttachment,
} from "./types";

const GOOGLE_CHAT_API_BASE = "https://chat.googleapis.com/v1";
const GOOGLE_CHAT_UPLOAD_BASE = "https://chat.googleapis.com/upload/v1";

const SPACE_NAME_REGEX = /^spaces\/[a-zA-Z0-9_-]+$/;
const THREAD_NAME_REGEX = /^spaces\/[a-zA-Z0-9_-]+\/threads\/[a-zA-Z0-9_-]+$/;

const MAX_SPACE_PAGES = 20;
const DEFAULT_SPACE_PAGE_SIZE = 100;
const MAX_MESSAGE_LENGTH = 32_000;
const MAX_ATTACHMENTS = 10;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB per image inside Worker memory

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

export class GoogleChatApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly apiReason?: string
  ) {
    super(message);
    this.name = "GoogleChatApiError";
  }
}

interface GoogleApiErrorEnvelope {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function parseGoogleChatError(
  status: number,
  rawBody: string,
  action: "list_spaces" | "send_message" | "upload_attachment",
  spaceName?: string
): GoogleChatApiError {
  let detail = rawBody.trim();
  let reason: string | undefined;

  try {
    const parsed = JSON.parse(rawBody) as GoogleApiErrorEnvelope;
    if (parsed.error?.message) {
      detail = parsed.error.message;
    }
    reason = parsed.error?.status;
  } catch {
    // Keep raw text fallback
  }

  const target = spaceName ? ` (${spaceName})` : "";

  switch (status) {
    case 400:
      return new GoogleChatApiError(
        `Google Chat rejected the ${action} request${target} (400 Bad Request): ${detail}. ` +
          `Verify that space_name matches "spaces/<ID>", image attachments are valid, and the Markdown text is under ${MAX_MESSAGE_LENGTH} characters.`,
        status,
        reason
      );
    case 401:
      return new GoogleChatApiError(
        `Google Chat authentication failed${target} (401 Unauthorized): ${detail}. ` +
          `Please run /mcp in Claude Code and re-authenticate with Google Workspace.`,
        status,
        reason
      );
    case 403:
      return new GoogleChatApiError(
        `Permission denied calling Google Chat ${action}${target} (403 Forbidden): ${detail}. ` +
          `Check that: (1) chat.googleapis.com is enabled and the Chat App card is saved in Google Cloud Console, ` +
          `(2) you are a member of the target space with permission to post, and ` +
          `(3) your Google Workspace admin allows this OAuth app.`,
        status,
        reason
      );
    case 404:
      if (/chat app not found/i.test(detail)) {
        return new GoogleChatApiError(
          `Google Chat app not configured in the OAuth client's Google Cloud project${target} (404 Not Found): ${detail}. ` +
            `Open Google Cloud Console -> APIs & Services -> Google Chat API -> Configuration, fill in App name and Description, turn off Interactive features if unused, and click Save.`,
          status,
          reason
        );
      }
      return new GoogleChatApiError(
        `Google Chat resource not found during ${action}${target} (404 Not Found): ${detail}. ` +
          `Call list_spaces to confirm the exact space_name.`,
        status,
        reason
      );
    case 429:
      return new GoogleChatApiError(
        `Google Chat API rate limit exceeded during ${action}${target} (429 Too Many Requests): ${detail}. ` +
          `Please wait a moment and try again.`,
        status,
        reason
      );
    default:
      return new GoogleChatApiError(
        `Google Chat API error during ${action}${target} (${status}): ${detail}`,
        status,
        reason
      );
  }
}

interface RawListSpacesResponse {
  spaces?: Array<{
    name?: string;
    displayName?: string;
    spaceType?: string;
    type?: string;
  }>;
  nextPageToken?: string;
}

export async function listSpaces(
  accessToken: string,
  options?: { filter?: string; pageSize?: number }
): Promise<{ spaces: ChatSpace[]; truncated: boolean }> {
  const spaces: ChatSpace[] = [];
  const pageSize = Math.min(Math.max(options?.pageSize ?? DEFAULT_SPACE_PAGE_SIZE, 1), 1000);
  let pageToken: string | undefined;
  let truncated = false;

  for (let page = 0; page < MAX_SPACE_PAGES; page++) {
    const url = new URL(`${GOOGLE_CHAT_API_BASE}/spaces`);
    url.searchParams.set("pageSize", String(pageSize));
    if (options?.filter) {
      url.searchParams.set("filter", options.filter);
    }
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw parseGoogleChatError(response.status, await response.text(), "list_spaces");
    }

    const data = (await response.json()) as RawListSpacesResponse;
    for (const space of data.spaces ?? []) {
      if (!space.name) continue;
      spaces.push({
        name: space.name,
        displayName: space.displayName ?? "(Unnamed Space / DM)",
        spaceType: space.spaceType ?? space.type ?? "SPACE_TYPE_UNSPECIFIED",
      });
    }

    if (!data.nextPageToken) break;
    if (page === MAX_SPACE_PAGES - 1) {
      truncated = true;
      break;
    }
    pageToken = data.nextPageToken;
  }

  return { spaces, truncated };
}

function sanitizeFilename(filename: string): string {
  const cleaned = filename.replace(/[\\/\r\n"]/g, "_").trim();
  return cleaned || "image.png";
}

function inferMimeType(filename: string, explicit?: string): string {
  const normalized = explicit?.split(";")[0]?.trim().toLowerCase();
  if (normalized && ALLOWED_IMAGE_MIME_TYPES.has(normalized)) {
    return normalized === "image/jpg" ? "image/jpeg" : normalized;
  }
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME_MAP[ext] ?? "image/png";
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower === "metadata.google.internal" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }

  // IPv6 loopback / unique-local / link-local
  if (lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:")) {
    return true;
  }

  // IPv4 private, loopback, link-local, metadata, unspecified
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  return false;
}

function decodeBase64Image(input: string): { bytes: Uint8Array; dataUriMime?: string } {
  let raw = input.trim();
  let dataUriMime: string | undefined;

  const dataUriMatch = raw.match(/^data:([^;,]+);base64,(.*)$/s);
  if (dataUriMatch) {
    dataUriMime = dataUriMatch[1];
    raw = dataUriMatch[2]!;
  }

  const cleaned = raw.replace(/\s+/g, "");
  let binary: string;
  try {
    binary = atob(cleaned);
  } catch {
    throw new GoogleChatApiError("Invalid base64 image payload.", 400);
  }

  if (binary.length === 0) {
    throw new GoogleChatApiError("Image attachment payload is empty.", 400);
  }
  if (binary.length > MAX_IMAGE_BYTES) {
    throw new GoogleChatApiError(
      `Image attachment exceeds ${MAX_IMAGE_BYTES / (1024 * 1024)} MB limit.`,
      400
    );
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, dataUriMime };
}

async function resolveImageBytes(
  image: ImageAttachmentInput
): Promise<{ filename: string; mimeType: string; bytes: Uint8Array }> {
  const filename = sanitizeFilename(image.filename);

  if (image.base64 && image.url) {
    throw new GoogleChatApiError(
      `Image "${filename}" must specify either base64 or url, not both.`,
      400
    );
  }

  if (image.base64) {
    const { bytes, dataUriMime } = decodeBase64Image(image.base64);
    const mimeType = inferMimeType(filename, image.mimeType ?? dataUriMime);
    return { filename, mimeType, bytes };
  }

  if (image.url) {
    let parsed: URL;
    try {
      parsed = new URL(image.url);
    } catch {
      throw new GoogleChatApiError(`Invalid image URL for "${filename}".`, 400);
    }

    if (parsed.protocol !== "https:") {
      throw new GoogleChatApiError(
        `Image URL for "${filename}" must use https://.`,
        400
      );
    }

    if (isBlockedHostname(parsed.hostname)) {
      throw new GoogleChatApiError(
        `Image URL host "${parsed.hostname}" is not allowed (private, loopback, or metadata addresses are blocked).`,
        400
      );
    }

    const res = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "manual",
    });

    if (res.status >= 300 && res.status < 400) {
      throw new GoogleChatApiError(
        `Image URL for "${filename}" redirected; pass the final direct HTTPS image URL or base64 data instead.`,
        400
      );
    }

    if (!res.ok) {
      throw new GoogleChatApiError(
        `Failed to fetch image "${filename}" from URL (HTTP ${res.status}).`,
        400
      );
    }

    const contentLength = Number(res.headers.get("content-length") ?? "0");
    if (contentLength > MAX_IMAGE_BYTES) {
      throw new GoogleChatApiError(
        `Image "${filename}" exceeds ${MAX_IMAGE_BYTES / (1024 * 1024)} MB limit.`,
        400
      );
    }

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new GoogleChatApiError(
        `Image "${filename}" must be between 1 byte and ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`,
        400
      );
    }

    const headerMime = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const mimeType = inferMimeType(filename, image.mimeType ?? headerMime);
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      throw new GoogleChatApiError(
        `Unsupported MIME type "${mimeType}" for "${filename}". Supported: png, jpeg, gif, webp, svg.`,
        400
      );
    }

    return { filename, mimeType, bytes };
  }

  throw new GoogleChatApiError(
    `Image "${filename}" must include either base64 or url.`,
    400
  );
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

interface RawUploadAttachmentResponse {
  attachmentDataRef?: {
    attachmentUploadToken?: string;
  };
}

/**
 * Uploads an image attachment to Google Chat via `media.upload` (multipart/related).
 * Note: Google Chat requires user authentication for `attachments:upload`.
 */
export async function uploadAttachment(
  accessToken: string,
  spaceName: string,
  image: ImageAttachmentInput
): Promise<UploadedAttachment> {
  const { filename, mimeType, bytes } = await resolveImageBytes(image);
  const boundary = `gchat_upload_${crypto.randomUUID().replace(/-/g, "")}`;
  const encoder = new TextEncoder();

  const metadataJson = JSON.stringify({ filename });
  const body = concatUint8Arrays([
    encoder.encode(
      `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${metadataJson}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: ${mimeType}\r\n\r\n`
    ),
    bytes,
    encoder.encode(`\r\n--${boundary}--\r\n`),
  ]);

  const response = await fetch(
    `${GOOGLE_CHAT_UPLOAD_BASE}/${spaceName}/attachments:upload?uploadType=multipart`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
        Accept: "application/json",
      },
      body,
    }
  );

  if (!response.ok) {
    throw parseGoogleChatError(
      response.status,
      await response.text(),
      "upload_attachment",
      spaceName
    );
  }

  const data = (await response.json()) as RawUploadAttachmentResponse;
  const token = data.attachmentDataRef?.attachmentUploadToken;
  if (!token) {
    throw new GoogleChatApiError(
      `Google Chat did not return an attachmentUploadToken for "${filename}".`,
      502
    );
  }

  return {
    filename,
    attachmentUploadToken: token,
  };
}

interface RawCreateMessageResponse {
  name?: string;
  createTime?: string;
  thread?: { name?: string };
  space?: { name?: string };
}

export async function sendMessage(
  accessToken: string,
  spaceName: string,
  text: string,
  options?: SendMessageOptions
): Promise<SentMessage> {
  const trimmedSpace = spaceName.trim();
  if (!SPACE_NAME_REGEX.test(trimmedSpace)) {
    throw new GoogleChatApiError(
      `Invalid space_name "${spaceName}". Expected format "spaces/<ID>" (for example, "spaces/AAAA1234").`,
      400
    );
  }

  const shouldFormat = options?.formatMarkdown !== false;
  const finalText = shouldFormat ? normalizeGoogleChatMarkdown(text) : text.trim();

  if (!finalText) {
    throw new GoogleChatApiError("Message text cannot be empty.", 400);
  }

  if (finalText.length > MAX_MESSAGE_LENGTH) {
    throw new GoogleChatApiError(
      `Message text exceeds Google Chat's limit of ${MAX_MESSAGE_LENGTH} characters (got ${finalText.length}).`,
      400
    );
  }

  const threadName = options?.threadName?.trim();
  if (threadName && !THREAD_NAME_REGEX.test(threadName)) {
    throw new GoogleChatApiError(
      `Invalid thread_name "${threadName}". Expected format "spaces/<SPACE_ID>/threads/<THREAD_ID>".`,
      400
    );
  }

  const images = options?.images ?? [];
  if (images.length > MAX_ATTACHMENTS) {
    throw new GoogleChatApiError(
      `Too many attachments (${images.length}). Maximum is ${MAX_ATTACHMENTS} images per message.`,
      400
    );
  }

  // Upload all image attachments in parallel before creating the message
  const uploaded: UploadedAttachment[] =
    images.length > 0
      ? await Promise.all(
          images.map((image) => uploadAttachment(accessToken, trimmedSpace, image))
        )
      : [];

  const payload: Record<string, unknown> = {
    text: finalText,
    markupSyntax: "MARKUP_SYNTAX_MARKDOWN",
  };

  if (uploaded.length > 0) {
    payload.attachment = uploaded.map((item) => ({
      contentName: item.filename,
      attachmentDataRef: {
        attachmentUploadToken: item.attachmentUploadToken,
      },
    }));
  }

  if (threadName) {
    payload.thread = { name: threadName };
  }

  const url = new URL(`${GOOGLE_CHAT_API_BASE}/${trimmedSpace}/messages`);
  if (threadName) {
    url.searchParams.set("messageReplyOption", "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD");
  }

  const response = await fetch(url.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw parseGoogleChatError(response.status, await response.text(), "send_message", trimmedSpace);
  }

  const data = (await response.json()) as RawCreateMessageResponse;
  return {
    messageId: data.name ?? "",
    spaceName: data.space?.name ?? trimmedSpace,
    createTime: data.createTime ?? new Date().toISOString(),
    attachmentCount: uploaded.length,
    text: finalText,
    ...(data.thread?.name ? { threadName: data.thread.name } : {}),
  };
}
