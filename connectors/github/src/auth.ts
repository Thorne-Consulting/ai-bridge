import {
  createOAuthProxyHandler,
  getValidOAuthAccessToken,
  type UpstreamTokenResponse,
} from "@ai-bridge/auth-core";
import {
  checkUserInOrg,
  getAuthenticatedUser,
  getPrimaryVerifiedEmail,
} from "./client";
import type { Env } from "./types";

const GITHUB_AUTH_URL = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const TOKEN_KEY_PREFIX = "github_tokens:";

export const GITHUB_SCOPES = ["read:user", "user:email", "read:org", "repo"] as const;

class GitHubOAuthError extends Error {
  constructor(
    message: string,
    public readonly oauthErrorCode?: string
  ) {
    super(message);
    this.name = "GitHubOAuthError";
  }
}

interface RawGitHubTokenResponse extends UpstreamTokenResponse {
  error?: string;
  error_description?: string;
}

async function postGitHubToken(params: URLSearchParams): Promise<UpstreamTokenResponse> {
  const response = await fetch(GITHUB_TOKEN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  const data = (await response.json()) as RawGitHubTokenResponse;
  if (!response.ok || data.error || !data.access_token) {
    throw new GitHubOAuthError(
      `GitHub token request failed (${response.status}): ${data.error_description ?? data.error ?? "Missing access_token"}`,
      data.error
    );
  }
  return data;
}

export function getValidGitHubAccessToken(env: Env, userId: string): Promise<string> {
  return getValidOAuthAccessToken({
    env,
    userId,
    keyPrefix: TOKEN_KEY_PREFIX,
    refreshToken: (refreshToken, currentEnv) =>
      postGitHubToken(
        new URLSearchParams({
          client_id: currentEnv.GITHUB_CLIENT_ID,
          client_secret: currentEnv.GITHUB_CLIENT_SECRET,
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        })
      ),
    isInvalidGrant: (error) =>
      error instanceof GitHubOAuthError && error.oauthErrorCode === "bad_refresh_token",
  });
}

export const githubAuthHandler = createOAuthProxyHandler<Env>({
  serviceName: "github-mcp-server",
  displayName: "GitHub MCP",
  providerLabel: "GitHub",
  formActionOrigin: "https://github.com",
  keyPrefix: TOKEN_KEY_PREFIX,
  // GitHub OAuth Apps issue non-expiring tokens; GitHub Apps include refresh_token.
  requireRefreshToken: false,
  permissionBullets: [
    "View your GitHub profile and organization membership",
    "Read repositories, pull requests, issues, and search code",
    "Create issues and post PR comments when you confirm",
  ],
  validateConfig(env) {
    if (!env.GITHUB_CLIENT_ID) return "GITHUB_CLIENT_ID secret is not configured.";
    if (!env.GITHUB_CLIENT_SECRET) return "GITHUB_CLIENT_SECRET secret is not configured.";
    if (!env.COOKIE_ENCRYPTION_KEY) return "COOKIE_ENCRYPTION_KEY secret is not configured.";
    return null;
  },
  getAllowedHostedDomain: (env) => env.ALLOWED_GITHUB_ORG?.trim() || undefined,
  buildAuthUrl({ env, redirectUri, state }) {
    const url = new URL(GITHUB_AUTH_URL);
    url.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("scope", GITHUB_SCOPES.join(" "));
    url.searchParams.set("state", state);
    return url.toString();
  },
  exchangeCode: ({ env, code, redirectUri }) =>
    postGitHubToken(
      new URLSearchParams({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: redirectUri,
      })
    ),
  async fetchUserProfile(accessToken, env) {
    const user = await getAuthenticatedUser(accessToken);
    const email = user.email ?? (await getPrimaryVerifiedEmail(accessToken)) ?? `${user.login}@users.noreply.github.com`;
    const requiredOrg = env.ALLOWED_GITHUB_ORG?.trim();
    const isMember = requiredOrg ? await checkUserInOrg(accessToken, requiredOrg) : true;
    return {
      userId: String(user.id),
      email,
      name: user.name ?? user.login,
      emailVerified: isMember,
      hostedDomain: requiredOrg && isMember ? requiredOrg : undefined,
    };
  },
});
