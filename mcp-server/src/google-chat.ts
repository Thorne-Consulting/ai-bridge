import {
  DEFAULT_SPACE_PAGE_SIZE,
  GOOGLE_CHAT_API_BASE,
  MAX_MESSAGE_LENGTH,
  MAX_SPACE_PAGES,
} from "./config";
import type { ChatSpace, SentMessage } from "./types";

const SPACE_NAME_REGEX = /^spaces\/[a-zA-Z0-9_-]+$/;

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
  action: "list_spaces" | "send_message",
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
          `Verify that space_name matches the format "spaces/<ID>" and the message text is valid.`,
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
          `Check that: (1) chat.googleapis.com is enabled and the Chat App card is configured in Google Cloud Console, ` +
          `(2) you are a member of the target space with permission to post, and ` +
          `(3) your Google Workspace admin allows this OAuth app.`,
        status,
        reason
      );
    case 404:
      return new GoogleChatApiError(
        `Google Chat space not found${target} (404 Not Found): ${detail}. ` +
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
      const rawBody = await response.text();
      throw parseGoogleChatError(response.status, rawBody, "list_spaces");
    }

    const data = (await response.json()) as RawListSpacesResponse;
    for (const space of data.spaces ?? []) {
      if (!space.name) {
        continue;
      }
      spaces.push({
        name: space.name,
        displayName: space.displayName ?? "(Unnamed Space / DM)",
        spaceType: space.spaceType ?? space.type ?? "SPACE_TYPE_UNSPECIFIED",
      });
    }

    if (!data.nextPageToken) {
      break;
    }

    if (page === MAX_SPACE_PAGES - 1) {
      truncated = true;
      break;
    }

    pageToken = data.nextPageToken;
  }

  return { spaces, truncated };
}

interface RawCreateMessageResponse {
  name?: string;
  createTime?: string;
  thread?: {
    name?: string;
  };
  space?: {
    name?: string;
  };
}

export async function sendMessage(
  accessToken: string,
  spaceName: string,
  text: string
): Promise<SentMessage> {
  const trimmedSpace = spaceName.trim();
  if (!SPACE_NAME_REGEX.test(trimmedSpace)) {
    throw new GoogleChatApiError(
      `Invalid space_name "${spaceName}". Expected format "spaces/<ID>" (for example, "spaces/AAAA1234").`,
      400
    );
  }

  const trimmedText = text.trim();
  if (!trimmedText) {
    throw new GoogleChatApiError("Message text cannot be empty.", 400);
  }

  if (trimmedText.length > MAX_MESSAGE_LENGTH) {
    throw new GoogleChatApiError(
      `Message text exceeds Google Chat's limit of ${MAX_MESSAGE_LENGTH} characters (got ${trimmedText.length}).`,
      400
    );
  }

  const response = await fetch(`${GOOGLE_CHAT_API_BASE}/${trimmedSpace}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ text: trimmedText }),
  });

  if (!response.ok) {
    const rawBody = await response.text();
    throw parseGoogleChatError(response.status, rawBody, "send_message", trimmedSpace);
  }

  const data = (await response.json()) as RawCreateMessageResponse;
  return {
    messageId: data.name ?? "",
    spaceName: data.space?.name ?? trimmedSpace,
    createTime: data.createTime ?? new Date().toISOString(),
    ...(data.thread?.name ? { threadName: data.thread.name } : {}),
  };
}
