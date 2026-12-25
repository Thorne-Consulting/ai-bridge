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

export const SPACE_NAME_REGEX = /^spaces\/[a-zA-Z0-9_-]+$/;
const THREAD_NAME_REGEX = /^spaces\/[a-zA-Z0-9_-]+\/threads\/[a-zA-Z0-9_-]+$/;

const MAX_SPACE_PAGES = 20;
const DEFAULT_SPACE_PAGE_SIZE = 100;
const MAX_MESSAGE_LENGTH = 32_000;
export const MAX_ATTACHMENTS = 10;
const MAX_BUFFERED_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB for URL/base64 buffered uploads
export const MAX_DIRECT_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB Google Chat API limit (streamed)

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
  // Images
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  // Videos
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
  "video/mpeg",
  "video/ogg",
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  // Images
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  // Videos
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
  ogv: "video/ogg",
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
          `Verify that space_name matches "spaces/<ID>", attachments are supported media types under 200 MB, and Markdown text is under ${MAX_MESSAGE_LENGTH} characters.`,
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

export function sanitizeFilename(filename: string): string {
  const cleaned = filename.replace(/[\\/\r\n"]/g, "_").trim();
  return cleaned || "attachment.png";
}

export function inferMediaMimeType(filename: string, explicit?: string): string {
  const normalized = explicit?.split(";")[0]?.trim().toLowerCase();
  if (normalized && ALLOWED_MEDIA_MIME_TYPES.has(normalized)) {
    return normalized === "image/jpg" ? "image/jpeg" : normalized;
  }
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME_MAP[ext] ?? "application/octet-stream";
}

export function isAllowedMediaMimeType(mimeType: string): boolean {
  return ALLOWED_MEDIA_MIME_TYPES.has(mimeType.toLowerCase());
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

  if (lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:")) {
    return true;
  }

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

function decodeBase64Media(input: string): { bytes: Uint8Array; dataUriMime?: string } {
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
    throw new GoogleChatApiError("Invalid base64 media payload.", 400);
  }

  if (binary.length === 0) {
    throw new GoogleChatApiError("Media attachment payload is empty.", 400);
  }
  if (binary.length > MAX_BUFFERED_IMAGE_BYTES) {
    throw new GoogleChatApiError(
      `Base64 attachment exceeds ${MAX_BUFFERED_IMAGE_BYTES / (1024 * 1024)} MB limit. Use create_upload_urls for streaming uploads up to 200 MB.`,
      400
    );
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, dataUriMime };
}

function buildMultipartFraming(filename: string, mimeType: string) {
  const boundary = `gchat_upload_${crypto.randomUUID().replace(/-/g, "")}`;
  const encoder = new TextEncoder();
  const metadataJson = JSON.stringify({ filename });
  const prefix = encoder.encode(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadataJson}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`
  );
  const suffix = encoder.encode(`\r\n--${boundary}--\r\n`);
  return { boundary, prefix, suffix };
}

interface RawUploadAttachmentResponse {
  attachmentDataRef?: {
    attachmentUploadToken?: string;
  };
}

/**
 * Streams an image or video directly into Google Chat `attachments:upload`
 * without buffering the full file in Cloudflare Worker RAM (supports up to 200 MB).
 */
export async function uploadAttachmentStream(
  accessToken: string,
  spaceName: string,
  params: {
    filename: string;
    mimeType: string;
    stream: ReadableStream<Uint8Array>;
    contentLength?: number;
  }
): Promise<UploadedAttachment> {
  const filename = sanitizeFilename(params.filename);
  const mimeType = inferMediaMimeType(filename, params.mimeType);
  if (!isAllowedMediaMimeType(mimeType)) {
    throw new GoogleChatApiError(
      `Unsupported MIME type "${params.mimeType}" for "${filename}". Supported images: png, jpeg, gif, webp, svg. Supported videos: mp4, mov, webm, mkv, mpeg, ogg.`,
      400
    );
  }

  const { boundary, prefix, suffix } = buildMultipartFraming(filename, mimeType);
  const hasKnownLength =
    typeof params.contentLength === "number" &&
    Number.isFinite(params.contentLength) &&
    params.contentLength > 0;

  let body: ReadableStream<Uint8Array>;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": `multipart/related; boundary=${boundary}`,
    Accept: "application/json",
  };

  if (hasKnownLength) {
    const totalLength = prefix.byteLength + params.contentLength! + suffix.byteLength;
    headers["Content-Length"] = String(totalLength);
    const fixed = new FixedLengthStream(totalLength);
    const writer = fixed.writable.getWriter();

    void (async () => {
      try {
        await writer.write(prefix);
        const reader = params.stream.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            await writer.write(value);
          }
        }
        await writer.write(suffix);
        await writer.close();
      } catch (err) {
        await writer.abort(err).catch(() => {});
      }
    })();

    body = fixed.readable;
  } else {
    body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(prefix);
        const reader = params.stream.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              controller.enqueue(value);
            }
          }
          controller.enqueue(suffix);
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
  }

  const response = await fetch(
    `${GOOGLE_CHAT_UPLOAD_BASE}/${spaceName}/attachments:upload?uploadType=multipart`,
    {
      method: "POST",
      headers,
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

/**
 * Uploads an image or video from a public HTTPS URL (streamed) or legacy base64 string.
 */
export async function uploadAttachment(
  accessToken: string,
  spaceName: string,
  image: ImageAttachmentInput
): Promise<UploadedAttachment> {
  const filename = sanitizeFilename(image.filename);

  if (image.base64 && image.url) {
    throw new GoogleChatApiError(
      `Attachment "${filename}" must specify either base64 or url, not both.`,
      400
    );
  }

  if (image.base64) {
    const { bytes, dataUriMime } = decodeBase64Media(image.base64);
    const mimeType = inferMediaMimeType(filename, image.mimeType ?? dataUriMime);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    return uploadAttachmentStream(accessToken, spaceName, {
      filename,
      mimeType,
      stream,
      contentLength: bytes.byteLength,
    });
  }

  if (image.url) {
    let parsed: URL;
    try {
      parsed = new URL(image.url);
    } catch {
      throw new GoogleChatApiError(`Invalid media URL for "${filename}".`, 400);
    }

    if (parsed.protocol !== "https:") {
      throw new GoogleChatApiError(`Media URL for "${filename}" must use https://.`, 400);
    }

    if (isBlockedHostname(parsed.hostname)) {
      throw new GoogleChatApiError(
        `Media URL host "${parsed.hostname}" is not allowed (private, loopback, or metadata addresses are blocked).`,
        400
      );
    }

    const res = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "manual",
    });

    if (res.status >= 300 && res.status < 400) {
      throw new GoogleChatApiError(
        `Media URL for "${filename}" redirected; pass the final direct HTTPS URL or use create_upload_urls.`,
        400
      );
    }

    if (!res.ok || !res.body) {
      throw new GoogleChatApiError(
        `Failed to fetch media "${filename}" from URL (HTTP ${res.status}).`,
        400
      );
    }

    const contentLengthHeader = Number(res.headers.get("content-length") ?? "0");
    if (contentLengthHeader > MAX_DIRECT_UPLOAD_BYTES) {
      throw new GoogleChatApiError(
        `Media "${filename}" exceeds Google Chat's 200 MB limit.`,
        400
      );
    }

    const headerMime = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const mimeType = inferMediaMimeType(filename, image.mimeType ?? headerMime);
    if (!isAllowedMediaMimeType(mimeType)) {
      throw new GoogleChatApiError(
        `Unsupported MIME type "${mimeType}" for "${filename}".`,
        400
      );
    }

    return uploadAttachmentStream(accessToken, spaceName, {
      filename,
      mimeType,
      stream: res.body,
      contentLength: contentLengthHeader > 0 ? contentLengthHeader : undefined,
    });
  }

  throw new GoogleChatApiError(
    `Attachment "${filename}" must include either base64 or url.`,
    400
  );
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

  const preUploaded = options?.attachmentTokens ?? [];
  const images = options?.images ?? [];
  const totalAttachments = preUploaded.length + images.length;
  if (totalAttachments > MAX_ATTACHMENTS) {
    throw new GoogleChatApiError(
      `Too many attachments (${totalAttachments}). Maximum is ${MAX_ATTACHMENTS} files per message.`,
      400
    );
  }

  const uploadedFromImages: UploadedAttachment[] =
    images.length > 0
      ? await Promise.all(
          images.map((image) => uploadAttachment(accessToken, trimmedSpace, image))
        )
      : [];

  const allAttachments = [...preUploaded, ...uploadedFromImages];

  const payload: Record<string, unknown> = {
    text: finalText,
    markupSyntax: "MARKUP_SYNTAX_MARKDOWN",
  };

  if (allAttachments.length > 0) {
    payload.attachment = allAttachments.map((item) => ({
      contentName: sanitizeFilename(item.filename),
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
    attachmentCount: allAttachments.length,
    text: finalText,
    ...(data.thread?.name ? { threadName: data.thread.name } : {}),
  };
}
