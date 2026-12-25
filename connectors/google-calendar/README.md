# Google Calendar Connector (`connectors/google-calendar/`)

**Hybrid OAuth-proxying MCP bridge** using `@ai-bridge/mcp-kit`'s `createMcpProxyWorker`:
- Cloudflare Worker handles OAuth 2.1 + Dynamic Client Registration + PKCE + encrypted Google refresh tokens (zero client secrets on dev machines).
- Proxies authenticated Streamable HTTP MCP traffic straight to Google's official **`https://calendarmcp.googleapis.com/mcp/v1`** endpoint.

## One-Time Google Cloud Setup

You can reuse the same **`thorne-ai-bridge`** Google Cloud project:
1. Enable **Google Calendar API** (`calendar-json.googleapis.com`) and **Calendar MCP API** (`calendarmcp.googleapis.com`).
2. Under **Google Auth Platform → Data Access**, add:
   - `https://www.googleapis.com/auth/calendar.readonly`
   - `https://www.googleapis.com/auth/calendar.events`
3. Under **Google Auth Platform → Clients → AI Connector MCP Server**, add Authorized redirect URI:
   ```text
   https://gcal-mcp-server.mythorneai.workers.dev/callback
   ```

## Deployment

```bash
cd connectors/google-calendar
npx wrangler kv namespace create OAUTH_KV
# Paste ID into wrangler.toml and set MCP_RESOURCE_URL
npm run deploy
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
openssl rand -hex 32 | npx wrangler secret put COOKIE_ENCRYPTION_KEY
```
