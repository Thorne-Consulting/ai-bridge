import type {
  OutlineAuthInfo,
  OutlineCollection,
  OutlineDocument,
  OutlineSearchResult,
} from "./types";

export class OutlineApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "OutlineApiError";
  }
}

function normalizeOutlineBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new OutlineApiError(`Invalid OUTLINE_BASE_URL "${raw}".`, 500);
  }
  const isLoopback = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !isLoopback) {
    throw new OutlineApiError("OUTLINE_BASE_URL must use https:// (http allowed only on localhost).", 500);
  }
  return trimmed;
}

interface OutlineEnvelope<T> {
  data: T;
  pagination?: {
    offset: number;
    limit: number;
    nextPath?: string;
  };
  message?: string;
  error?: string;
}

async function outlineRpc<T>(
  baseUrl: string,
  apiToken: string,
  method: string,
  body: Record<string, unknown> = {}
): Promise<OutlineEnvelope<T>> {
  const root = normalizeOutlineBaseUrl(baseUrl);
  const response = await fetch(`${root}/api/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const raw = (await response.text()).trim();
    if (response.status === 401 || response.status === 403) {
      throw new OutlineApiError(
        `Outline rejected the API token (${response.status}): ${raw || "Unauthorized"}. Run /mcp in Claude Code and re-authenticate with a valid Outline API token.`,
        response.status
      );
    }
    throw new OutlineApiError(
      `Outline API error (${response.status} on ${method}): ${raw || response.statusText}`,
      response.status
    );
  }

  return (await response.json()) as OutlineEnvelope<T>;
}

export async function getAuthInfo(baseUrl: string, apiToken: string): Promise<OutlineAuthInfo> {
  const res = await outlineRpc<OutlineAuthInfo>(baseUrl, apiToken, "auth.info");
  return res.data;
}

export async function listCollections(
  baseUrl: string,
  apiToken: string,
  limit = 50
): Promise<OutlineCollection[]> {
  const res = await outlineRpc<OutlineCollection[]>(baseUrl, apiToken, "collections.list", {
    limit: Math.min(Math.max(limit, 1), 100),
  });
  return res.data;
}

export async function listDocuments(
  baseUrl: string,
  apiToken: string,
  options?: { collectionId?: string; limit?: number; offset?: number }
): Promise<OutlineDocument[]> {
  const res = await outlineRpc<OutlineDocument[]>(baseUrl, apiToken, "documents.list", {
    ...(options?.collectionId ? { collectionId: options.collectionId } : {}),
    limit: Math.min(Math.max(options?.limit ?? 25, 1), 100),
    offset: Math.max(options?.offset ?? 0, 0),
  });
  return res.data;
}

export async function searchDocuments(
  baseUrl: string,
  apiToken: string,
  query: string,
  options?: { collectionId?: string; limit?: number }
): Promise<OutlineSearchResult[]> {
  const res = await outlineRpc<OutlineSearchResult[]>(baseUrl, apiToken, "documents.search", {
    query,
    ...(options?.collectionId ? { collectionId: options.collectionId } : {}),
    limit: Math.min(Math.max(options?.limit ?? 15, 1), 100),
  });
  return res.data;
}

export async function getDocument(
  baseUrl: string,
  apiToken: string,
  id: string
): Promise<OutlineDocument> {
  const res = await outlineRpc<OutlineDocument>(baseUrl, apiToken, "documents.info", { id });
  return res.data;
}

export async function createDocument(
  baseUrl: string,
  apiToken: string,
  params: {
    title: string;
    text: string;
    collectionId: string;
    parentDocumentId?: string;
    publish?: boolean;
  }
): Promise<OutlineDocument> {
  const res = await outlineRpc<OutlineDocument>(baseUrl, apiToken, "documents.create", {
    title: params.title,
    text: params.text,
    collectionId: params.collectionId,
    ...(params.parentDocumentId ? { parentDocumentId: params.parentDocumentId } : {}),
    publish: params.publish ?? true,
  });
  return res.data;
}

export async function updateDocument(
  baseUrl: string,
  apiToken: string,
  params: {
    id: string;
    title?: string;
    text?: string;
    append?: boolean;
    publish?: boolean;
  }
): Promise<OutlineDocument> {
  const res = await outlineRpc<OutlineDocument>(baseUrl, apiToken, "documents.update", {
    id: params.id,
    ...(params.title !== undefined ? { title: params.title } : {}),
    ...(params.text !== undefined ? { text: params.text } : {}),
    ...(params.append !== undefined ? { append: params.append } : {}),
    ...(params.publish !== undefined ? { publish: params.publish } : {}),
  });
  return res.data;
}
