import type { BaseAuthEnv } from "@ai-bridge/auth-core";
import type { McpWorkerEnv } from "@ai-bridge/mcp-kit";

export interface Env extends BaseAuthEnv, McpWorkerEnv {
  /** Base URL of your Outline instance (e.g. "https://docs.company.com" or "https://app.getoutline.com"). */
  OUTLINE_BASE_URL: string;
}

export interface OutlineAuthInfo {
  user: {
    id: string;
    name: string;
    email: string;
    avatarUrl?: string;
    role?: string;
  };
  team: {
    id: string;
    name: string;
    url?: string;
  };
}

export interface OutlineCollection {
  id: string;
  name: string;
  description?: string | null;
  url?: string;
}

export interface OutlineDocument {
  id: string;
  url?: string;
  urlId?: string;
  title: string;
  text?: string;
  collectionId?: string;
  parentDocumentId?: string | null;
  updatedAt?: string;
  publishedAt?: string | null;
}

export interface OutlineSearchResult {
  ranking?: number;
  context?: string;
  document: OutlineDocument;
}
