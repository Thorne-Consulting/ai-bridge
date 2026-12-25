# Outline Connector (`connectors/outline/`)

Remote MCP server on Cloudflare Workers for **Outline** (Cloud or self-hosted). Uses `@ai-bridge/auth-core`'s `createTokenLinkHandler` — developers paste their personal Outline API key once in the browser (verified live via `POST /api/auth.info`, encrypted with AES-256-GCM in `OAUTH_KV`).

*(If you later enable OAuth 2.0 on your Outline instance, you can swap `createTokenLinkHandler` for `createOAuthProxyHandler` in `src/auth.ts` without touching `src/client.ts` or `src/tools.ts`.)*

## One-Time Deployment

```bash
cd connectors/outline

# 1. Create dedicated KV namespace and paste ID into wrangler.toml
npx wrangler kv namespace create OAUTH_KV

# 2. Set OUTLINE_BASE_URL (and MCP_RESOURCE_URL) in wrangler.toml, then deploy once
npm run deploy

# 3. Set encryption key secret
openssl rand -hex 32 | npx wrangler secret put COOKIE_ENCRYPTION_KEY
```

## Tools Exposed

`whoami`, `list_collections`, `list_docs`, `search_docs`, `get_doc`, `create_doc`, `update_doc`.
