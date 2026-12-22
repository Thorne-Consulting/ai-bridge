import {
  OAUTH_CSRF_COOKIE,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_KV_PREFIX,
  OAUTH_STATE_TTL_SECONDS,
} from "./config";
import { pkceChallengeFromVerifier, randomToken, timingSafeEqual } from "./crypto";
import {
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  fetchGoogleUserInfo,
  GoogleOAuthError,
  storeGoogleTokens,
} from "./google-oauth";
import type { AuthProps, Env, PendingOAuthState } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) {
    return null;
  }
  const cookies = header.split(";");
  for (const cookie of cookies) {
    const [rawName, ...rest] = cookie.trim().split("=");
    if (rawName === name) {
      return rest.join("=");
    }
  }
  return null;
}

function buildCookieHeader(params: {
  name: string;
  value: string;
  path: string;
  maxAge: number;
  secure: boolean;
}): string {
  const attributes = [
    `${params.name}=${params.value}`,
    `Path=${params.path}`,
    `Max-Age=${params.maxAge}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (params.secure) {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

function htmlResponse(html: string, status = 200, extraHeaders?: Headers): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com; base-uri 'none'; frame-ancestors 'none'"
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(html, { status, headers });
}

function renderLayout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: Canvas; color: CanvasText; }
    main { width: 100%; max-width: 440px; border: 1px solid rgba(128,128,128,.3); border-radius: 14px; padding: 28px; box-sizing: border-box; }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0 0 16px; line-height: 1.5; font-size: 14px; opacity: .85; }
    ul { margin: 0 0 20px; padding-left: 20px; font-size: 14px; line-height: 1.6; }
    .meta { font-size: 12px; opacity: .7; word-break: break-all; margin-bottom: 20px; }
    .actions { display: flex; gap: 10px; }
    button { flex: 1; padding: 10px 16px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
    .primary { background: #1a73e8; color: #fff; }
    .primary:hover { background: #1557b0; }
    .error { color: #c5221f; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <main>${body}</main>
</body>
</html>`;
}

function renderErrorPage(title: string, message: string, status = 400): Response {
  return htmlResponse(
    renderLayout(
      title,
      `<h1 class="error">${escapeHtml(title)}</h1>
       <p>${escapeHtml(message)}</p>
       <p class="meta">Close this window and try authenticating again via <code>/mcp</code> in Claude Code.</p>`
    ),
    status
  );
}

function assertConfigured(env: Env): string | null {
  if (!env.GOOGLE_CLIENT_ID) return "GOOGLE_CLIENT_ID secret is not configured.";
  if (!env.GOOGLE_CLIENT_SECRET) return "GOOGLE_CLIENT_SECRET secret is not configured.";
  if (!env.COOKIE_ENCRYPTION_KEY) return "COOKIE_ENCRYPTION_KEY secret is not configured.";
  return null;
}

function callbackUrlForRequest(requestUrl: URL): string {
  return `${requestUrl.origin}/callback`;
}

async function handleAuthorizeGet(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const configError = assertConfigured(env);
  if (configError) {
    return renderErrorPage("Server Misconfigured", configError, 500);
  }

  let oauthReqInfo;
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
      name: OAUTH_CSRF_COOKIE,
      value: csrfToken,
      path: "/authorize",
      maxAge: OAUTH_STATE_TTL_SECONDS,
      secure,
    })
  );

  const domainNote = env.ALLOWED_HOSTED_DOMAIN
    ? `<p class="meta">Restricted to Google Workspace domain: <strong>${escapeHtml(env.ALLOWED_HOSTED_DOMAIN)}</strong></p>`
    : "";

  const html = renderLayout(
    "Sign in to Google Chat MCP",
    `<h1>Connect Google Chat</h1>
     <p><strong>${escapeHtml(clientName)}</strong> is requesting permission to act on your behalf in Google Chat:</p>
     <ul>
       <li>View your Google Workspace profile (email and name)</li>
       <li>List Google Chat spaces you belong to</li>
       <li>Send messages to Google Chat spaces you confirm</li>
     </ul>
     ${domainNote}
     <p class="meta">Callback destination: <code>${escapeHtml(redirectHost)}</code></p>
     <form method="POST" action="/authorize${escapeHtml(url.search)}">
       <input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}" />
       <div class="actions">
         <button type="submit" class="primary">Continue with Google Workspace</button>
       </div>
     </form>`
  );

  return htmlResponse(html, 200, headers);
}

async function handleAuthorizePost(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const configError = assertConfigured(env);
  if (configError) {
    return renderErrorPage("Server Misconfigured", configError, 500);
  }

  const cookieCsrf = getCookie(request, OAUTH_CSRF_COOKIE);
  const formData = await request.formData();
  const formCsrf = String(formData.get("csrf_token") ?? "");

  if (!cookieCsrf || !formCsrf || !timingSafeEqual(cookieCsrf, formCsrf)) {
    return renderErrorPage(
      "Security Check Failed",
      "Invalid or expired CSRF token. Please restart authentication from Claude Code.",
      403
    );
  }

  let oauthReqInfo;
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
    `${OAUTH_STATE_KV_PREFIX}${state}`,
    JSON.stringify(pendingState),
    { expirationTtl: OAUTH_STATE_TTL_SECONDS }
  );

  const googleAuthUrl = buildGoogleAuthUrl({
    clientId: env.GOOGLE_CLIENT_ID,
    redirectUri: callbackUrlForRequest(url),
    state,
    codeChallenge,
    hostedDomain: env.ALLOWED_HOSTED_DOMAIN,
  });

  const secure = url.protocol === "https:";
  const headers = new Headers({ Location: googleAuthUrl });
  headers.append(
    "Set-Cookie",
    buildCookieHeader({
      name: OAUTH_CSRF_COOKIE,
      value: "",
      path: "/authorize",
      maxAge: 0,
      secure,
    })
  );
  headers.append(
    "Set-Cookie",
    buildCookieHeader({
      name: OAUTH_STATE_COOKIE,
      value: state,
      path: "/callback",
      maxAge: OAUTH_STATE_TTL_SECONDS,
      secure,
    })
  );

  return new Response(null, { status: 302, headers });
}

async function handleCallback(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const secure = url.protocol === "https:";
  const clearStateCookie = buildCookieHeader({
    name: OAUTH_STATE_COOKIE,
    value: "",
    path: "/callback",
    maxAge: 0,
    secure,
  });

  const googleError = url.searchParams.get("error");
  if (googleError) {
    const description = url.searchParams.get("error_description") ?? googleError;
    const response = renderErrorPage("Google Sign-In Cancelled", description, 400);
    response.headers.append("Set-Cookie", clearStateCookie);
    return response;
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = getCookie(request, OAUTH_STATE_COOKIE);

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

  const stateKey = `${OAUTH_STATE_KV_PREFIX}${state}`;
  const rawState = await env.OAUTH_KV.get(stateKey);
  await env.OAUTH_KV.delete(stateKey); // Single-use state prevents replay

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
    const tokenResponse = await exchangeCodeForTokens({
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      code,
      codeVerifier: pendingState.codeVerifier,
      redirectUri: callbackUrlForRequest(url),
    });

    const userInfo = await fetchGoogleUserInfo(tokenResponse.access_token);

    if (env.ALLOWED_HOSTED_DOMAIN) {
      const expected = env.ALLOWED_HOSTED_DOMAIN.toLowerCase();
      const actual = userInfo.hd?.toLowerCase();
      if (!userInfo.email_verified || actual !== expected) {
        const response = renderErrorPage(
          "Unauthorized Domain",
          `Only verified accounts from ${env.ALLOWED_HOSTED_DOMAIN} may access this MCP server.`,
          403
        );
        response.headers.append("Set-Cookie", clearStateCookie);
        return response;
      }
    }

    await storeGoogleTokens(env, userInfo.sub, tokenResponse);

    const props: AuthProps = {
      userId: userInfo.sub,
      email: userInfo.email,
      name: userInfo.name ?? userInfo.email,
    };

    const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
      request: pendingState.oauthReqInfo,
      userId: userInfo.sub,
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
      error instanceof GoogleOAuthError || error instanceof Error
        ? error.message
        : "Failed to complete Google OAuth sign-in.";
    const response = renderErrorPage("Authentication Failed", message, 500);
    response.headers.append("Set-Cookie", clearStateCookie);
    return response;
  }
}

export const oauthHandler: ExportedHandler<Env> = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ ok: true, service: "gchat-mcp-server" });
    }

    if (url.pathname === "/authorize") {
      if (request.method === "GET") {
        return handleAuthorizeGet(request, env);
      }
      if (request.method === "POST") {
        return handleAuthorizePost(request, env);
      }
      return new Response("Method Not Allowed", { status: 405 });
    }

    if (url.pathname === "/callback" && request.method === "GET") {
      return handleCallback(request, env);
    }

    if (url.pathname === "/" && request.method === "GET") {
      return htmlResponse(
        renderLayout(
          "Google Chat MCP Server",
          `<h1>Google Chat Remote MCP Server</h1>
           <p>This Cloudflare Worker proxies Google Workspace OAuth 2.0 and exposes the Google Chat MCP endpoint at <code>/mcp</code>.</p>
           <p class="meta">Connect using the <code>gchat-update</code> Claude Code plugin and run <code>/mcp</code> to authenticate.</p>`
        )
      );
    }

    return new Response("Not Found", { status: 404 });
  },
};
