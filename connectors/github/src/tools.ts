import type { AuthProps } from "@ai-bridge/auth-core";
import { formatMcpError, formatMcpJson } from "@ai-bridge/mcp-kit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getValidGitHubAccessToken } from "./auth";
import {
  createIssue,
  createIssueOrPrComment,
  getAuthenticatedUser,
  getPullRequest,
  listIssues,
  listPullRequests,
  listRepos,
  searchCode,
} from "./client";
import type { Env } from "./types";

export function createGitHubServer(env: Env, props: AuthProps): McpServer {
  const server = new McpServer({
    name: "github-bridge",
    version: "1.0.0",
  });

  server.registerTool(
    "whoami",
    {
      title: "Current GitHub User",
      description: "Returns the authenticated GitHub user profile.",
    },
    async () => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(await getAuthenticatedUser(token));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_repos",
    {
      title: "List GitHub Repositories",
      description: "Lists accessible repositories for the user or a specific organization.",
      inputSchema: {
        org: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ org, limit }) => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(await listRepos(token, { org, limit }));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_prs",
    {
      title: "List Pull Requests",
      description: "Lists pull requests for a repository.",
      inputSchema: {
        owner: z.string().min(1),
        repo: z.string().min(1),
        state: z.enum(["open", "closed", "all"]).optional().default("open"),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ owner, repo, state, limit }) => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(await listPullRequests(token, owner, repo, { state, limit }));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "get_pr",
    {
      title: "Get Pull Request",
      description: "Fetches details for a single pull request.",
      inputSchema: {
        owner: z.string().min(1),
        repo: z.string().min(1),
        pull_number: z.number().int().positive(),
      },
    },
    async ({ owner, repo, pull_number }) => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(await getPullRequest(token, owner, repo, pull_number));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_issues",
    {
      title: "List Issues",
      description: "Lists issues (excluding pull requests) for a repository.",
      inputSchema: {
        owner: z.string().min(1),
        repo: z.string().min(1),
        state: z.enum(["open", "closed", "all"]).optional().default("open"),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ owner, repo, state, limit }) => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(await listIssues(token, owner, repo, { state, limit }));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "create_issue",
    {
      title: "Create GitHub Issue",
      description: "Creates a new issue in a repository. Always confirm repo, title, and body with the user first.",
      inputSchema: {
        owner: z.string().min(1),
        repo: z.string().min(1),
        title: z.string().min(1),
        body: z.string().optional(),
        labels: z.array(z.string()).optional(),
      },
    },
    async ({ owner, repo, title, body, labels }) => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(await createIssue(token, owner, repo, { title, body, labels }));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "comment_on_pr",
    {
      title: "Comment on PR or Issue",
      description: "Posts a comment on a pull request or issue. Always confirm the target and comment body with the user first.",
      inputSchema: {
        owner: z.string().min(1),
        repo: z.string().min(1),
        issue_number: z.number().int().positive(),
        body: z.string().min(1),
      },
    },
    async ({ owner, repo, issue_number, body }) => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(
          await createIssueOrPrComment(token, owner, repo, issue_number, body)
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "search_code",
    {
      title: "Search GitHub Code",
      description: "Searches code across accessible GitHub repositories (supports standard GitHub search qualifiers like `org:Thorne-Consulting`).",
      inputSchema: {
        query: z.string().min(1),
        limit: z.number().int().min(1).max(50).optional(),
      },
    },
    async ({ query, limit }) => {
      try {
        const token = await getValidGitHubAccessToken(env, props.userId);
        return formatMcpJson(await searchCode(token, query, limit));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  return server;
}
