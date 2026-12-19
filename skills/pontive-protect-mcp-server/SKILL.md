---
name: pontive-protect-mcp-server
description: Protect a remote MCP server with Pontive as its OAuth authorization server - verify Pontive access tokens, answer the 401 and 403 challenges MCP clients follow, serve protected resource metadata (RFC 9728), enforce per-tool scopes, require a person's approval before an AI agent or MCP client calls a destructive tool (approval rules, approval_scopes, URL-mode elicitation), decide and charge each paid tool call in one request (the per-tool map, requireAndConsume or requireAndHold), and call the user's Google or Slack account from a tool (provider tokens), with @pontive/server in TypeScript, the pontive package in Python, pontive-go in Go, or at the gateway with Envoy, agentgateway or Pontive Tollgate. Use when the user builds an MCP server and wants Claude, ChatGPT, Cursor or other MCP clients to sign users in with Pontive, wants a human in the loop before a tool such as delete, pay or send runs, or wants callers to pay per tool call.
---

# Protect an MCP server with Pontive

Read first: https://www.pontive.com/docs/sdk/mcp-server.md (TypeScript). Python, with the MCP
Python SDK: https://www.pontive.com/docs/python/mcp-server.md. Go, with the official Go MCP SDK:
https://www.pontive.com/docs/go/mcp-server.md. Any other language, at a gateway:
https://www.pontive.com/docs/sdk/mcp-server-envoy.md and
https://www.pontive.com/docs/sdk/mcp-server-agentgateway.md; with no SDK in the server, Pontive
Tollgate at the gateway: https://www.pontive.com/docs/guides/authorize-calls-at-your-gateway.md. Token basics:
https://www.pontive.com/docs/guides/protect-an-api.md

## 1. Register the server as an API

Identifier = the server's URL, e.g. `https://mcp.acme.com/mcp`, with its scopes. Dashboard *APIs*, or
the Pontive MCP server's `create_api`. *APIs → Scopes → Import MCP tools* turns `tools/list` into one
`tool:<name>` scope per tool, or groups you name. MCP clients register themselves with Pontive by
CIMD or DCR; nothing to create for each client.

## 2. Guard it

```sh
npm install @pontive/server @modelcontextprotocol/sdk
```

```ts title="pontive.ts"
import { createResourceServer } from "@pontive/server/resource-server";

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
import { requireBearer, requireToolScopes, wellKnown } from "@pontive/server/resource-server/express";
import { principalOf, withToolScopes } from "@pontive/server/resource-server/mcp";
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
- A tool that needs a person's approval: a tool error naming the approval page (below).

## Require a person's approval for a tool

Pontive can make a person approve a tool call before it runs, when the caller is a **registered
agent** (`agt_…`, with credentials of its own) or a **connected app** (a client a user brings,
self-registered by CIMD or DCR: Claude, ChatGPT, Cursor, any OAuth client; `third_party_client` in
the API). Users and first-party apps never wait, so test
with such a caller's token: a user's own token is never gated. Read first:
https://www.pontive.com/docs/guides/agent-approvals.md (*Your MCP server: tool gates*). Each SDK's options in full:
https://www.npmjs.com/package/@pontive/server (*Agent approvals*),
https://github.com/pontivehq/pontive-python#agent-approvals,
https://github.com/pontivehq/pontive-go#approvals. Do not invent options beyond them.

### 1. An approval rule on the tool's scope

A rule gates a **scope**, and through it every tool the scope lists: give a destructive tool its
own scope (`files:delete` listing `delete_file`) rather than gating one that also lists read tools.

Every rule has **one target**, `callers`: `third_party_clients` (every connected app, as one
group: a rule never names one, since a self-registered client's identity is self-asserted),
`all_agents` (every registered agent), or `agents` with `agent_ids` (1 to 20 named agents). An agent
target's `acting` is `for_user`, `as_self` or both. To gate a tool for every AI caller, write two
rules: one for connected apps, one for every agent.

- Dashboard: *APIs → Scopes → Import MCP tools* offers **Require approval for destructive tools**:
  two rules on each scope covering a tool marked destructive, approved by the user acted for, one for
  connected apps and one for every agent acting for a user. Otherwise *Agents → Approval rules*, which
  has *For connected apps* and *For agents* (every agent or named agents). A scope's page only links
  to the rules gating it.
- Pontive MCP server: `create_approval_rule`. Management API: `POST /v1/approval-rules` with
  `sys:approval:manage` (`new Pontive().approvals.createRule(body)` in `@pontive/server`,
  `approvals.create_rule` in Python, `Approvals.CreateRule` in Go, in `@pontive/server` 1.33.0+
  and the releases after `pontive` 0.10.1 and `pontive-go` v0.10.1; with an earlier client, call the
  route):

```json
{
  "action": { "type": "scope", "api_id": "api_…", "scope": "files:delete" },
  "callers": "third_party_clients",
  "approver": { "type": "user" },
  "description": "Deleting a file needs your OK"
}
```

- `approver`: `{ "type": "user" }` is the user the caller acts for; `{ "type": "permission",
  "permission": "files_admin", "on": "organization", "exclude_user": true }` is anyone holding that
  permission in the caller's organization, never the user acted for. An agent acting as itself has
  no user: a rule whose `acting` holds `as_self` needs a permission approver. `acting` defaults to
  every way the approver can serve (the user approver: `["for_user"]`).
- `pending_seconds` (default 600, 60 to 259,200) is how long a request waits; `max_window_seconds`
  (default 0, one call only; at most 86,400) lets the approver allow repeat calls for a while.
- Organizations add their own rules (`create_organization_approval_rule`). A rule for one agent in
  one organization is an organization rule naming it (an agent it defines or has installed); for an
  agent installed at the root, an instance rule naming it. There are no installation rules. Rules only
  add requirements, never remove one: an agent named in a rule also meets the rule for every agent.
- Per action and level owner: one `third_party_clients` rule, one `all_agents` rule, and an agent
  named in at most one `agents` rule. A second is `409 approval_rule_conflict`, so update the first;
  an agent that does not exist or is not where the rule is is `400 approval_rule_agent_invalid`.
- The *Known AI client* and *Uses MCP servers* labels on connected apps are display only: no rule,
  check or token reads them.

Pontive then lists the gated scope in the caller's token as `approval_scopes`
(`principal.approvalScopes`). A new rule reaches a caller from its next token: within 15 minutes
for an agent, the token's lifetime for a connected app.

### 2. Give the resource server a credential

For a gated call the SDK asks Pontive (one check by token, on `{ type: "sys_api", id: apiId }`),
which needs a credential holding `sys:authz:check`: the instance's secret key, from a server-side
environment variable only. **Without it a gated call is refused `approval_unavailable`, never
run.** Calls to tools no rule gates make no network call.

```ts
export const rs = createResourceServer({
  issuer: process.env.PONTIVE_ISSUER!,
  resource: "https://mcp.acme.com/mcp",
  scopes: [
    { key: "files:read", tools: [{ name: "list_files" }] },
    { key: "files:delete", tools: [{ name: "delete_file", destructive: true }] },
  ],
  approvals: {
    credential: process.env.PONTIVE_SECRET_KEY!, // pontive_sk_…, names its region
    apiId: "api_…",                              // the API in Pontive; default metadata.fetch.apiId
    summary: {                                   // what the approver reads; default "Call {tool title}"
      delete_file: ({ arguments: a }) => `Delete ${String(a.path)}`,
    },
  },
});
```

The scopes must list their tools (as above, the API's scopes from `GET /v1/apis/{api_id}`, or
`metadata.fetch`), and the server must hold calls with `requireToolScopes` and `withToolScopes`
(*Guard it*, above). The call's arguments are digested (SHA-256 of their canonical JSON),
so a one-call approval covers exactly the call the approver saw.

### 3. What the MCP client sees

| Case | Answer |
| --- | --- |
| Approved, or no rule matched | The tool runs |
| Approval required | A tool error (`isError: true`) naming the approval URL; the same call goes through once approved |
| Approval required, the gate in the handler, the client declared URL-mode elicitation | `elicitation/create` with `mode: "url"` and the approval page, then one retry; the tool runs if approved |
| Denied, or expired | A tool error saying so; calling again asks again |
| No credential | A tool error, `approval_unavailable` |

`requireToolScopes(rs)` gates at the HTTP layer by default and answers with the tool error. To
send the approval page by **URL-mode elicitation**, leave the gate to the handler:
`requireToolScopes(rs, { approvals: "handler" })`, only with `withToolScopes` mounted (otherwise no
rule is enforced). The client's capabilities arrive in `initialize`, so elicitation needs a server
that keeps its session (`sessionIdGenerator: () => crypto.randomUUID()`, one `McpServer` per
session); a stateless server, a new `McpServer` per request as in *Guard it*, answers with the
tool error. Clients that never declared URL-mode elicitation always get the tool error.

Python: `secret_key=` (default `PONTIVE_SECRET_KEY`), `api_id=` and `tool_summaries=` on
`ResourceServer`, and `require_tool` in each handler, which asks for the approval and, when the
client declared URL-mode elicitation, sends it the page. Gate a tool in **one place only** in
Python: an action check spends a one-call approval, so with gated tools do not also run
`rs.authorize_tool_calls` on the body.

```python
from mcp.server.mcpserver import Context   # mcp 1.x: from mcp.server.fastmcp import Context
from pontive.mcp import require_tool

rs = ResourceServer(issuer=os.environ["PONTIVE_ISSUER"], resource="https://mcp.acme.com/mcp",
                    scopes=[{"key": "files:delete", "tools": [{"name": "delete_file"}]}],
                    secret_key=os.environ["PONTIVE_SECRET_KEY"], api_id="api_…",
                    tool_summaries={"delete_file": lambda args: f"Delete {args['path']}"})

@server.tool()
async def delete_file(path: str, ctx: Context) -> str:
    principal = await require_tool(rs, ctx, "delete_file", {"path": path})  # scopes, then approval
    ...
```

Go: `Approvals` on the config; `rs.RequireToolScopes()` gates and answers a tool error naming the
URL (no elicitation in Go):

```go
rs, err := resourceserver.New(resourceserver.Config{
	Issuers: []string{os.Getenv("PONTIVE_ISSUER")}, Resource: "https://mcp.acme.com/mcp", Scopes: scopes,
	Approvals: &resourceserver.Approvals{
		Credential: pontive.SecretKey(os.Getenv("PONTIVE_SECRET_KEY")),
		APIID:      "api_…",
		ToolSummaries: map[string]resourceserver.ToolSummary{
			"delete_file": func(ctx context.Context, c resourceserver.ToolCall) string { return "Delete a file" },
		},
	},
})
```

### 4. The approver

The approval URL is Pontive's hosted page, `https://<auth-domain>/approve?approval_request=apr_…`.
The approver signs in there (again, if their sign-in is older than 15 minutes) and approves once or
for a window, or denies. A signed-out approver signs in through the instance's **default app**:
the first first-party app created takes the mark, and *Make default* in an app's menu on the
dashboard's Apps page, or `set_default_app` (`PATCH /v1/apps/settings` with `default_app_id`), moves it.
With no default app, a signed-out approver is told the instance has none. Pontive also emails the
approvers, sends `approval_request.*` webhooks, and `list_approval_requests` shows every request
and its outcome.

## Paid tools: the per-tool map

A paid tool asks two questions before it runs: may this caller do it, and is it paid for. Map each
paid tool, beside its scopes, to **one decision**: the permission on an object, and what the call
costs. A tool with a known price is consumed before it runs (`requireAndConsume`); one priced after it
runs, such as a tool that calls a model, holds its worst case and settles what it used
(`requireAndHold`). Read https://www.pontive.com/docs/guides/decide-a-paid-tool-call#routes-and-mcp-tools,
then https://www.pontive.com/docs/reference/holds.md.

The key is an instance secret key with the **`decision`** role (`sys:authz:check`,
`sys:billing:check`, `sys:meter:ingest`, `sys:api:read`, `instance:read`; dashboard role
**Decision**), in `PONTIVE_SECRET_KEY` on the server only.

TypeScript (`@pontive/server` 1.33.14+), on `withToolScopes`, which must wrap the server before any
tool is registered:

```ts
import { Pontive } from "@pontive/server";
import { z } from "zod";

const pontive = new Pontive(); // PONTIVE_SECRET_KEY: a key with the decision role
const server = withToolScopes(new McpServer({ name: "acme", version: "1.0.0" }), rs, {
  transactions: pontive.transactions,
  tools: {
    pay_invoice: {
      permission: "invoice_pay",
      resource: (args) => ({ type: "invoice", id: String(args.id) }),
      feature: "ai_credits", quantity: 12,
    },
    summarize: {
      permission: "document_summarize",
      resource: (args) => ({ type: "document", id: String(args.id) }),
      lines: [{ feature: "llm_output_tokens", quantity: 4096 }],      // the worst case, held
      usage: (result) => [{ feature: "llm_output_tokens", quantity: outputTokens(result) }], // yours: what it used
    },
  },
});
server.registerTool("pay_invoice", {
  description: "Pay an invoice",
  inputSchema: { id: z.string(), idempotency_key: z.string().optional().describe("Repeat it to retry this call without paying twice") },
}, payInvoice);
```

Python (`pontive` 0.21.11+), a decorator under `@server.tool()`; it takes an `AsyncPontive`'s
transactions, and each paid tool takes the MCP `Context` and an `idempotency_key`:

```python
from pontive import ResourceRef
from pontive.management import AsyncPontive
from pontive.mcp import ToolDecision, ToolDecisions, report_usage

client = AsyncPontive()   # PONTIVE_SECRET_KEY: a key with the decision role
paid = ToolDecisions(client.transactions, {
    "pay_invoice": ToolDecision(permission="invoice_pay",
                                resource=lambda args: ResourceRef("invoice", args["invoice_id"]),
                                feature="ai_credits", quantity=12),
    "summarize": ToolDecision(permission="document_summarize",
                              resource=lambda args: ResourceRef("document", args["doc_id"]),
                              lines=[{"feature": "llm_output_tokens", "quantity": 4096, "estimated": True}]),
})

@server.tool()
@paid
async def summarize(doc_id: str, ctx: Context, idempotency_key: str | None = None) -> str:
    answer = await model(doc_id)
    report_usage([{"feature": "llm_output_tokens", "quantity": answer.output_tokens}])   # settles the hold
    return answer.text
```

Go (`pontive-go` v0.23.13+), receiving middleware mounted **after** `mcpsdk.ToolScopes`, with
`d, err := transactions.New(transactions.Config{})`:

```go
server.AddReceivingMiddleware(mcpsdk.ToolScopes(rs), mcpsdk.ToolDecisions(d, map[string]mcpsdk.ToolDecision{
	"summarize": {Hold: func(call *mcp.CallToolRequest) (transactions.HoldRequest, error) {
		return transactions.HoldRequest{
			Permission: "document_summarize", Resource: transactions.Resource{Type: "document", ID: docID(call)},
			Lines: []transactions.Line{{Feature: "llm_output_tokens", Quantity: "4096"}},
		}, nil
	}},
}))
```

`Consume` builds a `transactions.ConsumeRequest` for a known price. Leave its `Call` and
`TransactionID` empty: the middleware fills them from the tool call. The tool reads the decision with
`transactions.DecisionFrom(ctx)`, or the hold with `transactions.HoldFrom(ctx)`, and settles it with
`Settle`. Both middlewares read the principal `mcpsdk.Bearer(rs)` puts in the SDK's `TokenInfo`
(`mcpsdk.PrincipalFrom`): https://www.pontive.com/docs/go/mcp-server.md.

- **Give every paid tool an `idempotency_key` argument,** an optional string, so a client that lost
  an answer can repeat the call without paying twice: `idempotency_key: z.string().optional()` in
  TypeScript, `idempotency_key: str | None = None` in Python, an `IdempotencyKey string` field tagged
  `json:"idempotency_key,omitempty"` on the Go tool's input. The SDKs read it as the transaction id by
  default.
- **Transaction ids,** in this order: the map's (`transactionId` in TypeScript, `transaction_id` in
  Python, the request's `TransactionID` in Go); else the call's `idempotency_key` argument, when it is
  a string that is not empty; else the MCP session id and the JSON-RPC id, stable across the
  transport's retries. A **stateless** server (`sessionIdGenerator: undefined`, as in *Guard it*, and
  every MCP 2026-07-28 server) or stdio has no session: there a call with neither is not run, and the
  tool error asks for an `idempotency_key` (`transaction_id_required`).
- **A replay is the same call.** The decision sends the tool's name and its arguments as sent, the
  `idempotency_key` among them, as `call_digest`. A key repeated with other arguments is
  `idempotency_key_reused`; one replayed more than 3 times, or 24 hours after the first call, is
  `idempotency_key_exhausted`. Both are tool errors saying the call was not run and needs a new key.
- **A refusal is a tool error** naming the reason, never the explanation:
  `The tool "pay_invoice" was not run: limit reached for this agent (496 of 500 ai_credits).` An
  approval the decision needs is asked by URL-mode elicitation where the client declared it.
- **A hold left open** is released when the tool raises or returns an error result. When it succeeds
  without reporting usage, every SDK settles the held lines, the worst case, as it returns
  (Python from `pontive` 0.21.1); report the actual usage, `report_usage` in Python, to be charged
  only that.
- **The decision always asks Pontive:** a permission in the token is no local pass, so a revoked
  delegation stops an agent's next paid call. Tools not in the map make no decision.
- **Tools that call OpenAI or Anthropic** can meter each model call with the metered client instead:
  https://www.pontive.com/docs/guides/meter-llm-calls.md.

## A tool that uses the user's Google or Slack account

A tool that calls a provider the user connected to the customer's app (connected accounts) asks
Pontive for the user's provider token with the **API's backend service account** (`sa_…`, owned by
the instance), exchanging the caller's own token: path B of
https://www.pontive.com/docs/guides/agent-connected-accounts.md. The admin first lists that service
account among the connection's clients (`PUT /v1/apps/{app_id}/connections/{connection}/clients`).
The MCP client never gets the provider token: a connected app never does.

```ts
const tokens = providerTokens({ issuer, clientId: "sa_…", clientSecret }); // from "@pontive/server"
server.registerTool("unread_messages", { description: "Your unread Slack messages" }, async (extra) => {
  const slack = await tokens.get({
    subjectToken: principalOf(extra.authInfo)!.token, // the user's token this server received
    appId: "app_…",
    connection: "slack",
    scopes: ["channels:history"],
  });
  // Call Slack with slack.accessToken; never put the token in the result.
  return { content: [{ type: "text", text: await unreadMessages(slack.accessToken) }] };
});
```

When the user must connect the account, connect it again, grant a scope or have the release
approved, `get` throws `InteractionRequiredError`: `withToolScopes` sends its `/connect` or
`/approve` link by URL-mode elicitation and runs the tool once more, or answers a tool error naming
the link. Python: `ProviderTokens(...).aget(subject_token=principal.token, ...)` under
`@elicit_interaction`; Go: `providertoken.New(...)`, `Get` with `mcpsdk.PrincipalFrom(req).Token`,
the error returned to `mcpsdk.ToolScopes`.

## At the gateway instead: Pontive Tollgate

When the MCP server sits behind Envoy, Istio or agentgateway and should carry no SDK, such as a server
in another language, one you cannot change, or several servers under one policy, run **Pontive
Tollgate** beside the gateway instead. It is Pontive's `ext_authz` gRPC server: it verifies each token,
holds every tool call to the scopes that list the tool and to the approval gate, and decides and charges
the tools you map in `tollgate.yaml`, in CEL, with the SDKs' words and the same `200` tool errors. Read
https://www.pontive.com/docs/guides/authorize-calls-at-your-gateway.md.

- **The image,** pinned by digest: 0.1.5 is
  `ghcr.io/pontivehq/tollgate@sha256:003c27e2b3d4a2dbb01286efcd7811832888635dc6db56118548f5ea8b67659f`. It takes the same `decision` key, in `PONTIVE_SECRET_KEY`.
- **The gateway** sends the MCP body, up to 1 MiB, over gRPC, fails closed and waits 3 s. On
  agentgateway, set Tollgate's `-decision-timeout` to the policy's `requestTimeout`, and leave the
  `extAuthz` cache unset: a cached allow is a paid call Pontive never decided.
- **Keep the SDK** for a tool priced after it runs (`requireAndHold`: Tollgate sees only the request
  and refuses `lines`), for approvals asked by elicitation (Tollgate answers with a tool error naming
  the approval page), to hide tools from `tools/list`, and behind a gateway without Envoy's
  `ext_authz`, such as Kong, Tyk, Traefik or NGINX.

## Rules

- Refuse tool calls at the HTTP layer (`requireToolScopes` or `rs.authorizeToolCalls`; Go
  `rs.RequireToolScopes()`; Python `rs.authorize_tool_calls`) **and** in the handlers
  (`withToolScopes`; Python `rs.aauthorize_tool`): a tool handler can only answer inside a `200`.
  In TypeScript a call the HTTP layer let through is not asked about again in the handler; in
  Python, with approval-gated tools, gate in the handlers only (`require_tool`).
- **Scopes are consent, not permission.** Check `roles`/`permissions`, or the authorization client.
- Most MCP callers are delegated: `isDelegated` true means `sub` is the user and `actor.sub` the
  agent. Check with `createAuthorizationClient(...).check(principal, …)`, never by `sub` alone.
  Filtering retrieved documents: https://www.pontive.com/docs/sdk/permission-aware-rag.md
- **Only a person approves.** No API approves or denies a request; a person decides on the hosted
  page or in the app's inbox element. Never route around a gate (an unlisted tool, a second
  ungated scope listing the same tool, a check skipped on error): the gate fails closed by design.
- `@pontive/server/resource-server/mcp` is the only entry that needs
  `@modelcontextprotocol/sdk`.
- This skill protects *your* MCP server. Pontive's own MCP server, which configures an instance, is
  `https://mcp.pontive.com/mcp`.
