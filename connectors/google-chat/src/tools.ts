import type { AuthProps } from "@ai-bridge/auth-core";
import { formatMcpError, formatMcpJson } from "@ai-bridge/mcp-kit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getValidGoogleAccessToken } from "./auth";
import { listSpaces, sendMessage } from "./client";
import type { Env } from "./types";

export function createGoogleChatServer(env: Env, props: AuthProps): McpServer {
  const server = new McpServer({
    name: "gchat-update",
    version: "1.0.0",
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
        "Posts a text message to a Google Chat space as the authenticated Google Workspace user. Always confirm the target space and message draft with the user before calling this tool.",
      inputSchema: {
        space_name: z
          .string()
          .regex(/^spaces\/[a-zA-Z0-9_-]+$/, 'Must match "spaces/<ID>", e.g. "spaces/AAAA..."')
          .describe("Target Google Chat space resource name, e.g. spaces/AAAA1234."),
        text: z
          .string()
          .min(1, "Message text cannot be empty.")
          .max(32_000, "Message text cannot exceed 32,000 characters.")
          .describe("Plain-text message body to post to Google Chat."),
      },
    },
    async ({ space_name, text }) => {
      try {
        const accessToken = await getValidGoogleAccessToken(env, props.userId);
        const sent = await sendMessage(accessToken, space_name, text);
        return formatMcpJson({
          sentBy: props.email,
          messageId: sent.messageId,
          spaceName: sent.spaceName,
          createTime: sent.createTime,
          ...(sent.threadName ? { threadName: sent.threadName } : {}),
        });
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  return server;
}
