# Kimai Connector (`connectors/kimai/`)

Remote MCP server on Cloudflare Workers for **self-hosted Kimai 2** time tracking. Uses `@ai-bridge/auth-core`'s `createTokenLinkHandler` — developers paste their personal Kimai 2 **Bearer API token** once in the browser (verified live via `GET /api/users/me`, encrypted with AES-256-GCM in `OAUTH_KV`). No custom PHP plugin is required for auth.

*(Legacy `X-AUTH-USER`/`X-AUTH-TOKEN` API passwords were removed in Kimai 2 in mid-2026; this connector uses `Authorization: Bearer <token>` exclusively.)*

## One-Time Deployment

```bash
cd connectors/kimai

# 1. Create dedicated KV namespace and paste ID into wrangler.toml
npx wrangler kv namespace create OAUTH_KV

# 2. Set KIMAI_BASE_URL (and MCP_RESOURCE_URL) in wrangler.toml, then deploy once
npm run deploy

# 3. Set encryption key secret
openssl rand -hex 32 | npx wrangler secret put COOKIE_ENCRYPTION_KEY
```

If Kimai runs on a private network, expose only its HTTPS endpoint to Cloudflare via **Cloudflare Tunnel (`cloudflared`)**.

## Tools Exposed

`whoami`, `list_customers`, `list_projects`, `list_activities`, `list_timesheets`, `start_timer`, `stop_timer`, `log_time`.
