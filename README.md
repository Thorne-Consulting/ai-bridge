# ai-bridge

Central monorepo for Thorne Consulting's remote MCP servers, Claude Code plugins, skills, and self-hosted platform extensions.

## Repository Layout

```text
ai-bridge/
├── .claude-plugin/
│   └── marketplace.json            # Team Claude Code plugin marketplace
├── .github/workflows/
│   ├── ci.yml                      # Typecheck, manifest validation, Wrangler dry-run
│   └── deploy.yml                  # Path-filtered Cloudflare Workers CD on push to main
├── packages/
│   ├── auth-core/                  # Shared OAuth 2.1 proxy, API-token linking, AES-256-GCM encryption
│   └── mcp-kit/                    # Shared Web Standard Streamable HTTP MCP Worker wrapper
├── connectors/
│   └── google-chat/                # Google Chat MCP Worker + gchat-update Claude Code plugin
├── extensions/                     # Platform-side plugins (e.g., custom Kimai 2 PHP/Symfony bundles)
└── docs/
    └── adding-a-connector.md       # Checklist for adding new connectors
```

## Planned Connectors

| Connector | Auth Adapter | Status |
| --- | --- | --- |
| [`google-chat`](./connectors/google-chat/) | `OAuthProxyAdapter` (Google Workspace OAuth 2.0) | Live (auto-deploys via CD) |
| [`kimai`](./connectors/kimai/) | `TokenLinkAdapter` (Kimai 2 Bearer API token) | Ready to deploy |
| [`outline`](./connectors/outline/) | `TokenLinkAdapter` (Outline API token) | Ready to deploy |
| [`github`](./connectors/github/) | `OAuthProxyAdapter` (GitHub OAuth / GitHub App) | Ready to deploy |
| [`google-calendar`](./connectors/google-calendar/) | `OAuthProxyAdapter` + `createMcpProxyWorker` (`calendarmcp.googleapis.com/mcp/v1`) | Ready to deploy |

## Quick Commands

```bash
# Install all workspaces from repo root
npm install

# Typecheck packages and connectors
npm run typecheck

# Validate plugin and marketplace JSON manifests
npm run validate:plugins
```

## Deployment & Usage

- **Google Chat setup & deploy:** see [`connectors/google-chat/README.md`](./connectors/google-chat/README.md)
- **Adding a new connector:** see [`docs/adding-a-connector.md`](./docs/adding-a-connector.md)
- **Self-hosted platform extensions (e.g., Kimai PHP plugins):** see [`extensions/README.md`](./extensions/README.md)

### Teammate Install (Claude Code Marketplace)

```text
/plugin marketplace add Thorne-Consulting/ai-bridge
```

Then install `gchat-update`, run `/mcp`, select **gchat**, and click **Authenticate**.

Full first-time checklist (install, sign-in, verification, org-wide rollout): [`connectors/google-chat/plugin/SETUP.md`](./connectors/google-chat/plugin/SETUP.md).
