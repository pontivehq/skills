---
name: pontive-protect-mcp-server
description: Protect a remote MCP server with Pontive as its OAuth authorization server - verify Pontive access tokens, answer the 401 and 403 challenges MCP clients follow, serve protected resource metadata (RFC 9728), and enforce per-tool scopes, with @pontive/pontkit-server in TypeScript, the pontive package in Python, pontive-go in Go, or with Envoy or agentgateway. Use when the user builds an MCP server and wants Claude, ChatGPT, Cursor or other MCP clients to sign users in with Pontive.
---

# Protect an MCP server with Pontive

Read first: https://www.pontive.com/docs/sdk/mcp-server.md (TypeScript). Python, with the MCP
Python SDK: https://www.pontive.com/docs/python/mcp-server.md. Go, with the official Go MCP SDK:
https://www.pontive.com/docs/go/mcp-server.md. Any other language, at a gateway:
https://www.pontive.com/docs/sdk/mcp-server-envoy.md and
https://www.pontive.com/docs/sdk/mcp-server-agentgateway.md. Token basics:
https://www.pontive.com/docs/guides/protect-an-api.md

## 1. Register the server as an API

Identifier = the server's URL, e.g. `https://mcp.acme.com/mcp`, with its scopes. Dashboard *APIs*, or
the Pontive MCP server's `create_api`. *APIs → Scopes → Import MCP tools* turns `tools/list` into one
`tool:<name>` scope per tool, or groups you name. MCP clients register themselves with Pontive by
CIMD or DCR; nothing to create for each client.

## 2. Guard it

```sh
npm install @pontive/pontkit-server @modelcontextprotocol/sdk
```

```ts title="pontive.ts"
import { createResourceServer } from "@pontive/pontkit-server/resource-server";

export const rs = createResourceServer({
  issuer: process.env.PONTIVE_ISSUER!,   // https://<auth-domain>
  resource: "https://mcp.acme.com/mcp",  // the API identifier, exactly
  scopes: ["files:read", "files:write"], // or the scopes with their tools, from GET /v1/apis/{api_id}
  resourceName: "Acme Files",
});
```

Express with the MCP SDK:

```ts
import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { requireBearer, requireToolScopes, wellKnown } from "@pontive/pontkit-server/resource-server/express";
import { principalOf, withToolScopes } from "@pontive/pontkit-server/resource-server/mcp";
import { rs } from "./pontive";

const app = express();
app.use(express.json());
app.use(wellKnown(rs)); // /.well-known/oauth-protected-resource/mcp

app.post("/mcp", requireBearer(rs), requireToolScopes(rs), async (req, res) => {
  const server = withToolScopes(new McpServer({ name: "acme-files", version: "1.0.0" }), rs);
  server.registerTool("list_files", { description: "List your files" }, async (extra) => {
    const caller = principalOf(extra.authInfo)!;
    return { content: [{ type: "text", text: `files of ${caller.sub}` }] };
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
```

Next.js: `export const { GET, OPTIONS } = rs.metadataRoute;` in
`app/.well-known/oauth-protected-resource/mcp/route.ts`, and `rs.requireBearer()` in the `/mcp` route.
Hono, Workers, Bun, Deno: `rs.handleWellKnown(request)` and `rs.requireBearer(...)`.

Python (`pip install "pontive[mcp]"`, `pontive-python` skill):

```python
import os
from mcp.server.mcpserver import MCPServer   # mcp 1.x: from mcp.server.fastmcp import FastMCP
from pontive import ResourceServer
from pontive.mcp import TokenVerifier, auth_settings, current_principal

rs = ResourceServer(issuer=os.environ["PONTIVE_ISSUER"], resource="https://mcp.acme.com/mcp",
                    scopes=[{"key": "files:read", "tools": [{"name": "read_file"}]}])
server = MCPServer("acme-files", token_verifier=TokenVerifier(rs), auth=auth_settings(rs, scopes=["files:read"]))

@server.tool()
async def read_file(path: str) -> str:
    principal = current_principal()
    await rs.aauthorize_tool(principal, "read_file")  # per-tool scopes
    ...

app = server.streamable_http_app()  # uvicorn server:app
```

Go (`pontive-go` skill): the Go MCP SDK's `auth.RequireBearerToken` with a verifier over
`rs.VerifyToken`, mounted **inside** `rs.RequireBearer()` and `rs.RequireToolScopes()`:

```go
mux.Handle("/mcp", rs.RequireBearer()(rs.RequireToolScopes()(bearer(handler))))
http.ListenAndServe(":8080", rs.WellKnown(mux))
```

`RequireToolScopes` reads the principal `RequireBearer` sets; without it, every call is a `500`.

## What clients see

- No token, or a bad one: `401` with `WWW-Authenticate: Bearer resource_metadata="…"`; the client
  reads the metadata, finds Pontive and signs the user in.
- A valid token missing a scope, or a `tools/call` for a tool none of its scopes lists: `403`
  `insufficient_scope` naming the scopes, and the client steps up.
- A tool no scope lists is refused by default (`unlistedTools: "deny"`) until the next tool import.

## Rules

- Refuse tool calls at the HTTP layer (`requireToolScopes` or `rs.authorizeToolCalls`; Go
  `rs.RequireToolScopes()`; Python `rs.authorize_tool_calls`) **and** in the handlers
  (`withToolScopes`; Python `rs.aauthorize_tool`): a tool handler can only answer inside a `200`.
- **Scopes are consent, not permission.** Check `roles`/`permissions`, or the authorization client.
- Most MCP callers are delegated: `isDelegated` true means `sub` is the user and `actor.sub` the
  agent. Check with `createAuthorizationClient(...).check(principal, …)`, never by `sub` alone.
  Filtering retrieved documents: https://www.pontive.com/docs/sdk/permission-aware-rag.md
- `@pontive/pontkit-server/resource-server/mcp` is the only entry that needs
  `@modelcontextprotocol/sdk`.
- This skill protects *your* MCP server. Pontive's own MCP server, which configures an instance, is
  `https://mcp.pontive.com/mcp`.
