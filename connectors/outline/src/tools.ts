import type { AuthProps } from "@ai-bridge/auth-core";
import { formatMcpError, formatMcpJson } from "@ai-bridge/mcp-kit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getOutlineApiToken } from "./auth";
import {
  createDocument,
  getAuthInfo,
  getDocument,
  listCollections,
  listDocuments,
  searchDocuments,
  updateDocument,
} from "./client";
import type { Env } from "./types";

export function createOutlineServer(env: Env, props: AuthProps): McpServer {
  const server = new McpServer({
    name: "outline-docs",
    version: "1.0.0",
  });

  server.registerTool(
    "whoami",
    {
      title: "Current Outline User",
      description: "Returns the authenticated Outline user and team info.",
    },
    async () => {
      try {
        const token = await getOutlineApiToken(env, props.userId);
        return formatMcpJson(await getAuthInfo(env.OUTLINE_BASE_URL, token));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_collections",
    {
      title: "List Outline Collections",
      description: "Lists accessible Outline collections.",
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ limit }) => {
      try {
        const token = await getOutlineApiToken(env, props.userId);
        return formatMcpJson(await listCollections(env.OUTLINE_BASE_URL, token, limit));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_docs",
    {
      title: "List Outline Documents",
      description: "Lists Outline documents, optionally filtered by collection ID.",
      inputSchema: {
        collection_id: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async ({ collection_id, limit, offset }) => {
      try {
        const token = await getOutlineApiToken(env, props.userId);
        return formatMcpJson(
          await listDocuments(env.OUTLINE_BASE_URL, token, {
            collectionId: collection_id,
            limit,
            offset,
          })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "search_docs",
    {
      title: "Search Outline Documents",
      description: "Full-text searches Outline documents and returns matching snippets and IDs.",
      inputSchema: {
        query: z.string().min(1),
        collection_id: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ query, collection_id, limit }) => {
      try {
        const token = await getOutlineApiToken(env, props.userId);
        return formatMcpJson(
          await searchDocuments(env.OUTLINE_BASE_URL, token, query, {
            collectionId: collection_id,
            limit,
          })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "get_doc",
    {
      title: "Get Outline Document",
      description: "Fetches a single Outline document's full Markdown content by document ID or urlId.",
      inputSchema: {
        id: z.string().min(1),
      },
    },
    async ({ id }) => {
      try {
        const token = await getOutlineApiToken(env, props.userId);
        return formatMcpJson(await getDocument(env.OUTLINE_BASE_URL, token, id));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "create_doc",
    {
      title: "Create Outline Document",
      description: "Creates a new Markdown document in an Outline collection. Confirm collection, title, and draft with the user first.",
      inputSchema: {
        collection_id: z.string().min(1),
        title: z.string().min(1),
        text: z.string().describe("Markdown document body."),
        parent_document_id: z.string().optional(),
        publish: z.boolean().optional().default(true),
      },
    },
    async ({ collection_id, title, text, parent_document_id, publish }) => {
      try {
        const token = await getOutlineApiToken(env, props.userId);
        return formatMcpJson(
          await createDocument(env.OUTLINE_BASE_URL, token, {
            collectionId: collection_id,
            title,
            text,
            parentDocumentId: parent_document_id,
            publish,
          })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "update_doc",
    {
      title: "Update Outline Document",
      description: "Updates or appends Markdown content to an existing Outline document. Always confirm changes with the user first.",
      inputSchema: {
        id: z.string().min(1),
        title: z.string().optional(),
        text: z.string().optional(),
        append: z.boolean().optional().describe("If true, appends `text` to the end instead of replacing."),
        publish: z.boolean().optional(),
      },
    },
    async ({ id, title, text, append, publish }) => {
      try {
        const token = await getOutlineApiToken(env, props.userId);
        return formatMcpJson(
          await updateDocument(env.OUTLINE_BASE_URL, token, { id, title, text, append, publish })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  return server;
}
