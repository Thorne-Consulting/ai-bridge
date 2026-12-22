import type { AuthRequest } from "@cloudflare/workers-oauth-provider";
import { randomToken, timingSafeEqual } from "./crypto";
import {
  buildCookieHeader,
  escapeHtml,
  getCookie,
  htmlResponse,
  renderErrorPage,
  renderLayout,
} from "./html";
import type { AuthProps, BaseAuthEnv } from "./oauth-proxy";
import { EncryptedKvTokenStore, ReauthRequiredError } from "./token-store";

export interface StoredApiToken {
  apiToken: string;
  updatedAt: number;
}

export interface TokenLinkConfig<Env extends BaseAuthEnv> {
  serviceName: string;
  displayName: string;
  tokenFieldLabel: string;
  instructionsHtml: string;
  keyPrefix?: string;
  stateTtlSeconds?: number;
  verifyToken(apiToken: string, env: Env): Promise<{
    userId: string;
    email: string;
    name: string;
  }>;
}

const DEFAULT_API_TOKEN_PREFIX = "api_tokens:";
const DEFAULT_TTL_SECONDS = 600;

export function createApiTokenStore<Env extends BaseAuthEnv>(
  env: Env,
  keyPrefix = DEFAULT_API_TOKEN_PREFIX
): EncryptedKvTokenStore {
  return new EncryptedKvTokenStore(env.OAUTH_KV, env.COOKIE_ENCRYPTION_KEY, keyPrefix);
}

export async function getStoredApiToken<Env extends BaseAuthEnv>(
  env: Env,
  userId: string,
  keyPrefix = DEFAULT_API_TOKEN_PREFIX
): Promise<string> {
  const store = createApiTokenStore(env, keyPrefix);
  const record = await store.get<StoredApiToken>(userId);
  if (!record?.apiToken) {
    throw new ReauthRequiredError(
      "No API token found for your account. Please run /mcp in Claude Code and click Authenticate."
    );
  }
  return record.apiToken;
}

/**
 * Reusable auth handler for platforms without native OAuth 2.0 (e.g., Kimai,
 * self-hosted APIs, Outline API keys). Claude Code still uses standard OAuth 2.1,
 * while the developer pastes their personal API token once in the browser.
 * The token is validated live, encrypted with AES-256-GCM, and stored server-side.
 */
export function createTokenLinkHandler<Env extends BaseAuthEnv>(
  config: TokenLinkConfig<Env>
): ExportedHandler<Env> {
  const ttl = config.stateTtlSeconds ?? DEFAULT_TTL_SECONDS;
  const csrfCookieName = `${config.serviceName}_csrf`;
  const keyPrefix = config.keyPrefix ?? DEFAULT_API_TOKEN_PREFIX;

  async function renderForm(request: Request, env: Env, errorMessage?: string): Promise<Response> {
    const url = new URL(request.url);
    let oauthReqInfo: AuthRequest;
    try {
      oauthReqInfo = await env.OAUTH_PROVIDER.parseAuthRequest(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid OAuth authorization request.";
      return renderErrorPage("Invalid Authorization Request", message, 400);
    }

    const client = await env.OAUTH_PROVIDER.lookupClient(oauthReqInfo.clientId);
    const clientName = client?.clientName ?? oauthReqInfo.clientId;
    const csrfToken = randomToken(32);
    const secure = url.protocol === "https:";
    const headers = new Headers();
    headers.append(
      "Set-Cookie",
      buildCookieHeader({
        name: csrfCookieName,
        value: csrfToken,
        path: "/authorize",
        maxAge: ttl,
        secure,
      })
    );

    const errorHtml = errorMessage
      ? `<p class="error">${escapeHtml(errorMessage)}</p>`
      : "";

    return htmlResponse(
      renderLayout(
        `Connect ${config.displayName}`,
        `<h1>Connect ${escapeHtml(config.displayName)}</h1>
         <p>Link your personal account for <strong>${escapeHtml(clientName)}</strong>. Your token is verified live and stored encrypted server-side — never on your laptop.</p>
         <div class="meta">${config.instructionsHtml}</div>
         ${errorHtml}
         <form method="POST" action="/authorize${escapeHtml(url.search)}">
           <input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}" />
           <label for="api_token">${escapeHtml(config.tokenFieldLabel)}</label>
           <input id="api_token" name="api_token" type="password" required autocomplete="off" />
           <div class="actions">
             <button type="submit" class="primary">Verify &amp; Connect</button>
           </div>
         </form>`
      ),
      errorMessage ? 401 : 200,
      headers
    );
  }

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);

      if (url.pathname === "/health" && request.method === "GET") {
        return Response.json({ ok: true, service: config.serviceName });
      }

      if (url.pathname === "/authorize") {
        if (request.method === "GET") {
          return renderForm(request, env);
        }
        if (request.method === "POST") {
          if (!env.COOKIE_ENCRYPTION_KEY) {
            return renderErrorPage(
              "Server Misconfigured",
              "COOKIE_ENCRYPTION_KEY secret is not configured.",
              500
            );
          }

          const cookieCsrf = getCookie(request, csrfCookieName);
          const formData = await request.formData();
          const formCsrf = String(formData.get("csrf_token") ?? "");

          if (!cookieCsrf || !formCsrf || !timingSafeEqual(cookieCsrf, formCsrf)) {
            return renderErrorPage(
              "Security Check Failed",
              "Invalid or expired CSRF token. Please restart authentication from Claude Code.",
              403
            );
          }

          const apiToken = String(formData.get("api_token") ?? "").trim();
          if (!apiToken) {
            return renderForm(request, env, "Please enter a valid API token.");
          }

          let oauthReqInfo: AuthRequest;
          try {
            oauthReqInfo = await env.OAUTH_PROVIDER.parseAuthRequest(request);
          } catch (error) {
            const message =
              error instanceof Error ? error.message : "Invalid OAuth authorization request.";
            return renderErrorPage("Invalid Authorization Request", message, 400);
          }

          try {
            const profile = await config.verifyToken(apiToken, env);
            const store = createApiTokenStore(env, keyPrefix);
            await store.put<StoredApiToken>(profile.userId, {
              apiToken,
              updatedAt: Date.now(),
            });

            const props: AuthProps = {
              userId: profile.userId,
              email: profile.email,
              name: profile.name,
            };

            const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
              request: oauthReqInfo,
              userId: profile.userId,
              metadata: { label: props.name, email: props.email },
              scope: oauthReqInfo.scope,
              props,
            });

            const secure = url.protocol === "https:";
            const headers = new Headers({ Location: redirectTo });
            headers.append(
              "Set-Cookie",
              buildCookieHeader({
                name: csrfCookieName,
                value: "",
                path: "/authorize",
                maxAge: 0,
                secure,
              })
            );
            return new Response(null, { status: 302, headers });
          } catch (error) {
            const message =
              error instanceof Error ? error.message : "Could not verify the supplied API token.";
            return renderForm(request, env, message);
          }
        }
        return new Response("Method Not Allowed", { status: 405 });
      }

      if (url.pathname === "/" && request.method === "GET") {
        return htmlResponse(
          renderLayout(
            config.displayName,
            `<h1>${escapeHtml(config.displayName)}</h1>
             <p>Exposes the MCP endpoint at <code>/mcp</code> with encrypted server-side API token storage.</p>
             <p class="meta">Connect using the companion Claude Code plugin and run <code>/mcp</code> to authenticate.</p>`
          )
        );
      }

      return new Response("Not Found", { status: 404 });
    },
  };
}
