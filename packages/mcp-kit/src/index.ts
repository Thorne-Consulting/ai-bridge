import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { WorkerEntrypoint } from "cloudflare:workers";

export {
  checkForConnectorUpdate,
  clearUpdateCheckCache,
  compareSemver,
  extractChangelogSince,
  isStrictSemver,
  registerUpdateCheckTool,
  sanitizeChangelog,
  type UpdateCheckConfig,
  type UpdateCheckResult,
} from "./updates";

export interface McpWorkerEnv {
  OAUTH_KV: KVNamespace;
  /** Canonical RFC 9728 HTTPS URL of the /mcp endpoint (recommended in production). */
  MCP_RESOURCE_URL?: string;
}

export interface McpErrorResult {
  content: Array<{ type: "text"; text: string }>;
  isError: true;
}

export function formatMcpError(error: unknown): McpErrorResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

export function formatMcpJson(payload: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

export interface CreateMcpWorkerOptions<Env extends McpWorkerEnv, Props extends object> {
  resourceName: string;
  scopesSupported: readonly string[];
  defaultHandler: ExportedHandler<Env>;
  createServer: (env: Env, props: Props) => McpServer;
  apiRoute?: string;
}

function wrapWithOAuthProvider<Env extends McpWorkerEnv>(options: {
  apiRoute: string;
  resourceName: string;
  scopesSupported: readonly string[];
  defaultHandler: ExportedHandler<Env>;
  apiHandler: new (ctx: ExecutionContext, env: Env) => WorkerEntrypoint<Env, any> & {
    fetch: (request: Request) => Response | Promise<Response>;
  };
}): ExportedHandler<Env> {
  let cachedResourceUrl: string | null = null;
  let cachedProvider: OAuthProvider<Env> | null = null;

  function getProvider(request: Request, env: Env): OAuthProvider<Env> {
    const configured = env.MCP_RESOURCE_URL?.trim();
    const resourceUrl = configured || `${new URL(request.url).origin}${options.apiRoute}`;

    if (cachedProvider && cachedResourceUrl === resourceUrl) {
      return cachedProvider;
    }

    const issuerUrl = new URL(resourceUrl).origin;
    cachedResourceUrl = resourceUrl;
    cachedProvider = new OAuthProvider<Env>({
      apiRoute: options.apiRoute,
      apiHandler: options.apiHandler,
      defaultHandler: options.defaultHandler,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/token",
      clientRegistrationEndpoint: "/register",
      scopesSupported: [...options.scopesSupported],
      requiredScopes: [...options.scopesSupported],
      resourceMetadata: {
        resource: resourceUrl,
        resource_name: options.resourceName,
        authorization_servers: [issuerUrl],
      },
    });

    return cachedProvider;
  }

  return {
    fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      return getProvider(request, env).fetch(request, env, ctx);
    },
  };
}

/**
 * Builds a complete Cloudflare Worker export combining:
 * - `@cloudflare/workers-oauth-provider` (OAuth 2.1 + RFC 9728 metadata)
 * - Stateless Streamable HTTP MCP transport via `@modelcontextprotocol/sdk`
 */
export function createMcpWorker<Env extends McpWorkerEnv, Props extends object>(
  options: CreateMcpWorkerOptions<Env, Props>
): ExportedHandler<Env> {
  const apiRoute = options.apiRoute ?? "/mcp";

  class ConnectorMcpHandler extends WorkerEntrypoint<Env, Props> {
    override async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      if (url.pathname !== apiRoute) {
        return new Response("Not Found", { status: 404 });
      }

      // This server is stateless and has no SSE stream to offer. Without this 405, a GET
      // opens a stream that closes at once and the client reconnects about once a second.
      // Each reconnect costs a KV read in the OAuth provider.
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
      }

      const server = options.createServer(this.env, this.ctx.props);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

      await server.connect(transport);

      try {
        return await transport.handleRequest(request);
      } finally {
        this.ctx.waitUntil(
          Promise.all([
            transport.close().catch(() => {}),
            server.close().catch(() => {}),
          ])
        );
      }
    }
  }

  return wrapWithOAuthProvider({
    apiRoute,
    resourceName: options.resourceName,
    scopesSupported: options.scopesSupported,
    defaultHandler: options.defaultHandler,
    apiHandler: ConnectorMcpHandler,
  });
}

export interface CreateMcpProxyWorkerOptions<Env extends McpWorkerEnv, Props extends object> {
  resourceName: string;
  scopesSupported: readonly string[];
  defaultHandler: ExportedHandler<Env>;
  /** Full upstream MCP Streamable HTTP endpoint, e.g. https://calendarmcp.googleapis.com/mcp/v1 */
  upstreamUrl: string | ((env: Env) => string);
  /** Returns a fresh upstream Bearer token for the authenticated MCP user. */
  getAccessToken: (env: Env, props: Props) => Promise<string>;
  /** Optional extra headers to attach to upstream requests. */
  extraHeaders?: (env: Env, props: Props) => Record<string, string>;
  apiRoute?: string;
}

const PROXY_REQUEST_HEADERS = [
  "accept",
  "content-type",
  "mcp-session-id",
  "mcp-protocol-version",
  "last-event-id",
] as const;

const PROXY_RESPONSE_HEADERS = [
  "content-type",
  "mcp-session-id",
  "mcp-protocol-version",
  "cache-control",
] as const;

/**
 * Hybrid OAuth-proxying MCP Worker:
 * - Cloudflare Worker owns OAuth 2.1 + DCR + PKCE + encrypted token refresh
 *   (zero client secrets on developer machines)
 * - Forwards Streamable HTTP MCP traffic directly to an official upstream MCP server
 *   (e.g., Google's `calendarmcp.googleapis.com/mcp/v1` or `chatmcp.googleapis.com/mcp/v1`)
 */
export function createMcpProxyWorker<Env extends McpWorkerEnv, Props extends object>(
  options: CreateMcpProxyWorkerOptions<Env, Props>
): ExportedHandler<Env> {
  const apiRoute = options.apiRoute ?? "/mcp";

  class ConnectorMcpProxyHandler extends WorkerEntrypoint<Env, Props> {
    override async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      if (url.pathname !== apiRoute) {
        return new Response("Not Found", { status: 404 });
      }

      if (!["POST", "GET", "DELETE"].includes(request.method)) {
        return new Response("Method Not Allowed", { status: 405 });
      }

      let accessToken: string;
      try {
        accessToken = await options.getAccessToken(this.env, this.ctx.props);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Authentication required.";
        return Response.json(
          {
            jsonrpc: "2.0",
            error: { code: -32001, message },
            id: null,
          },
          { status: 401 }
        );
      }

      const targetBase =
        typeof options.upstreamUrl === "function"
          ? options.upstreamUrl(this.env)
          : options.upstreamUrl;

      const forwardHeaders = new Headers();
      for (const name of PROXY_REQUEST_HEADERS) {
        const val = request.headers.get(name);
        if (val) forwardHeaders.set(name, val);
      }
      forwardHeaders.set("Authorization", `Bearer ${accessToken}`);
      if (options.extraHeaders) {
        for (const [k, v] of Object.entries(options.extraHeaders(this.env, this.ctx.props))) {
          forwardHeaders.set(k, v);
        }
      }

      const body =
        request.method === "POST" ? await request.arrayBuffer() : undefined;

      const upstreamResponse = await fetch(targetBase, {
        method: request.method,
        headers: forwardHeaders,
        body,
      });

      const responseHeaders = new Headers();
      for (const name of PROXY_RESPONSE_HEADERS) {
        const val = upstreamResponse.headers.get(name);
        if (val) responseHeaders.set(name, val);
      }

      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    }
  }

  return wrapWithOAuthProvider({
    apiRoute,
    resourceName: options.resourceName,
    scopesSupported: options.scopesSupported,
    defaultHandler: options.defaultHandler,
    apiHandler: ConnectorMcpProxyHandler,
  });
}
