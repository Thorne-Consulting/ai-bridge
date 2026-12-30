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
└── src/
    ├── index.ts              # createMcpWorker(...) (~12 lines)
    ├── types.ts              # Env extending BaseAuthEnv & McpWorkerEnv
    ├── auth.ts               # createOAuthProxyHandler OR createTokenLinkHandler
    ├── client.ts             # upstream HTTP API wrapper
    └── tools.ts              # McpServer tool definitions
```

The Claude Code side does not live in the connector folder. Everything ships in the one plugin, [`plugins/thornex-engineering/`](../plugins/thornex-engineering/).

## 3. Register It in the Repo

1. When the Worker is live, add it to the plugin. A server that is not deployed shows as failed for every user.
   - Add the server to [`plugins/thornex-engineering/.mcp.json`](../plugins/thornex-engineering/.mcp.json). Use the plain service name as the key (`kimai`, not `kimai-time`), so it shows as `plugin:thornex-engineering:kimai`.
   - Add its skill at `plugins/thornex-engineering/skills/<skill_name>/SKILL.md`.
   - Bump `version` in the plugin's `plugin.json` and in [`.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json), and add a `## [x.y.z]` section to the plugin's `CHANGELOG.md`.
2. Ensure `connectors/<name>/package.json` defines `"typecheck": "tsc --noEmit"` and `"build": "wrangler deploy --dry-run --outdir dist"` — Turborepo picks both up automatically in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
3. Run `npm install && npm run typecheck && npm run build && npm run validate:plugins` from the repo root.

## 4. Deploy (Automated CD + One-Time Setup)

- Create a dedicated KV namespace: `npx wrangler kv namespace create OAUTH_KV` and commit its ID into `connectors/<name>/wrangler.toml`.
- Put upstream runtime secrets in Cloudflare (one time; preserved across CD deploys): `npx wrangler secret put ...`
- Set `MCP_RESOURCE_URL` in `connectors/<name>/wrangler.toml` so CD runs a post-deploy `/health` smoke check.
- Register `<name>` in `ALL_CONNECTORS` and `workflow_dispatch.inputs.connector.options` in [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml).
- Every merge to `main` touching `connectors/<name>/**` or `packages/**` deploys automatically. You can also run `npm run deploy` inside `connectors/<name>/` or trigger **Deploy Connectors** manually in GitHub Actions.

## When NOT to Use Cloudflare Workers

If a future connector needs native binaries (`ffmpeg`, Playwright), Python ML libraries, local filesystem access, or long-lived TCP/DB pools, deploy it in Docker (Node 22 + Hono or Python FastMCP). Because `@ai-bridge/auth-core` and `@ai-bridge/mcp-kit` use Web Standards (`Request`/`Response`, Web Crypto) and a `TokenStore` interface, the tool logic stays portable.
