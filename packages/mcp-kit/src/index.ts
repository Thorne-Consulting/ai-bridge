import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { WorkerEntrypoint } from "cloudflare:workers";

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

  let cachedResourceUrl: string | null = null;
  let cachedProvider: OAuthProvider<Env> | null = null;

  function getProvider(request: Request, env: Env): OAuthProvider<Env> {
    const configured = env.MCP_RESOURCE_URL?.trim();
    const resourceUrl = configured || `${new URL(request.url).origin}${apiRoute}`;

    if (cachedProvider && cachedResourceUrl === resourceUrl) {
      return cachedProvider;
    }

    const issuerUrl = new URL(resourceUrl).origin;
    cachedResourceUrl = resourceUrl;
    cachedProvider = new OAuthProvider<Env>({
      apiRoute,
      apiHandler: ConnectorMcpHandler,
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
