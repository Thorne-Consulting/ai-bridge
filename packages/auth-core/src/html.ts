export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getCookie(request: Request, name: string): string | null {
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

export function buildCookieHeader(params: {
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

export function htmlResponse(
  html: string,
  status = 200,
  extraHeaders?: Headers,
  formActionOrigin?: string
): Response {
  const headers = new Headers(extraHeaders);
  const formAction = formActionOrigin ? `'self' ${formActionOrigin}` : "'self'";
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set(
    "Content-Security-Policy",
    `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; base-uri 'none'; frame-ancestors 'none'`
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(html, { status, headers });
}

export function renderLayout(title: string, body: string): string {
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
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
    input[type="text"], input[type="password"] { width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(128,128,128,.4); font-size: 14px; margin-bottom: 16px; background: Field; color: FieldText; }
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

export function renderErrorPage(title: string, message: string, status = 400): Response {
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
