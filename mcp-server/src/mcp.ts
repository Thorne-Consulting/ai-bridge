import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GoogleChatApiError, listSpaces, sendMessage } from "./google-chat";
import { getValidGoogleAccessToken, GoogleReauthRequiredError } from "./google-oauth";
import type { AuthProps, Env } from "./types";

function formatToolError(error: unknown): {
  content: Array<{ type: "text"; text: string }>;
  isError: true;
} {
  if (error instanceof GoogleReauthRequiredError || error instanceof GoogleChatApiError) {
    return {
      content: [{ type: "text", text: error.message }],
      isError: true,
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: "text", text: `Unexpected error: ${message}` }],
    isError: true,
  };
}

export function createMcpServer(env: Env, props: AuthProps): McpServer {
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
          .describe(
            'Optional Google Chat API filter expression, e.g. spaceType = "SPACE".'
          ),
      },
    },
    async ({ filter }) => {
      try {
        const accessToken = await getValidGoogleAccessToken(env, props.userId);
        const result = await listSpaces(accessToken, { filter });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  account: props.email,
                  count: result.spaces.length,
                  truncated: result.truncated,
                  spaces: result.spaces,
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        return formatToolError(error);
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

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  sentBy: props.email,
                  messageId: sent.messageId,
                  spaceName: sent.spaceName,
                  createTime: sent.createTime,
                  ...(sent.threadName ? { threadName: sent.threadName } : {}),
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        return formatToolError(error);
      }
    }
  );

  return server;
}
