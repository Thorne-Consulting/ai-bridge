import type { BaseAuthEnv } from "@ai-bridge/auth-core";
import type { McpWorkerEnv } from "@ai-bridge/mcp-kit";

export interface Env extends BaseAuthEnv, McpWorkerEnv {
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /** Optional GitHub organization login required during sign-in (e.g. "Thorne-Consulting"). */
  ALLOWED_GITHUB_ORG?: string;
}

export interface GitHubUser {
  id: number;
  login: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string;
  html_url?: string;
}

export interface GitHubRepoSummary {
  full_name: string;
  description: string | null;
  private: boolean;
  default_branch: string;
  html_url: string;
  updated_at: string;
}
