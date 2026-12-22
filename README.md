# ai-bridge

Central hub for Thorne Consulting's MCP servers, Claude Code plugins, skills, and AI resources.

Currently includes:

1. [`mcp-server/`](./mcp-server/) — Remote Streamable HTTP MCP server on Cloudflare Workers using `@cloudflare/workers-oauth-provider` and `@modelcontextprotocol/sdk`. Proxies Google Workspace OAuth 2.0, encrypts refresh tokens in Cloudflare KV (`OAUTH_KV`), and exposes `list_spaces` and `send_message`.
2. [`claude-plugin/`](./claude-plugin/) — Shareable Claude Code Plugin (`gchat-update`) with zero client secrets, pointing to the deployed Worker `/mcp` endpoint and providing the `send_update` skill.

## Admin Deployment Checklist (One Time)

1. Enable **Google Chat API** (`chat.googleapis.com`) and save the basic Chat App card in Google Cloud Console.
2. Create an **Internal Web OAuth Client** with redirect URI `https://<WORKER_SUBDOMAIN>.workers.dev/callback`.
3. In `mcp-server/`, create `OAUTH_KV` with `npx wrangler kv namespace create OAUTH_KV` and paste its ID into `mcp-server/wrangler.toml`.
4. Set Worker secrets:
   - `npx wrangler secret put GOOGLE_CLIENT_ID`
   - `npx wrangler secret put GOOGLE_CLIENT_SECRET`
   - `openssl rand -hex 32 | npx wrangler secret put COOKIE_ENCRYPTION_KEY`
5. Deploy with `npm run deploy` inside `mcp-server/` (see [`mcp-server/README.md`](./mcp-server/README.md) for full details).
6. Update the URL in `claude-plugin/.mcp.json` to `https://<WORKER_SUBDOMAIN>.workers.dev/mcp` and share/commit the plugin directory with your team.

## Teammate Install Checklist

1. Start Claude Code with the plugin loaded (either via your team's marketplace or locally with `claude --plugin-dir /path/to/ai-bridge/claude-plugin`).
2. Run `/mcp` inside Claude Code.
3. Select **gchat** and click **Authenticate**.
4. Complete the Google Workspace sign-in in your browser.
5. Ask Claude Code to send an update (e.g. *"Send an update about my recent commits to #engineering"*). Claude will draft 2–4 bullets, look up the space via `list_spaces`, ask for confirmation, and post via `send_message` under your Google account.
