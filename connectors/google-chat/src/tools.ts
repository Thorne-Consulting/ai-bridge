import type { AuthProps } from "@ai-bridge/auth-core";
import { formatMcpError, formatMcpJson } from "@ai-bridge/mcp-kit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getValidGoogleAccessToken } from "./auth";
import { listSpaces, sendMessage } from "./client";
import type { Env } from "./types";

const imageAttachmentSchema = z
  .object({
    filename: z
      .string()
      .min(1)
      .max(255)
      .describe('File name with extension, e.g. "dashboard.png".'),
    mime_type: z
      .string()
      .optional()
      .describe('Optional MIME type (image/png, image/jpeg, image/gif, image/webp, image/svg+xml).'),
    base64: z
      .string()
      .optional()
      .describe("Base64-encoded image bytes (raw base64 or data: URI). Max 15 MB."),
    url: z
      .string()
      .url()
      .optional()
      .describe("Direct public HTTPS URL to fetch the image from (private/loopback IPs blocked)."),
  })
  .refine((img) => Boolean(img.base64) !== Boolean(img.url), {
    message: "Provide exactly one of base64 or url for each image.",
  });

export function createGoogleChatServer(env: Env, props: AuthProps): McpServer {
  const server = new McpServer({
    name: "gchat-update",
    version: "1.1.0",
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
    "send_message",
    {
      title: "Send Google Chat Message",
      description:
        "Posts a Markdown-formatted message (with optional multiple image attachments and threading) to a Google Chat space as the authenticated Google Workspace user. " +
        "Google Chat MARKUP_SYNTAX_MARKDOWN supports: #/##/### headings, **bold**, *italic*, ~strikethrough~, [links](url), `inline code`, ```code blocks```, > blockquotes, - / 1. lists (nested up to 5 levels), and | tables |. " +
        "Use `- ` bullets with a blank line before the list (never literal `• ` characters). Always confirm the target space, message draft, and any images with the user before calling this tool.",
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
        images: z
          .array(imageAttachmentSchema)
          .max(10)
          .optional()
          .describe(
            "Optional list of up to 10 images to upload and attach to the message as real Google Chat attachments."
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
    async ({ space_name, text, images, thread_name, format_markdown }) => {
      try {
        const accessToken = await getValidGoogleAccessToken(env, props.userId);
        const sent = await sendMessage(accessToken, space_name, text, {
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
