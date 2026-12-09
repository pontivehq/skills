---
name: pontive-protect-api
description: Protect an HTTP API so it accepts only Pontive access tokens issued for it - register the API, request tokens with `resource`, and verify them with Pontive's resource server in TypeScript (@pontive/server), Python (pontive) or Go (pontive-go), with any JWT library and the instance's JWKS, or by introspection. Use when the user wants to secure, authenticate or authorize requests to their own backend or REST API with Pontive. For an MCP server use pontive-protect-mcp-server.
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

## The caller

`Principal`: `sub` (`user_…`, `sa_…` or `agt_…`), `kind`, `clientId`, `orgId`, `roles`,
`permissions`, `scopes`, `isDelegated`, `actor` (`snake_case` in Python, `Sub`, `OrgID`, … in Go). Token claims: `org_id`, `roles`, `permissions`,
`scope`, `instance`, `client_id`, and `act` on delegated tokens.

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
