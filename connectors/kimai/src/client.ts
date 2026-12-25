import type {
  KimaiActivity,
  KimaiCustomer,
  KimaiProject,
  KimaiTimesheet,
  KimaiUser,
} from "./types";

export class KimaiApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "KimaiApiError";
  }
}

export function normalizeKimaiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KimaiApiError(`Invalid KIMAI_BASE_URL "${raw}".`, 500);
  }
  const isLoopback = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !isLoopback) {
    throw new KimaiApiError("KIMAI_BASE_URL must use https:// (http allowed only on localhost).", 500);
  }
  return trimmed;
}

async function kimaiRequest<T>(
  baseUrl: string,
  apiToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const root = normalizeKimaiBaseUrl(baseUrl);
  const response = await fetch(`${root}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.text()).trim();
    if (response.status === 401 || response.status === 403) {
      throw new KimaiApiError(
        `Kimai rejected the API token (${response.status}): ${body || "Unauthorized"}. Run /mcp in Claude Code and re-authenticate with a valid Kimai 2 Bearer API token.`,
        response.status
      );
    }
    throw new KimaiApiError(
      `Kimai API error (${response.status} on ${path}): ${body || response.statusText}`,
      response.status
    );
  }

  return (await response.json()) as T;
}

export function getMe(baseUrl: string, apiToken: string): Promise<KimaiUser> {
  return kimaiRequest<KimaiUser>(baseUrl, apiToken, "/api/users/me");
}

export function listCustomers(
  baseUrl: string,
  apiToken: string,
  term?: string
): Promise<KimaiCustomer[]> {
  const qs = new URLSearchParams({ visible: "1" });
  if (term) qs.set("term", term);
  return kimaiRequest<KimaiCustomer[]>(baseUrl, apiToken, `/api/customers?${qs.toString()}`);
}

export function listProjects(
  baseUrl: string,
  apiToken: string,
  options?: { customer?: number; term?: string }
): Promise<KimaiProject[]> {
  const qs = new URLSearchParams({ visible: "1" });
  if (options?.customer) qs.set("customer", String(options.customer));
  if (options?.term) qs.set("term", options.term);
  return kimaiRequest<KimaiProject[]>(baseUrl, apiToken, `/api/projects?${qs.toString()}`);
}

export function listActivities(
  baseUrl: string,
  apiToken: string,
  options?: { project?: number; term?: string }
): Promise<KimaiActivity[]> {
  const qs = new URLSearchParams({ visible: "1" });
  if (options?.project) qs.set("project", String(options.project));
  if (options?.term) qs.set("term", options.term);
  return kimaiRequest<KimaiActivity[]>(baseUrl, apiToken, `/api/activities?${qs.toString()}`);
}

export function listTimesheets(
  baseUrl: string,
  apiToken: string,
  options?: {
    begin?: string;
    end?: string;
    active?: boolean;
    project?: number;
    activity?: number;
    size?: number;
  }
): Promise<KimaiTimesheet[]> {
  const qs = new URLSearchParams();
  if (options?.begin) qs.set("begin", options.begin);
  if (options?.end) qs.set("end", options.end);
  if (options?.active !== undefined) qs.set("active", options.active ? "1" : "0");
  if (options?.project) qs.set("project", String(options.project));
  if (options?.activity) qs.set("activity", String(options.activity));
  qs.set("size", String(Math.min(Math.max(options?.size ?? 25, 1), 100)));
  return kimaiRequest<KimaiTimesheet[]>(baseUrl, apiToken, `/api/timesheets?${qs.toString()}`);
}

export function startTimesheet(
  baseUrl: string,
  apiToken: string,
  params: {
    project: number;
    activity: number;
    description?: string;
    tags?: string;
    begin?: string;
  }
): Promise<KimaiTimesheet> {
  return kimaiRequest<KimaiTimesheet>(baseUrl, apiToken, "/api/timesheets", {
    method: "POST",
    body: JSON.stringify({
      project: params.project,
      activity: params.activity,
      ...(params.begin ? { begin: params.begin } : {}),
      ...(params.description ? { description: params.description } : {}),
      ...(params.tags ? { tags: params.tags } : {}),
    }),
  });
}

export function stopTimesheet(
  baseUrl: string,
  apiToken: string,
  timesheetId: number
): Promise<KimaiTimesheet> {
  return kimaiRequest<KimaiTimesheet>(
    baseUrl,
    apiToken,
    `/api/timesheets/${timesheetId}/stop`,
    { method: "PATCH" }
  );
}

export function createTimesheet(
  baseUrl: string,
  apiToken: string,
  params: {
    project: number;
    activity: number;
    begin: string;
    end: string;
    description?: string;
    tags?: string;
  }
): Promise<KimaiTimesheet> {
  return kimaiRequest<KimaiTimesheet>(baseUrl, apiToken, "/api/timesheets", {
    method: "POST",
    body: JSON.stringify({
      project: params.project,
      activity: params.activity,
      begin: params.begin,
      end: params.end,
      ...(params.description ? { description: params.description } : {}),
      ...(params.tags ? { tags: params.tags } : {}),
    }),
  });
}
