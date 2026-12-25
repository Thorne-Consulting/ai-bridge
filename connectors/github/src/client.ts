import type { GitHubRepoSummary, GitHubUser } from "./types";

const GITHUB_API_BASE = "https://api.github.com";
const SEGMENT_REGEX = /^[a-zA-Z0-9._-]+$/;

export class GitHubApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

function assertValidRepo(owner: string, repo: string): { owner: string; repo: string } {
  const o = owner.trim();
  const r = repo.trim();
  if (!SEGMENT_REGEX.test(o) || !SEGMENT_REGEX.test(r)) {
    throw new GitHubApiError(`Invalid repository identifier "${owner}/${repo}".`, 400);
  }
  return { owner: o, repo: r };
}

async function githubRequest<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(`${GITHUB_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ai-bridge-github-mcp",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const raw = (await response.text()).trim();
    if (response.status === 401) {
      throw new GitHubApiError(
        `GitHub authentication failed (401): ${raw}. Run /mcp in Claude Code and re-authenticate with GitHub.`,
        401
      );
    }
    throw new GitHubApiError(
      `GitHub API error (${response.status} on ${path}): ${raw || response.statusText}`,
      response.status
    );
  }

  return (await response.json()) as T;
}

export function getAuthenticatedUser(accessToken: string): Promise<GitHubUser> {
  return githubRequest<GitHubUser>(accessToken, "/user");
}

interface GitHubEmail {
  email: string;
  primary: boolean;
  verified: boolean;
}

export async function getPrimaryVerifiedEmail(accessToken: string): Promise<string | null> {
  try {
    const emails = await githubRequest<GitHubEmail[]>(accessToken, "/user/emails");
    const primary = emails.find((e) => e.primary && e.verified);
    return primary?.email ?? emails.find((e) => e.verified)?.email ?? null;
  } catch {
    return null;
  }
}

export async function checkUserInOrg(accessToken: string, org: string): Promise<boolean> {
  try {
    const orgs = await githubRequest<Array<{ login: string }>>(accessToken, "/user/orgs?per_page=100");
    return orgs.some((o) => o.login.toLowerCase() === org.toLowerCase());
  } catch {
    return false;
  }
}

export async function listRepos(
  accessToken: string,
  options?: { org?: string; limit?: number }
): Promise<GitHubRepoSummary[]> {
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 100);
  const path = options?.org
    ? `/orgs/${encodeURIComponent(options.org.trim())}/repos?sort=updated&per_page=${limit}`
    : `/user/repos?sort=updated&per_page=${limit}`;
  const repos = await githubRequest<GitHubRepoSummary[]>(accessToken, path);
  return repos.map((r) => ({
    full_name: r.full_name,
    description: r.description,
    private: r.private,
    default_branch: r.default_branch,
    html_url: r.html_url,
    updated_at: r.updated_at,
  }));
}

export async function listPullRequests(
  accessToken: string,
  owner: string,
  repo: string,
  options?: { state?: "open" | "closed" | "all"; limit?: number }
): Promise<unknown[]> {
  const safe = assertValidRepo(owner, repo);
  const state = options?.state ?? "open";
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 100);
  const prs = await githubRequest<
    Array<{
      number: number;
      title: string;
      state: string;
      draft?: boolean;
      user?: { login: string };
      head?: { ref: string };
      base?: { ref: string };
      html_url: string;
      updated_at: string;
    }>
  >(
    accessToken,
    `/repos/${safe.owner}/${safe.repo}/pulls?state=${state}&per_page=${limit}`
  );
  return prs.map((pr) => ({
    number: pr.number,
    title: pr.title,
    state: pr.state,
    draft: pr.draft ?? false,
    author: pr.user?.login,
    head: pr.head?.ref,
    base: pr.base?.ref,
    url: pr.html_url,
    updated_at: pr.updated_at,
  }));
}

export async function getPullRequest(
  accessToken: string,
  owner: string,
  repo: string,
  pullNumber: number
): Promise<unknown> {
  const safe = assertValidRepo(owner, repo);
  const pr = await githubRequest<Record<string, unknown>>(
    accessToken,
    `/repos/${safe.owner}/${safe.repo}/pulls/${pullNumber}`
  );
  return {
    number: pr.number,
    title: pr.title,
    state: pr.state,
    draft: pr.draft,
    mergeable_state: pr.mergeable_state,
    body: pr.body,
    user: (pr.user as { login?: string } | undefined)?.login,
    head: (pr.head as { ref?: string } | undefined)?.ref,
    base: (pr.base as { ref?: string } | undefined)?.ref,
    additions: pr.additions,
    deletions: pr.deletions,
    changed_files: pr.changed_files,
    url: pr.html_url,
    updated_at: pr.updated_at,
  };
}

export async function listIssues(
  accessToken: string,
  owner: string,
  repo: string,
  options?: { state?: "open" | "closed" | "all"; limit?: number }
): Promise<unknown[]> {
  const safe = assertValidRepo(owner, repo);
  const state = options?.state ?? "open";
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 100);
  const items = await githubRequest<
    Array<{
      number: number;
      title: string;
      state: string;
      user?: { login: string };
      labels?: Array<{ name?: string }>;
      pull_request?: unknown;
      html_url: string;
      updated_at: string;
    }>
  >(
    accessToken,
    `/repos/${safe.owner}/${safe.repo}/issues?state=${state}&per_page=${limit}`
  );
  return items
    .filter((item) => !item.pull_request)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      state: issue.state,
      author: issue.user?.login,
      labels: (issue.labels ?? []).map((l) => l.name).filter(Boolean),
      url: issue.html_url,
      updated_at: issue.updated_at,
    }));
}

export function createIssue(
  accessToken: string,
  owner: string,
  repo: string,
  params: { title: string; body?: string; labels?: string[] }
): Promise<{ number: number; title: string; html_url: string }> {
  const safe = assertValidRepo(owner, repo);
  return githubRequest(accessToken, `/repos/${safe.owner}/${safe.repo}/issues`, {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export function createIssueOrPrComment(
  accessToken: string,
  owner: string,
  repo: string,
  issueNumber: number,
  body: string
): Promise<{ id: number; html_url: string; created_at: string }> {
  const safe = assertValidRepo(owner, repo);
  return githubRequest(
    accessToken,
    `/repos/${safe.owner}/${safe.repo}/issues/${issueNumber}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ body }),
    }
  );
}

export async function searchCode(
  accessToken: string,
  query: string,
  limit = 15
): Promise<unknown> {
  const perPage = Math.min(Math.max(limit, 1), 50);
  const res = await githubRequest<{
    total_count: number;
    items: Array<{
      name: string;
      path: string;
      html_url: string;
      repository: { full_name: string };
    }>;
  }>(
    accessToken,
    `/search/code?q=${encodeURIComponent(query)}&per_page=${perPage}`
  );
  return {
    total_count: res.total_count,
    items: res.items.map((item) => ({
      repo: item.repository.full_name,
      path: item.path,
      url: item.html_url,
    })),
  };
}
