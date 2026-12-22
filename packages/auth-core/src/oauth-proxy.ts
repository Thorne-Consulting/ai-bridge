import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { pkceChallengeFromVerifier, randomToken, timingSafeEqual } from "./crypto";
import {
  buildCookieHeader,
  escapeHtml,
  getCookie,
  htmlResponse,
  renderErrorPage,
  renderLayout,
} from "./html";
import { EncryptedKvTokenStore, ReauthRequiredError } from "./token-store";

export interface BaseAuthEnv {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  COOKIE_ENCRYPTION_KEY: string;
}

export interface AuthProps {
  userId: string;
  email: string;
  name: string;
}

export interface StoredOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  updatedAt: number;
}

export interface UpstreamTokenResponse {
  access_token: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
}

export interface UpstreamUserProfile {
  userId: string;
  email: string;
  name: string;
  emailVerified?: boolean;
  hostedDomain?: string;
}

interface PendingOAuthState {
  oauthReqInfo: AuthRequest;
  codeVerifier: string;
  createdAt: number;
}

export interface OAuthProxyConfig<Env extends BaseAuthEnv> {
  serviceName: string;
  displayName: string;
  providerLabel: string;
  permissionBullets: readonly string[];
  formActionOrigin: string;
  stateTtlSeconds?: number;
  keyPrefix?: string;
  validateConfig(env: Env): string | null;
  buildAuthUrl(params: {
    env: Env;
    redirectUri: string;
    state: string;
    codeChallenge: string;
  }): string;
  exchangeCode(params: {
    env: Env;
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<UpstreamTokenResponse>;
  fetchUserProfile(accessToken: string, env: Env): Promise<UpstreamUserProfile>;
  getAllowedHostedDomain?(env: Env): string | undefined;
  requireRefreshToken?: boolean;
}

const DEFAULT_STATE_TTL_SECONDS = 600;
const DEFAULT_TOKEN_KEY_PREFIX = "oauth_tokens:";
const DEFAULT_STATE_KEY_PREFIX = "oauth_state:";
const DEFAULT_REFRESH_BUFFER_MS = 60_000;

export function createOAuthTokenStore<Env extends BaseAuthEnv>(
  env: Env,
  keyPrefix = DEFAULT_TOKEN_KEY_PREFIX
): EncryptedKvTokenStore {
  return new EncryptedKvTokenStore(env.OAUTH_KV, env.COOKIE_ENCRYPTION_KEY, keyPrefix);
}

export async function saveOAuthTokens<Env extends BaseAuthEnv>(
  env: Env,
  userId: string,
  tokenResponse: UpstreamTokenResponse,
  options?: { keyPrefix?: string; requireRefreshToken?: boolean }
): Promise<StoredOAuthTokens> {
  const store = createOAuthTokenStore(env, options?.keyPrefix);
  const existing = await store.get<StoredOAuthTokens>(userId).catch(() => null);
  const refreshToken = tokenResponse.refresh_token ?? existing?.refreshToken;

  if (options?.requireRefreshToken && !refreshToken) {
    throw new Error(
      "Upstream OAuth provider did not return a refresh_token. Revoke existing app permissions and sign in again."
    );
  }

  const stored: StoredOAuthTokens = {
    accessToken: tokenResponse.access_token,
    ...(refreshToken ? { refreshToken } : {}),
    ...(tokenResponse.expires_in
      ? { expiresAt: Date.now() + tokenResponse.expires_in * 1000 }
      : {}),
    scope: tokenResponse.scope ?? existing?.scope,
    updatedAt: Date.now(),
  };

  await store.put(userId, stored);
  return stored;
}

export async function getValidOAuthAccessToken<Env extends BaseAuthEnv>(params: {
  env: Env;
  userId: string;
  keyPrefix?: string;
  refreshBufferMs?: number;
  refreshToken: (refreshToken: string, env: Env) => Promise<UpstreamTokenResponse>;
  isInvalidGrant?: (error: unknown) => boolean;
}): Promise<string> {
  const store = createOAuthTokenStore(params.env, params.keyPrefix);
  const stored = await store.get<StoredOAuthTokens>(params.userId);
  if (!stored) {
    throw new ReauthRequiredError(
      "No saved credentials found for your account. Please run /mcp in Claude Code and re-authenticate."
    );
  }

  const bufferMs = params.refreshBufferMs ?? DEFAULT_REFRESH_BUFFER_MS;
  if (!stored.expiresAt || stored.expiresAt > Date.now() + bufferMs) {
    return stored.accessToken;
  }

  if (!stored.refreshToken) {
    await store.delete(params.userId);
    throw new ReauthRequiredError(
      "Your session expired and no refresh token is stored. Please run /mcp in Claude Code and click Authenticate."
    );
  }

  try {
    const refreshed = await params.refreshToken(stored.refreshToken, params.env);
    const updated = await saveOAuthTokens(params.env, params.userId, refreshed, {
      keyPrefix: params.keyPrefix,
    });
    return updated.accessToken;
  } catch (error) {
    if (params.isInvalidGrant?.(error)) {
      await store.delete(params.userId);
      throw new ReauthRequiredError(
        "Your upstream session has expired or been revoked. Please run /mcp in Claude Code and click Authenticate."
      );
    }
    throw error;
  }
}

export function createOAuthProxyHandler<Env extends BaseAuthEnv>(
  config: OAuthProxyConfig<Env>
): ExportedHandler<Env> {
  const stateTtl = config.stateTtlSeconds ?? DEFAULT_STATE_TTL_SECONDS;
  const csrfCookieName = `${config.serviceName}_csrf`;
  const stateCookieName = `${config.serviceName}_state`;
  const tokenPrefix = config.keyPrefix ?? DEFAULT_TOKEN_KEY_PREFIX;

  async function handleAuthorizeGet(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const configError = config.validateConfig(env);
    if (configError) {
      return renderErrorPage("Server Misconfigured", configError, 500);
    }

    let oauthReqInfo: AuthRequest;
    try {
      oauthReqInfo = await env.OAUTH_PROVIDER.parseAuthRequest(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid OAuth authorization request.";
      return renderErrorPage("Invalid Authorization Request", message, 400);
    }

    if (!oauthReqInfo.clientId) {
      return renderErrorPage("Invalid Authorization Request", "Missing client_id parameter.", 400);
    }

    const client = await env.OAUTH_PROVIDER.lookupClient(oauthReqInfo.clientId);
    const clientName = client?.clientName ?? oauthReqInfo.clientId;
    const redirectHost = (() => {
      try {
        return new URL(oauthReqInfo.redirectUri).host;
      } catch {
        return oauthReqInfo.redirectUri;
      }
    })();

    const csrfToken = randomToken(32);
    const secure = url.protocol === "https:";
    const headers = new Headers();
    headers.append(
      "Set-Cookie",
      buildCookieHeader({
        name: csrfCookieName,
        value: csrfToken,
        path: "/authorize",
        maxAge: stateTtl,
        secure,
      })
    );

    const hostedDomain = config.getAllowedHostedDomain?.(env);
    const domainNote = hostedDomain
      ? `<p class="meta">Restricted to domain: <strong>${escapeHtml(hostedDomain)}</strong></p>`
      : "";

    const bulletsHtml = config.permissionBullets
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("\n       ");

    const html = renderLayout(
      `Sign in to ${config.displayName}`,
      `<h1>Connect ${escapeHtml(config.displayName)}</h1>
       <p><strong>${escapeHtml(clientName)}</strong> is requesting access on your behalf:</p>
       <ul>
       ${bulletsHtml}
       </ul>
       ${domainNote}
       <p class="meta">Callback destination: <code>${escapeHtml(redirectHost)}</code></p>
       <form method="POST" action="/authorize${escapeHtml(url.search)}">
         <input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}" />
         <div class="actions">
           <button type="submit" class="primary">Continue with ${escapeHtml(config.providerLabel)}</button>
         </div>
       </form>`
    );

    return htmlResponse(html, 200, headers, config.formActionOrigin);
  }

  async function handleAuthorizePost(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const configError = config.validateConfig(env);
    if (configError) {
      return renderErrorPage("Server Misconfigured", configError, 500);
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

    let oauthReqInfo: AuthRequest;
    try {
      oauthReqInfo = await env.OAUTH_PROVIDER.parseAuthRequest(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid OAuth authorization request.";
      return renderErrorPage("Invalid Authorization Request", message, 400);
    }

    const state = randomToken(32);
    const codeVerifier = randomToken(32);
    const codeChallenge = await pkceChallengeFromVerifier(codeVerifier);

    const pendingState: PendingOAuthState = {
      oauthReqInfo,
      codeVerifier,
      createdAt: Date.now(),
    };

    await env.OAUTH_KV.put(
      `${DEFAULT_STATE_KEY_PREFIX}${state}`,
      JSON.stringify(pendingState),
      { expirationTtl: stateTtl }
    );

    const authUrl = config.buildAuthUrl({
      env,
      redirectUri: `${url.origin}/callback`,
      state,
      codeChallenge,
    });

    const secure = url.protocol === "https:";
    const headers = new Headers({ Location: authUrl });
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
    headers.append(
      "Set-Cookie",
      buildCookieHeader({
        name: stateCookieName,
        value: state,
        path: "/callback",
        maxAge: stateTtl,
        secure,
      })
    );

    return new Response(null, { status: 302, headers });
  }

  async function handleCallback(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const secure = url.protocol === "https:";
    const clearStateCookie = buildCookieHeader({
      name: stateCookieName,
      value: "",
      path: "/callback",
      maxAge: 0,
      secure,
    });

    const oauthError = url.searchParams.get("error");
    if (oauthError) {
      const description = url.searchParams.get("error_description") ?? oauthError;
      const response = renderErrorPage(`${config.providerLabel} Sign-In Cancelled`, description, 400);
      response.headers.append("Set-Cookie", clearStateCookie);
      return response;
    }

    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const cookieState = getCookie(request, stateCookieName);

    if (!code || !state) {
      return renderErrorPage(
        "Missing OAuth Parameters",
        "The callback request is missing the authorization code or state.",
        400
      );
    }

    if (!cookieState || !timingSafeEqual(cookieState, state)) {
      const response = renderErrorPage(
        "Invalid OAuth State",
        "Your browser session does not match this sign-in attempt. Please try again from Claude Code.",
        403
      );
      response.headers.append("Set-Cookie", clearStateCookie);
      return response;
    }

    const stateKey = `${DEFAULT_STATE_KEY_PREFIX}${state}`;
    const rawState = await env.OAUTH_KV.get(stateKey);
    await env.OAUTH_KV.delete(stateKey);

    if (!rawState) {
      const response = renderErrorPage(
        "Expired Sign-In Session",
        "This sign-in link has expired or was already used. Please try again.",
        400
      );
      response.headers.append("Set-Cookie", clearStateCookie);
      return response;
    }

    const pendingState = JSON.parse(rawState) as PendingOAuthState;

    try {
      const tokenResponse = await config.exchangeCode({
        env,
        code,
        codeVerifier: pendingState.codeVerifier,
        redirectUri: `${url.origin}/callback`,
      });

      const profile = await config.fetchUserProfile(tokenResponse.access_token, env);
      const allowedDomain = config.getAllowedHostedDomain?.(env);

      if (allowedDomain) {
        if (!profile.emailVerified || profile.hostedDomain?.toLowerCase() !== allowedDomain.toLowerCase()) {
          const response = renderErrorPage(
            "Unauthorized Domain",
            `Only verified accounts from ${allowedDomain} may access this MCP server.`,
            403
          );
          response.headers.append("Set-Cookie", clearStateCookie);
          return response;
        }
      }

      await saveOAuthTokens(env, profile.userId, tokenResponse, {
        keyPrefix: tokenPrefix,
        requireRefreshToken: config.requireRefreshToken,
      });

      const props: AuthProps = {
        userId: profile.userId,
        email: profile.email,
        name: profile.name,
      };

      const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
        request: pendingState.oauthReqInfo,
        userId: profile.userId,
        metadata: {
          label: props.name,
          email: props.email,
        },
        scope: pendingState.oauthReqInfo.scope,
        props,
      });

      const headers = new Headers({ Location: redirectTo });
      headers.append("Set-Cookie", clearStateCookie);
      return new Response(null, { status: 302, headers });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : `Failed to complete ${config.providerLabel} sign-in.`;
      const response = renderErrorPage("Authentication Failed", message, 500);
      response.headers.append("Set-Cookie", clearStateCookie);
      return response;
    }
  }

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);

      if (url.pathname === "/health" && request.method === "GET") {
        return Response.json({ ok: true, service: config.serviceName });
      }

      if (url.pathname === "/authorize") {
        if (request.method === "GET") return handleAuthorizeGet(request, env);
        if (request.method === "POST") return handleAuthorizePost(request, env);
        return new Response("Method Not Allowed", { status: 405 });
      }

      if (url.pathname === "/callback" && request.method === "GET") {
        return handleCallback(request, env);
      }

      if (url.pathname === "/" && request.method === "GET") {
        return htmlResponse(
          renderLayout(
            config.displayName,
            `<h1>${escapeHtml(config.displayName)}</h1>
             <p>This Cloudflare Worker proxies ${escapeHtml(config.providerLabel)} OAuth 2.0 and exposes the MCP endpoint at <code>/mcp</code>.</p>
             <p class="meta">Connect using the companion Claude Code plugin and run <code>/mcp</code> to authenticate.</p>`
          )
        );
      }

      return new Response("Not Found", { status: 404 });
    },
  };
}
