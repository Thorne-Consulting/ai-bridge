# GitHub Connector (`connectors/github/`)

Remote MCP server on Cloudflare Workers using `@ai-bridge/auth-core`'s `createOAuthProxyHandler`. Supports both GitHub OAuth Apps (non-expiring tokens) and GitHub App user-to-server OAuth (rotating refresh tokens), with optional `ALLOWED_GITHUB_ORG` restriction.

## One-Time Setup & Deployment

1. Create a GitHub OAuth App (or GitHub App) with **Authorization callback URL**:
   ```text
   https://github-mcp-server.mythorneai.workers.dev/callback
   ```
2. Deploy:
   ```bash
   cd connectors/github
   npx wrangler kv namespace create OAUTH_KV
   # Paste ID into wrangler.toml and set MCP_RESOURCE_URL (+ optional ALLOWED_GITHUB_ORG)
   npm run deploy
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   openssl rand -hex 32 | npx wrangler secret put COOKIE_ENCRYPTION_KEY
   ```

## Tools Exposed

`whoami`, `list_repos`, `list_prs`, `get_pr`, `list_issues`, `create_issue`, `comment_on_pr`, `search_code`.
