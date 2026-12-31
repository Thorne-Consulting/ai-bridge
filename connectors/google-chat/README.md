# Google Chat Connector (`connectors/google-chat/`)

Cloudflare Worker that acts as an OAuth 2.1 authorization server (via `@cloudflare/workers-oauth-provider`) proxying Google Workspace OAuth 2.0, and exposes a stateless Streamable HTTP MCP endpoint at `/mcp` (via `@modelcontextprotocol/sdk`).

Developers sign in once through their browser using standard PKCE OAuth. No Google client ID or secret ever touches developer machines.

## Endpoints

| Path | Purpose |
| --- | --- |
| `POST /mcp` | Protected MCP Streamable HTTP endpoint (`list_spaces`, `send_message`). |
| `GET/POST /authorize` | OAuth consent screen and redirect to Google Workspace OAuth 2.0. |
| `GET /callback` | Google OAuth callback; stores AES-GCM-encrypted tokens in `OAUTH_KV`. |
| `POST /token` | OAuth 2.1 token & refresh endpoint (managed by `OAuthProvider`). |
| `POST /register` | Dynamic client registration for Claude Code (managed by `OAuthProvider`). |
| `GET /health` | Unauthenticated health check (`{ "ok": true }`). |

## OAuth Scopes Requested

- `openid`
- `email`
- `profile`
- `https://www.googleapis.com/auth/chat.spaces.readonly`
- `https://www.googleapis.com/auth/chat.messages.create`

`access_type=offline` and `prompt=consent` are sent so Google issues a refresh token. Expired Google access tokens are automatically refreshed server-side before calling the Google Chat API.

---

## One-Time Google Cloud Console Setup

1. **Create or select a Google Cloud project** inside your Google Workspace organization.
2. **Enable the Google Chat API**:
   - Go to **APIs & Services → Library**.
   - Search for **Google Chat API** (`chat.googleapis.com`) and click **Enable**.
3. **Configure the basic Google Chat App card** *(required by Google before calling the Chat API)*:
   - Go to **APIs & Services → Enabled APIs & services → Google Chat API → Configuration**.
   - Fill in:
     - **App name**: e.g. `Team Updates MCP`
     - **Avatar URL**: any valid HTTPS image URL (e.g. your company logo)
     - **Description**: e.g. `Posts developer status updates on behalf of signed-in users`
   - Under **Interactive features**, leave bot interaction disabled unless you need it.
   - Under **Visibility**, select your organization/domain (or add specific test users).
   - Click **Save**.
4. **Configure the OAuth Consent Screen** (Google Auth Platform):
   - Set **User Type** to **Internal** (restricts login to your Google Workspace organization).
   - Add the scopes:
     - `openid`, `email`, `profile`
     - `https://www.googleapis.com/auth/chat.spaces.readonly`
     - `https://www.googleapis.com/auth/chat.messages.create`
5. **Create an Internal Web OAuth Client**:
   - Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**.
   - Application type: **Web application**.
   - Name: `gchat-mcp-server`.
   - **Authorized redirect URIs**: add your deployed Worker callback URL:
     ```text
     https://<WORKER_SUBDOMAIN>.workers.dev/callback
     ```
     *(For local testing with `wrangler dev`, you can also add `http://localhost:8787/callback`.)*
   - Save and copy the **Client ID** and **Client Secret**.

---

## Cloudflare Worker Deployment

Run these commands from `connectors/google-chat/`:

```bash
# 1. Install dependencies & verify TypeScript compiles
npm install
npm run typecheck

# 2. Log in to Cloudflare (one time)
npx wrangler login

# 3. Create the KV namespace for OAuth state & encrypted Google tokens
npx wrangler kv namespace create OAUTH_KV
```

Copy the returned `id` into `wrangler.toml`:

```toml
[[kv_namespaces]]
binding = "OAUTH_KV"
id = "<PASTE_KV_NAMESPACE_ID_HERE>"
```

*(Recommended in production)* Pin `MCP_RESOURCE_URL` (for strict RFC 9728 / RFC 8707 audience binding) and optionally restrict login to your Workspace domain in `wrangler.toml`:

```toml
[vars]
MCP_RESOURCE_URL = "https://gchat-mcp-server.<YOUR_SUBDOMAIN>.workers.dev/mcp"
ALLOWED_HOSTED_DOMAIN = "yourcompany.com"
```

Next, upload the three required secrets (never commit these or put them in `wrangler.toml`):

```bash
# 4. Set Google OAuth Client ID
npx wrangler secret put GOOGLE_CLIENT_ID

# 5. Set Google OAuth Client Secret
npx wrangler secret put GOOGLE_CLIENT_SECRET

# 6. Generate and set a 32-byte AES-GCM encryption key
openssl rand -hex 32 | npx wrangler secret put COOKIE_ENCRYPTION_KEY

# 7. Deploy the Worker
npm run deploy

# 8. Optional, but needed for a reliable `check_updates`: a GitHub token.
#    Create a fine-grained token with "Public repositories (read-only)" access and no extra permissions.
#    Without it, GitHub limits the Worker by its shared IP address and the check fails often.
npx wrangler secret put GITHUB_TOKEN
```

Wrangler will print your deployed URL (e.g. `https://gchat-mcp-server.<YOUR_SUBDOMAIN>.workers.dev`).

Verify deployment:

```bash
curl https://gchat-mcp-server.<YOUR_SUBDOMAIN>.workers.dev/health
# Expected: {"ok":true,"service":"gchat-mcp-server"}
```

Make sure that exact origin's `/callback` URL is registered in your Google Cloud OAuth Client's **Authorized redirect URIs**, and update `plugins/thornex-engineering/.mcp.json` with `https://<WORKER_SUBDOMAIN>.workers.dev/mcp`.

---

## Local Development

```bash
cp .dev.vars.example .dev.vars
# Fill in GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and COOKIE_ENCRYPTION_KEY
npm run dev
```

Note: `.dev.vars` is gitignored and never deployed.

## Security Notes

- **Zero secrets on developer laptops**: Only the public Worker `/mcp` URL lives in `plugins/thornex-engineering/.mcp.json`.
- **Encrypted tokens at rest**: Google access and refresh tokens are encrypted with AES-256-GCM (HKDF-derived from `COOKIE_ENCRYPTION_KEY`) before storage in `OAUTH_KV`.
- **CSRF & replay protection**: `/authorize` enforces a double-submit CSRF cookie; `/callback` enforces a short-lived `HttpOnly` state-binding cookie, single-use KV state deletion, and upstream PKCE (`S256`).
- **Path validation**: `send_message` strictly validates `space_name` against `^spaces/[a-zA-Z0-9_-]+$` before calling Google Chat.
