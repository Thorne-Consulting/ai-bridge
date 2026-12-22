import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { WorkerEntrypoint } from "cloudflare:workers";
import { GOOGLE_SCOPES } from "./config";
import { createMcpServer } from "./mcp";
import { oauthHandler } from "./oauth-handler";
import type { AuthProps, Env } from "./types";

export class GChatMcpApiHandler extends WorkerEntrypoint<Env, AuthProps> {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/mcp") {
      return new Response("Not Found", { status: 404 });
    }

    const server = createMcpServer(this.env, this.ctx.props);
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

function getOAuthProvider(request: Request, env: Env): OAuthProvider<Env> {
  const configured = env.MCP_RESOURCE_URL?.trim();
  const resourceUrl = configured || `${new URL(request.url).origin}/mcp`;

  if (cachedProvider && cachedResourceUrl === resourceUrl) {
    return cachedProvider;
  }

  const issuerUrl = new URL(resourceUrl).origin;
  cachedResourceUrl = resourceUrl;
  cachedProvider = new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: GChatMcpApiHandler,
    defaultHandler: oauthHandler,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/token",
    clientRegistrationEndpoint: "/register",
    scopesSupported: [...GOOGLE_SCOPES],
    requiredScopes: [...GOOGLE_SCOPES],
    resourceMetadata: {
      resource: resourceUrl,
      resource_name: "Google Chat MCP Server",
      authorization_servers: [issuerUrl],
    },
  });

  return cachedProvider;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return getOAuthProvider(request, env).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
