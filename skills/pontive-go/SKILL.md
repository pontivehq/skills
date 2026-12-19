---
name: pontive-go
description: Add Pontive to a Go server with github.com/pontivehq/pontive-go - verify Pontive access tokens on a net/http, chi, echo or gin API or an MCP server (resourceserver), sign users in with a server-side session (serverauth), check permissions or filter RAG results (authz), and call the management API (management). Use when the user wants authentication, sign-in, a protected API, an MCP server, or to manage users, organizations and roles from code with Pontive in Go.
---

# Pontive in Go

Module: `github.com/pontivehq/pontive-go`, Go 1.24+, **pre-1.0** (`v0.x`: pin the version). One
dependency, go-jose. It is the TypeScript SDK `@pontive/server` in Go: the same options in Go case, the same `PONTIVE_*`
variables, the same error codes and the same session cookie.

```sh
go get github.com/pontivehq/pontive-go/resourceserver   # an API or MCP server
go get github.com/pontivehq/pontive-go/serverauth       # sign-in and sessions
```

Get the package you import, not the module root: that also records go-jose in `go.sum`. After a bare
`go get github.com/pontivehq/pontive-go`, the build fails with a missing `go.sum` entry until `go mod tidy`.

| Package | For |
| --- | --- |
| `resourceserver` | APIs and MCP servers that accept Pontive access tokens |
| `serverauth` | Web apps: sign-in routes, an encrypted session cookie, safe refresh |
| `authz` | Permission checks and listings, `FilterAccessible` for RAG |
| `management` | The management API client: one method per operation, `All…` iterators over lists |
| `platform` | The platform API client (`api.pontive.com`): a workspace key or personal access token |
| `pontive` (root) | `SecretKey`, `TokenFunc`, `ClientCredentials`, the `Env*` names |

Read before writing code (each is Markdown at that URL):

- Overview, errors, Go-specific differences, starting without an account: https://www.pontive.com/docs/go.md
- Protect an API (net/http, chi, echo, gin): https://www.pontive.com/docs/go/protect-an-api.md
- Sign-in and sessions: https://www.pontive.com/docs/go/sign-in.md
- MCP servers: https://www.pontive.com/docs/go/mcp-server.md
- Permission checks and RAG: https://www.pontive.com/docs/go/permission-aware-rag.md

Shape: a `Config` struct per constructor (zero fields take the defaults), a trailing optional options
struct per call, a `context.Context` on every call that does I/O, middleware as
`func(http.Handler) http.Handler`, no package state (create each object once and share it).

## An API that accepts Pontive tokens

```go
rs, err := resourceserver.New(resourceserver.Config{
	Issuers:  []string{os.Getenv("PONTIVE_ISSUER")}, // https://<auth-domain>
	Resource: "https://api.acme.com",                // exactly as registered
	Scopes:   resourceserver.ScopeKeys("files:read", "files:write"),
})
if err != nil {
	log.Fatal(err)
}
read := rs.RequireBearer(resourceserver.BearerOptions{Scopes: []string{"files:read"}})
mux := http.NewServeMux()
mux.Handle("GET /files", read(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
	p := resourceserver.PrincipalFrom(r.Context())
	_ = json.NewEncoder(w).Encode(map[string]any{"caller": p.Sub, "organization": p.OrgID})
})))
log.Fatal(http.ListenAndServe(":8080", rs.WellKnown(mux))) // WellKnown: the protected resource metadata
```

- chi: `r.Use(rs.RequireBearer())`, `r.With(...)`. echo: `echo.WrapMiddleware(rs.RequireBearer(...))`.
  gin: an eight-line adapter, in the protect-an-api page; do not invent a gin package.
- `BearerOptions{Scopes, Roles, Permissions}`: every one must be held. A missing role or permission
  is `403 insufficient_permission`.
- `rs.Verify(r, opts)` / `rs.VerifyToken(ctx, token, opts)` return `*Principal` or an error:
  `*resourceserver.BearerError` (`WriteResponse(w)`), matched with `errors.Is` against
  `ErrMissingToken`, `ErrInvalidToken`, `ErrInsufficientScope`, `ErrInsufficientPermission` and causes
  such as `ErrExpired`, `ErrAudience`; `ErrKeysUnavailable` is a `503`, not a bad token.

## Sign-in for a web app

```go
auth, err := serverauth.New(serverauth.Config{}) // PONTIVE_*; BaseURL behind a proxy
if err != nil {
	log.Fatal(err)
}
mux.Handle("GET /dashboard", auth.RequireSession(dashboard)) // serverauth.SessionFrom(r.Context())
log.Fatal(http.ListenAndServe(":3000", auth.Middleware(mux)))  // serves /api/auth/*, refreshes first
```

- The SDK reads the **process environment only**: `PONTIVE_ISSUER`, `PONTIVE_CLIENT_ID`,
  `PONTIVE_CLIENT_SECRET`, `PONTIVE_SESSION_SECRET` (32+ random characters you generate). Load
  `.env.local` first (`set -a; . ./.env.local; set +a`).
- Routes: `/api/auth/login` (`returnTo`, `organization_id`, `login_hint`), `/api/auth/callback`,
  `/api/auth/logout`, `/api/auth/switch-organization`. Links: `auth.LoginPath(returnTo)`,
  `auth.LogoutPath()`, `auth.SwitchOrganizationPath(orgID, returnTo)`.
- Register `https://<origin>/api/auth/callback` (and `http://localhost/api/auth/callback`, any port
  on a sandbox instance) as a redirect URI and `https://<origin>/` as a post-logout redirect URI
  (`AfterSignOutPath`, `/` by default). A failed sign-in lands on the SDK's own page,
  `/api/auth/error`; with `SignInPath` (your own sign-in page) it lands there with `?error=`.
- `Session`: `User`, `AccessToken`, `ExpiresAt` (`time.Time`), `Organization` (`ID`, `Roles`,
  `Permissions`, or nil outside one: a `b2b` user in none, a `b2c` user while their own is
  suspended), `Claims`.
- No `ClientSecret` means browser mode, which reads a cookie only an **auth proxy in front of the Go
  server** (CDN, ingress, nginx; Vite in development) makes first-party. The SDK has no proxy.

## MCP servers (official Go MCP SDK)

Wrap the SDK's `auth.RequireBearerToken` verifier over `rs.VerifyToken`, and mount
`rs.RequireBearer()` **before** `rs.RequireToolScopes()`, which reads the principal it sets:

```go
mux.Handle("/mcp", rs.RequireBearer()(rs.RequireToolScopes()(bearer(handler))))
```

`RequireToolScopes` without `RequireBearer` before it answers `500`. The full server is in the MCP page.

## Permission checks and RAG

```go
az, err := authz.New(authz.Config{ManagementURL: "https://api.us.pontive.com", Issuer: issuer,
	Credential: pontive.ClientCredentials{ClientID: "sa_...", ClientSecret: os.Getenv("PONTIVE_SVC_SECRET")}})
ok, err := az.Check(ctx, p, "doc:write", authz.Resource{Type: "doc", ID: docID})
kept, err := authz.FilterAccessible(ctx, az, p, chunks, func(c Chunk) string { return c.DocID },
	authz.FilterOptions{ResourceType: "doc", Permission: "doc:read"}) // Threshold: authz.AlwaysList / AlwaysCheck
```

`FilterAccessible` is a function, not a method (Go methods cannot be generic).

## The management API

Guide: https://www.pontive.com/docs/go/management-api.md

```go
client, err := management.New(management.Config{}) // PONTIVE_SECRET_KEY names the instance and region
user, err := client.Users.Create(ctx, &management.CreateUserRequest{Email: "ada@example.com"})
// b2b; in b2c each user already has their own, and this is 409 tenancy_mode_b2c
org, err := client.Organizations.Create(ctx, &management.CreateOrganizationRequest{Name: "Acme", Owners: []string{user.ID}})
for m, err := range client.Organizations.AllMembers(ctx, org.ID, nil) {
	if err != nil {
		return err
	}
	fmt.Println(m.User.Email, m.Roles)
}
```

Methods are the API's operation ids without the service's noun (`client.Users.ListSessions`,
`client.Authn.PasswordPolicy.Update`); optional body fields are pointers (`management.Ptr`), except
the few update fields where null clears something, such as an agent's `JWKSURI`, which are
`management.Nullable[T]`: leave it zero to keep the value, `management.Null[T]()` to clear it,
`management.Value(v)` to set it; query and header parameters are a `…Params` struct. A refusal is `*management.APIError` (`Code`,
`RequestID`); match it with `errors.Is(err, management.ErrNotFound)` and the other sentinels.
Retries and idempotency keys are built in.

## Without a Pontive account

`npx pontive@latest init` in a directory with `go.mod` gets the `serverauth` package (`go get`) and
writes the guide's `main.go` (`serverauth.New`, `auth.Middleware`, a home page and a signed-in-only
`/account` behind `auth.RequireSession`); a `main.go` of yours is left and reported. It creates an
unclaimed development instance, writes the `PONTIVE_*` variables to `.env.local` and the claim record
to `.pontive/` (never print it), and gitignores both. Run it with `set -a; . ./.env.local; set +a`,
then `go run .`. `--api` writes the API guide instead (`resourceserver` on `/api/data`); an app that
calls that API uses `--calls-api go` and `--instance`. `--framework go` picks the Go guide when
detection picks another (a repo that also has a `package.json`). Or the one API call in
https://www.pontive.com/auth.md (`pontive-start`).

## Rules

- Secrets only in server-side environment variables, never in a response, a log or a committed file.
- `resourceserver` and `authz` read no environment: set their `Config`.
- Tenant data keys on `OrgID`, never `Sub`. A delegated principal (`IsDelegated`) is never acted on by
  `Sub` alone: check it with `authz`, which sends the token (`pontive-agents-and-delegation`).
- The management API client is the `management` package; do not hand-roll HTTP calls for routes it
  covers. The platform API (`api.pontive.com`: projects, instances, their secret keys, domains) is
  the `platform` package, with a workspace secret key (`PONTIVE_WORKSPACE_KEY`, `pontive_wsk_…`) or a
  personal access token (`PONTIVE_ACCESS_TOKEN`, `pontive_pat_…`); creating or deleting workspaces,
  ownership, keys and tokens are the dashboard's, not the API's
  (https://www.pontive.com/docs/sdk/platform-api.md). There is no auth proxy, keyless mode or
  `providerProps`; do not invent them.
