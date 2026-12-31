import type { AuthProps } from "@ai-bridge/auth-core";
import { formatMcpError, formatMcpJson, registerUpdateCheckTool } from "@ai-bridge/mcp-kit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getValidGoogleAccessToken } from "./auth";
import {
  inferMediaMimeType,
  isAllowedMediaMimeType,
  listSpaces,
  MAX_ATTACHMENTS,
  sanitizeFilename,
  sendMessage,
} from "./client";
import type { Env } from "./types";
import {
  signUploadTicket,
  UPLOAD_NONCE_KV_PREFIX,
  UPLOAD_TICKET_TTL_SECONDS,
} from "./upload-ticket";

const attachmentTokenSchema = z.object({
  filename: z.string().min(1).max(255).describe('Original file name, e.g. "demo.mp4".'),
  token: z.string().min(1).describe("attachmentUploadToken returned by PUT /attachments/upload."),
});

const imageAttachmentSchema = z
  .object({
    filename: z
      .string()
      .min(1)
      .max(255)
      .describe('File name with extension, e.g. "dashboard.png" or "demo.mp4".'),
    mime_type: z
      .string()
      .optional()
      .describe(
        "Optional MIME type (image/png, image/jpeg, image/gif, image/webp, image/svg+xml, video/mp4, video/quicktime, video/webm, video/x-matroska)."
      ),
    url: z
      .string()
      .url()
      .optional()
      .describe("Direct public HTTPS URL to stream the media from (private/loopback IPs blocked)."),
    base64: z
      .string()
      .optional()
      .describe(
        "Legacy fallback only — SLOW through LLMs. Always prefer create_upload_urls + curl PUT for local files."
      ),
  })
  .refine((img) => Boolean(img.base64) !== Boolean(img.url), {
    message: "Provide exactly one of url or base64 for each attachment.",
  });

export function createGoogleChatServer(env: Env, props: AuthProps): McpServer {
  const server = new McpServer({
    name: "google-chat",
    version: "1.3.3",
  });

  registerUpdateCheckTool(server, {
    connector: "google-chat",
    pluginName: "thornex-engineering",
    serverVersion: "1.3.3",
    githubToken: env.GITHUB_TOKEN,
  });

  server.registerTool(
    "list_spaces",
    {
      title: "List Google Chat Spaces",
      description:
        "Lists Google Chat spaces accessible to the authenticated Google Workspace user. Returns each space's name (space ID like spaces/AAAA...), displayName, and spaceType. Automatically handles pagination.",
      inputSchema: {
        filter: z
          .string()
          .optional()
          .describe('Optional Google Chat API filter expression, e.g. spaceType = "SPACE".'),
      },
    },
    async ({ filter }) => {
      try {
        const accessToken = await getValidGoogleAccessToken(env, props.userId);
        const result = await listSpaces(accessToken, { filter });
        return formatMcpJson({
          account: props.email,
          count: result.spaces.length,
          truncated: result.truncated,
          spaces: result.spaces,
        });
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "create_upload_urls",
    {
      title: "Create Fast Direct Upload URLs (Images & Videos)",
      description:
        "Generates short-lived (5 min), single-use, HMAC-signed upload URLs on this Worker so local images and videos (up to 200 MB each) can be streamed directly via `curl -sf -X PUT --data-binary @<file> \"<upload_url>\"` with zero base64 tokens. " +
        "Each upload returns `{ filename, mimeType, attachmentUploadToken }`; pass those into `send_message`'s `attachment_tokens` array. " +
        "Supported images: png, jpg/jpeg, gif, webp, svg. Supported videos: mp4, m4v, mov, webm, mkv, mpeg, ogv.",
      inputSchema: {
        space_name: z
          .string()
          .regex(/^spaces\/[a-zA-Z0-9_-]+$/, 'Must match "spaces/<ID>", e.g. "spaces/AAAA..."')
          .describe("Target Google Chat space resource name."),
        files: z
          .array(
            z.object({
              filename: z.string().min(1).max(255),
              mime_type: z.string().optional(),
            })
          )
          .min(1)
          .max(MAX_ATTACHMENTS)
          .describe("Up to 10 local image/video files to generate single-use upload URLs for."),
      },
    },
    async ({ space_name, files }) => {
      try {
        const resourceUrl = env.MCP_RESOURCE_URL?.trim();
        if (!resourceUrl) {
          throw new Error("MCP_RESOURCE_URL is not configured on the Worker.");
        }
        const origin = new URL(resourceUrl).origin;

        const uploads = await Promise.all(
          files.map(async (file) => {
            const filename = sanitizeFilename(file.filename);
            const mimeType = inferMediaMimeType(filename, file.mime_type);
            if (!isAllowedMediaMimeType(mimeType)) {
              throw new Error(
                `Unsupported media type "${mimeType}" for "${filename}". Supported images: png, jpg, gif, webp, svg. Supported videos: mp4, mov, webm, mkv, mpeg, ogv.`
              );
            }

            const { ticket, payload } = await signUploadTicket(env.COOKIE_ENCRYPTION_KEY, {
              userId: props.userId,
              spaceName: space_name.trim(),
              filename,
              mimeType,
            });

            await env.OAUTH_KV.put(`${UPLOAD_NONCE_KV_PREFIX}${payload.nonce}`, "1", {
              expirationTtl: UPLOAD_TICKET_TTL_SECONDS,
            });

            const uploadUrl = `${origin}/attachments/upload?ticket=${encodeURIComponent(ticket)}`;
            return {
              filename,
              mimeType,
              expiresInSeconds: UPLOAD_TICKET_TTL_SECONDS,
              upload_url: uploadUrl,
            };
          })
        );

        return formatMcpJson({
          spaceName: space_name.trim(),
          note: "Run `curl -sf -X PUT --data-binary @<local_file> \"<upload_url>\"` for each file (parallel OK), then pass the returned tokens into `send_message` via `attachment_tokens`.",
          uploads,
        });
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "send_message",
    {
      title: "Send Google Chat Message",
      description:
        "Posts a Markdown-formatted message (with optional multiple image/video attachments and threading) to a Google Chat space as the authenticated Google Workspace user. " +
        "Google Chat MARKUP_SYNTAX_MARKDOWN supports: #/##/### headings, **bold**, *italic*, ~strikethrough~, [links](url), `inline code`, ```code blocks```, > blockquotes, - / 1. lists (nested up to 5 levels), and | tables |. " +
        "Use `- ` bullets (never literal `• ` characters), with no blank line between a heading and its list. " +
        "For local images or videos, ALWAYS use `create_upload_urls` + `curl -X PUT --data-binary @<file>` and pass `attachment_tokens` (instant, zero base64). " +
        "Always confirm the target space, message draft, and any attachments with the user before calling this tool.",
      inputSchema: {
        space_name: z
          .string()
          .regex(/^spaces\/[a-zA-Z0-9_-]+$/, 'Must match "spaces/<ID>", e.g. "spaces/AAAA..."')
          .describe("Target Google Chat space resource name, e.g. spaces/AAAA1234."),
        text: z
          .string()
          .min(1, "Message text cannot be empty.")
          .max(32_000, "Message text cannot exceed 32,000 characters.")
          .describe(
            "Markdown message body (CommonMark + Google Chat extensions). Auto-normalized unless format_markdown is false."
          ),
        attachment_tokens: z
          .array(attachmentTokenSchema)
          .max(MAX_ATTACHMENTS)
          .optional()
          .describe(
            "Fastest path: pre-uploaded image/video tokens returned by PUT /attachments/upload (from create_upload_urls)."
          ),
        images: z
          .array(imageAttachmentSchema)
          .max(MAX_ATTACHMENTS)
          .optional()
          .describe(
            "Optional public HTTPS media URLs (streamed) or legacy base64 images. Prefer attachment_tokens for all local files."
          ),
        thread_name: z
          .string()
          .regex(
            /^spaces\/[a-zA-Z0-9_-]+\/threads\/[a-zA-Z0-9_-]+$/,
            'Must match "spaces/<SPACE_ID>/threads/<THREAD_ID>".'
          )
          .optional()
          .describe("Optional thread resource name to reply inside an existing thread."),
        format_markdown: z
          .boolean()
          .optional()
          .default(true)
          .describe(
            "Normalize Markdown to Google Chat MARKUP_SYNTAX_MARKDOWN (clamps H4-H6 to H3, converts • bullets to `- `, adds required blank lines, converts ~~strike~~ to ~strike~). Defaults to true."
          ),
      },
    },
    async ({ space_name, text, attachment_tokens, images, thread_name, format_markdown }) => {
      try {
        const accessToken = await getValidGoogleAccessToken(env, props.userId);
        const sent = await sendMessage(accessToken, space_name, text, {
          attachmentTokens: attachment_tokens?.map((t) => ({
            filename: t.filename,
            attachmentUploadToken: t.token,
          })),
          images: images?.map((img) => ({
            filename: img.filename,
            mimeType: img.mime_type,
            base64: img.base64,
            url: img.url,
          })),
          threadName: thread_name,
          formatMarkdown: format_markdown,
        });
        return formatMcpJson({
          sentBy: props.email,
          messageId: sent.messageId,
          spaceName: sent.spaceName,
          createTime: sent.createTime,
          attachmentCount: sent.attachmentCount,
          ...(sent.threadName ? { threadName: sent.threadName } : {}),
        });
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  return server;
}
