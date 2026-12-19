---
name: pontive-protect-api
description: Protect an HTTP API so it accepts only Pontive access tokens issued for it - register the API, request tokens with `resource`, and verify them with Pontive's resource server in TypeScript (@pontive/server), Python (pontive) or Go (pontive-go), with any JWT library and the instance's JWKS, or by introspection; and decide and charge a paid route in one request (requireAndConsume, requireAndHold), or do it all at the gateway with Pontive Tollgate. Use when the user wants to secure, authenticate or authorize requests to their own backend or REST API with Pontive, or to make a route's caller pay for it. For an MCP server use pontive-protect-mcp-server.
---

# Protect an API with Pontive

Read first: https://www.pontive.com/docs/guides/protect-an-api.md (TypeScript, Python, Go, any other
language, introspection, the claims). Python in depth: https://www.pontive.com/docs/python/protect-an-api.md
(FastAPI, Flask, Django; `pontive-python` skill). Go in depth:
https://www.pontive.com/docs/go/protect-an-api.md (net/http, chi, echo, gin; `pontive-go` skill). API reference: https://www.pontive.com/docs/api-reference/management/registered-apis.md

## 1. Register the API on the instance

An **identifier** (usually its URL, e.g. `https://api.acme.com`) and its **scopes** (`files:read`,
`files:write`). Dashboard *APIs*, the management API, or the Pontive MCP server's `create_api` tool
(`https://mcp.pontive.com/mcp`). Apps of the instance may request its scopes by default; service
accounts and agents need a **client grant** (`set_api_clients`, which replaces every grant of the API: read them with
`list_api_clients` first and send the full list).

## 2. Get a token for it

A token is issued for an API only when the request names it with `resource` (RFC 8707). Without
it, `aud` is the client itself and the API must refuse it.

```sh
curl -s -u "sa_...:$PONTIVE_CLIENT_SECRET" \
  -d grant_type=client_credentials -d resource=https://api.acme.com -d scope="files:read" \
  "https://<auth-domain>/oauth2/token"
```

## 3. Verify every request

| Check | Value |
| --- | --- |
| Signature | RS256, a key from `jwks_uri` in `https://<auth-domain>/.well-known/openid-configuration` |
| `typ` header | `at+jwt` (rejects ID tokens) |
| `iss` | `https://<auth-domain>`, and each custom auth domain |
| `aud` | contains the API's identifier |
| `exp` | in the future, a minute of skew |
| `scope` | holds the scope the route needs |

TypeScript:

```ts
import { createResourceServer } from "@pontive/server/resource-server";

export const rs = createResourceServer({
  issuer: process.env.PONTIVE_ISSUER!,   // https://<auth-domain>, or a list
  resource: "https://api.acme.com",      // exactly as registered
  scopes: ["files:read", "files:write"],
});

// Web-standard handlers (Next.js route handlers, Hono, Workers, Bun, Deno)
const guard = rs.requireBearer({ scopes: ["files:read"] });
export async function GET(request: Request) {
  const caller = await guard(request);
  if (caller instanceof Response) return caller; // 401 or 403 with WWW-Authenticate
  return Response.json({ sub: caller.sub, org: caller.orgId ?? null });
}
```

Express: `requireBearer(rs, { scopes: ["files:read"] })` from
`@pontive/server/resource-server/express`, then `req.principal`.

Python, with `pip install "pontive[fastapi]"` (or `[flask]`, `[django]`):

```python
import os
from fastapi import Depends, FastAPI
from pontive import Principal, ResourceServer
from pontive.fastapi import add_resource_server, require_bearer

rs = ResourceServer(issuer=os.environ["PONTIVE_ISSUER"], resource="https://api.acme.com",
                    scopes=["files:read", "files:write"])
app = FastAPI()
add_resource_server(app, rs)

@app.get("/files")
async def files(principal: Principal = Depends(require_bearer(rs, scopes=["files:read"]))):
    return {"sub": principal.sub, "org": principal.org_id}
```

Go, with `go get github.com/pontivehq/pontive-go/resourceserver`:

```go
rs, err := resourceserver.New(resourceserver.Config{
	Issuers:  []string{os.Getenv("PONTIVE_ISSUER")},
	Resource: "https://api.acme.com",
	Scopes:   resourceserver.ScopeKeys("files:read", "files:write"),
})
mux.Handle("GET /files", rs.RequireBearer(resourceserver.BearerOptions{Scopes: []string{"files:read"}})(files))
http.ListenAndServe(":8080", rs.WellKnown(mux)) // resourceserver.PrincipalFrom(r.Context()) in files
```

Both also take roles and permissions per route (`403 insufficient_permission` on a miss). Any other
language: a JWT library against the instance's JWKS, making every check in the table; never skip the
`typ`, `aud` or scope check.

## 4. Paid routes: one decision

A route that costs the caller something asks two questions: may this caller do it, and is it paid
for. **`requireAndConsume`** asks both in one request, `POST /v1/transactions/authorize` on the authz host, by the
token the route was called with (an agent's delegation and any approval rule included), and charges
the call when it is allowed. A call priced only after it runs, such as an LLM call, uses
**`requireAndHold`**: its worst case is held first, then settled with what it used. Read
https://www.pontive.com/docs/guides/decide-a-paid-tool-call.md, and for holds
https://www.pontive.com/docs/reference/holds.md.

The key is an instance secret key with the **`decision`** role (`sys:authz:check`,
`sys:billing:check`, `sys:meter:ingest`, `sys:api:read`, `instance:read`; dashboard role
**Decision**), in `PONTIVE_SECRET_KEY` on the server only.

Express (`@pontive/server` 1.33.14+), which verifies the token as `requireBearer` does:

```ts
import { Pontive } from "@pontive/server";
import { requireAndConsume } from "@pontive/server/resource-server/express";

const pontive = new Pontive(); // PONTIVE_SECRET_KEY: a key with the decision role

app.post("/invoices/:id/pay", express.json(), requireAndConsume(rs, {
  transactions: pontive.transactions,
  permission: "invoice_pay",
  resource: (req) => ({ type: "invoice", id: req.params.id }),
  feature: "ai_credits", quantity: 12,
  transactionId: (req) => req.get("Idempotency-Key"),
  summary: (req) => `Pay invoice ${req.params.id}`, details: (req) => req.body,
}), handler); // res.locals.decision
```

It names the route's call for you, the method and the route path it matched as a template,
`POST /invoices/{id}/pay`, with its path parameters and query. To bind the body too, pass
`call: (req) => { const c = requestCall(req); return { name: c.name, arguments: { ...(c.arguments as object), body: req.body } }; }`.
It answers each refusal itself: `403 insufficient_permission`, the `403` approval answer,
`402 { error: { code: <reason>, limit } }`, `429 consume_busy`, `503`,
`400 transaction_id_required` and `422 idempotency_key_reused` or `idempotency_key_exhausted`.
`requireAndHold(rs, { …, lines })` settles what the handler puts in
`res.locals.usage`, or the held lines on success, and releases on failure. In a Web-standard handler,
call `pontive.transactions.requireAndConsume(principal, {...})` or `.requireAndHold(...)`, naming the
`call` (`{ name: "POST /invoices/{id}/pay", arguments: { id } }`; required), and answer a throw with
`decisionErrorResponse(err)`.

Python (`pontive` 0.21.11+): `client.transactions.require_and_consume(principal, permission=...,
resource=ResourceRef(...), feature=..., quantity=..., transaction_id=...,
call=DecisionCall("POST /invoices/{id}/pay", {"id": invoice_id}))` and `require_and_hold(...,
lines=[...], call=...)`, `DecisionCall` from `pontive.management`, or the FastAPI dependencies
`require_and_consume(rs, client.transactions, ...)` and `require_and_hold(...)` from `pontive.fastapi`,
which take an `AsyncPontive`'s transactions, read the `Idempotency-Key` header as the transaction id and
name the route's call, `route_call(request)`; `call_arguments=` puts your own arguments, such as the
body, in place of the path parameters and query. A held FastAPI route sets `request.state.usage`; from
`pontive` 0.21.1 one that sets none is settled at the held lines on success and released when it raises
or answers 400 or more, as in Express, with `add_resource_server` recording the status.
Go (`pontive-go` v0.23.13+, package `transactions`):
`d.RequireAndConsume(ctx, p, transactions.ConsumeRequest{...})` and `d.RequireAndHold`, each with its
`Call: transactions.Call{Name, Arguments}` (`transactions.RouteCall(r)` gives a `ServeMux` route's), or
`d.ConsumeMiddleware(build)` and `d.HoldMiddleware(build)` behind `rs.RequireBearer()`, which name
the call from the pattern the request matched, with `transactions.WriteError(w, err)` for a refusal.

- **`transactionId` is required and yours:** one per call, the same on every retry, such as the
  caller's `Idempotency-Key`. A retry replays the charge, never doubles it, and decides authorization
  again.
- **A replay is the same call, soon, and rarely.** Every decision sends its call's digest as
  `call_digest`. A replay of the transaction id for another call, such as the same key on another
  invoice, is `422 idempotency_key_reused`; one more than 3 times, or 24 hours after the first, is
  `422 idempotency_key_exhausted`. Nothing is charged and the route must not run: the caller sends
  the call again with a new key.
- **A refusal names its half:** `refused_by` `authorization` (`not_permitted`, with `refused_side` for
  an agent acting for a user; `delegation_inactive`; `outside_organization`), `approval`, or
  `entitlement` (a consume's reasons, `actor_limit_reached` included). Answer the coarse reason, never
  an explanation.
- **Calls to OpenAI or Anthropic** need no hand-written hold: the metered client holds and settles each
  one at the HTTP transport. https://www.pontive.com/docs/guides/meter-llm-calls.md,
  https://www.pontive.com/docs/python/meter-llm-calls.md,
  https://www.pontive.com/docs/go/meter-llm-calls.md.
- **Any other language:** `POST https://authz.{region}.pontive.com/v1/transactions/authorize` with the decision key
  as bearer and `{ token, audience, permission, resource: { type, id }, feature, quantity,
  transaction_id, call_digest }`, `token` being the access token the route was called with and
  `audience` the API's identifier, or `mode: "hold"` with `lines`. `call_digest` is `sha256:` and the
  hex SHA-256 of the RFC 8785 JSON of `{ "call": "POST /invoices/{id}/pay", "arguments": { "path":
  {...}, "query": {...} } }`. A refusal is a `200` with `allowed: false`; a body naming `actor` is
  `400 attribution_from_token`; a token whose `aud` lacks `audience` is `400 invalid_token`.
- A free route needs only the permission check above.

## At the gateway instead: Pontive Tollgate

When the API sits behind Envoy, Istio or agentgateway and should carry no SDK, such as a service in
another language, one you cannot change, or several services under one policy, run **Pontive
Tollgate** beside the gateway instead. It is Pontive's `ext_authz` gRPC server: it verifies each token
for the API, matches the route by method and path template, and asks Pontive about the routes you map
in `tollgate.yaml`, in CEL: a `permission` is checked on every call, and a `feature` is decided and
charged in one decision, as `requireAndConsume`, with the `Idempotency-Key` header as the transaction
id. Refusals are the SDKs' answers; an allow tells the upstream who called in `x-pontive-*` headers,
the client's own stripped. Read https://www.pontive.com/docs/guides/authorize-calls-at-your-gateway.md.

- **The image,** pinned by digest: 0.1.3 is
  `ghcr.io/pontivehq/tollgate@sha256:1732451f133b85a06420c43a363aac273460f3a025d756194783e966d05016cb`. It takes the same `decision` key, in `PONTIVE_SECRET_KEY`.
- **The gateway** sends Tollgate every request over gRPC, fails closed and waits 3 s; turn on its path
  normalization, so the upstream sees the route Tollgate matched.
- **Keep the SDK** for a route priced after it runs (`requireAndHold`: Tollgate sees only the request
  and refuses `lines`), and behind a gateway without Envoy's `ext_authz`, such as Kong, Tyk, Traefik
  or NGINX.

## The caller

`Principal`: `sub` (`user_…`, `sa_…` or `agt_…`), `kind`, `clientId`, `orgId`, `roles`,
`permissions`, `scopes`, `isDelegated`, `actor`, `audience` (`snake_case` in Python, `Sub`, `OrgID`, … in Go). Token claims: `org_id`, `roles`, `permissions`,
`scope`, `instance`, `client_id`, and `act` on delegated tokens. `audience` is the API the token was
verified for; every check by token and every decision sends it, so Pontive refuses a token minted
for another API of the instance as `invalid_token`.

## Rules

- Answer a missing or bad token `401` with `WWW-Authenticate: Bearer error="invalid_token"`, a
  missing scope `403` with `error="insufficient_scope"`. The resource server does this for you.
- **Scopes are consent, not permission.** Check `permissions` (or ask Pontive) before a write.
- **A delegated token is not the user.** When `isDelegated` is true, `sub` is the user and
  `actor.sub` the agent; never act on `sub` alone. Check with `createAuthorizationClient` from
  `@pontive/server/authorization` (`AuthorizationClient` in Python, `authz` in Go), which
  evaluates the pair (`pontive-agents-and-delegation`).
- Object-level questions (this document, another organization, a change seconds ago) go to the
  authorization API, not the token: `pontive-organizations-and-roles`.
- A permission an agent or third-party client may use only with a person's approval is in the
  token's `approval_permissions`, not `permissions`: the SDKs' permission checks answer `403`
  `approval_required` with an `approval_url` until someone approves, given a secret key to ask
  Pontive with: https://www.pontive.com/docs/guides/agent-approvals.md (*Your API: permission gates*), and `pontive-agents-and-delegation`.
- Read `jwks_uri` from discovery rather than hard-coding `/oauth2/jwks.json`.
- Calling an API from a React SPA with a token for it is not documented yet; do not invent it.
