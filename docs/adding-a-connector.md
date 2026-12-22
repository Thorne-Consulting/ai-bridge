# Adding a New Connector

Every connector lives in `connectors/<name>/` and reuses `@ai-bridge/auth-core` + `@ai-bridge/mcp-kit`.

## 1. Pick the Auth Adapter

| Upstream Platform Auth | Helper in `@ai-bridge/auth-core` | Examples |
| --- | --- | --- |
| OAuth 2.0 (Authorization Code) | `createOAuthProxyHandler` + `getValidOAuthAccessToken` | Google Chat, GitHub, Outline (OAuth), Slack, Linear |
| Personal API Token (no OAuth) | `createTokenLinkHandler` + `getStoredApiToken` | Kimai, Outline (API key), self-hosted REST APIs |

In both cases, Claude Code uses standard OAuth 2.1 PKCE (`/mcp` → **Authenticate**) with **zero secrets on developer laptops**.

## 2. Create `connectors/<name>/`

```text
connectors/<name>/
├── package.json              # depends on @ai-bridge/auth-core & @ai-bridge/mcp-kit
├── tsconfig.json             # extends ../../tsconfig.base.json
├── wrangler.toml             # own Worker name + own OAUTH_KV binding
├── .dev.vars.example
├── .gitignore
├── README.md                 # upstream setup + wrangler deploy commands
├── src/
│   ├── index.ts              # createMcpWorker(...) (~12 lines)
│   ├── types.ts              # Env extending BaseAuthEnv & McpWorkerEnv
│   ├── auth.ts               # createOAuthProxyHandler OR createTokenLinkHandler
│   ├── client.ts             # upstream HTTP API wrapper
│   └── tools.ts              # McpServer tool definitions
└── plugin/
    ├── .claude-plugin/plugin.json
    ├── .mcp.json             # https://<name>.mcp.<domain>/mcp (no secrets!)
    └── skills/<skill_name>/SKILL.md
```

## 3. Register It in the Repo

1. Add the plugin entry to [`.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json).
2. Ensure `connectors/<name>/package.json` defines `"typecheck": "tsc --noEmit"` and `"build": "wrangler deploy --dry-run --outdir dist"` — Turborepo picks both up automatically in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
3. Include the new plugin JSON paths in the root `validate:plugins` script in [`package.json`](../package.json).
4. Run `npm install && npm run typecheck && npm run build && npm run validate:plugins` from the repo root.

## 4. Deploy (Isolated per Connector)

- Create a dedicated KV namespace: `npx wrangler kv namespace create OAUTH_KV`
- Put upstream secrets via `npx wrangler secret put ...`
- Set `MCP_RESOURCE_URL` in `connectors/<name>/wrangler.toml`
- Run `npm run deploy` inside `connectors/<name>/`

## When NOT to Use Cloudflare Workers

If a future connector needs native binaries (`ffmpeg`, Playwright), Python ML libraries, local filesystem access, or long-lived TCP/DB pools, deploy it in Docker (Node 22 + Hono or Python FastMCP). Because `@ai-bridge/auth-core` and `@ai-bridge/mcp-kit` use Web Standards (`Request`/`Response`, Web Crypto) and a `TokenStore` interface, the tool logic stays portable.
