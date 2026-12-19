---
name: pontive-python
description: Add Pontive to a Python server with the `pontive` package - verify Pontive access tokens on a FastAPI, Flask or Django API or an MCP server (ResourceServer), sign users in with a server-side session (ServerAuth and its middleware), check permissions (AuthorizationClient), and call the management API (Pontive, AsyncPontive). Use when the user wants authentication, sign-in, a protected API, an MCP server, or to manage users, organizations and roles from code with Pontive in Python, FastAPI, Flask, Django or Starlette.
---

# Pontive in Python

Package: `pontive` on PyPI, Python 3.10+, typed. Extras pull in the framework:

```sh
pip install "pontive[fastapi]"   # or [flask], [django], [mcp]
```

It is the TypeScript SDK `@pontive/server` in Python: the same options in `snake_case`, the same `PONTIVE_*` variables, the
same error codes and the same session cookie. Every call that does I/O has a sync method and an async
twin prefixed `a` (`verify` / `averify`, `check` / `acheck`); use the `a` form in `async def` code.

Read before writing code (each is Markdown at that URL):

- Overview, environment, errors, starting without an account: https://www.pontive.com/docs/python.md
- Protect an API (FastAPI, Flask, Django): https://www.pontive.com/docs/python/protect-an-api.md
- Sign-in and sessions: https://www.pontive.com/docs/python/sign-in.md
- MCP servers: https://www.pontive.com/docs/python/mcp-server.md
- Permission checks and RAG: https://www.pontive.com/docs/python/authorization.md
- The management API client: https://www.pontive.com/docs/python/management-api.md

## An API that accepts Pontive tokens

```python
import os
from fastapi import Depends, FastAPI
from pontive import Principal, ResourceServer
from pontive.fastapi import add_resource_server, require_bearer

rs = ResourceServer(
    issuer=os.environ["PONTIVE_ISSUER"],   # https://<auth-domain>, or a list
    resource="https://api.acme.com",       # the API's identifier, exactly as registered
    scopes=["files:read", "files:write"],
)
app = FastAPI()
add_resource_server(app, rs)  # protected resource metadata + RFC 6750 error bodies

@app.get("/files")
async def files(principal: Principal = Depends(require_bearer(rs, scopes=["files:read"]))):
    return {"caller": principal.sub, "organization": principal.org_id}
```

- Flask: `register_well_known(app, rs)`, `@require_bearer(rs, scopes=[...])` under the route
  decorator, `current_principal()` in the view.
- Django: `@require_bearer(rs, scopes=[...])` on the view, `request.principal`;
  `urlpatterns = [*well_known_urls(rs), ...]`.
- `require_bearer` also takes `roles=` and `permissions=`; a miss is `403 insufficient_permission`.
- Anywhere else: `rs.verify(headers, scopes=[...])` returns the `Principal` or raises `BearerError`
  (`status`, `code`, `www_authenticate`, `to_response()`).

## Sign-in for a web app

A confidential app (client secret). `ServerAuth()` reads `PONTIVE_ISSUER`, `PONTIVE_CLIENT_ID`,
`PONTIVE_CLIENT_SECRET` and `PONTIVE_SESSION_SECRET` (32+ random characters you generate) from the
process environment; it never reads a file, so load `.env.local` with python-dotenv first.

```python
from fastapi import FastAPI
from pontive import ServerAuth
from pontive.fastapi import PontiveMiddleware, get_session  # Depends(get_session) -> Session | None

auth = ServerAuth()  # base_url="https://app.acme.com" behind a proxy
app = FastAPI()
app.add_middleware(PontiveMiddleware, auth=auth)
```

- Flask: `Pontive(app, ServerAuth())`, `current_session()`, `@login_required`.
- Django: `"pontive.django.PontiveMiddleware"` in `MIDDLEWARE`, `PONTIVE = {...}` (ServerAuth's
  options) in settings, `request.pontive_session`, `@login_required`.
- The middleware serves `/api/auth/login` (`returnTo`, `organization_id`, `login_hint`),
  `/api/auth/callback`, `/api/auth/logout` and `/api/auth/switch-organization`, and refreshes the
  session before every other request. Links: `auth.login_path("/dashboard")`, `auth.logout_path()`,
  `auth.switch_organization_path(org_id, "/team")`.
- Register `https://<origin>/api/auth/callback` (and `http://localhost/api/auth/callback`, which
  matches any port on a sandbox instance) as a redirect URI, and `https://<origin>/` as a
  post-logout redirect URI (`after_sign_out_path`, `/` by default). A failed sign-in lands on the
  SDK's own page, `/api/auth/error`; with `sign_in_path` (your own sign-in page) it lands there
  with `?error=`.
- `Session`: `user` (`id`, `email`, `name`, ...), `access_token`, `expires_at` (epoch **seconds**),
  `organization` (`id`, `roles`, `permissions`, or `None` outside one: a `b2b` user in none, a
  `b2c` user while their own is suspended), `claims`.
- No client secret means browser mode: the browser SDK signs in, and the server reads the
  `__Host-pontive_access` cookie through the auth proxy at `/__pontive`.

## MCP servers

```python
from mcp.server.mcpserver import MCPServer   # mcp 1.x: FastMCP
from pontive.mcp import TokenVerifier, auth_settings, current_principal

server = MCPServer("acme-files", token_verifier=TokenVerifier(rs), auth=auth_settings(rs, scopes=["files:read"]))

@server.tool()
async def read_file(path: str) -> str:
    principal = current_principal()
    await rs.aauthorize_tool(principal, "read_file")  # a scope that lists the tool
    ...
```

`scopes=[{"key": "files:read", "tools": [{"name": "read_file"}]}]` on the `ResourceServer` gives the
tool map, or `metadata_fetch=MetadataFetch(...)` reads it from Pontive.

## The management API

`pontive.Pontive()` (or `AsyncPontive()`) reads `PONTIVE_SECRET_KEY`, which names the instance and
its region. One method per API operation; bodies and results are dicts (TypedDicts in
`pontive.management.types`); a list iterates across pages.

```python
import pontive

client = pontive.Pontive()
user = client.users.create({"email": "ada@example.com"})
org = client.organizations.create({"name": "Acme", "owners": [user["id"]]})  # b2b; b2c: 409 tenancy_mode_b2c
for member in client.organizations.list_members(org["id"]):
    print(member["user"]["email"], member["roles"])
```

Method names are the API's operation ids in `snake_case` without the namespace's noun
(`client.users.list_sessions`, `client.authn.password_policy.update`); query parameters are keyword
arguments. Errors are `pontive.management.APIError` subclasses (`NotFoundError`, `ConflictError`, …)
with `code` and `request_id`. Retries and idempotency keys are built in.

## Without a Pontive account

```sh
npx pontive@latest init                       # FastAPI, Flask or Django, when the project names it
npx pontive@latest init --framework fastapi   # or flask, django: a bare virtual environment, or to override
```

`init` finds the framework in `manage.py` (Django), in `requirements.txt`, `pyproject.toml`,
`Pipfile` or `setup.*`, or in what `.venv` has installed. It installs the guide's packages
(`"pontive[fastapi]"`, `[flask]` or `[django]`, and `python-dotenv`) with `uv add` or `poetry add`
(from their lock files), or with pip only into the project's virtual environment (`.venv`, `venv` or
`VIRTUAL_ENV`); otherwise it prints the `pip install` for you to run. Then it writes the guide's
files: FastAPI's `main.py` or Flask's `app.py` (`ServerAuth()`, the middleware, a home page and a
signed-in-only `/account`); for Django it edits `mysite/settings.py` (the middleware, `LOGIN_URL`,
loading `.env.local`) and `mysite/urls.py`, and writes `mysite/views.py` and two templates. A file of
yours is left and reported. It creates an unclaimed development instance, writes `.env.local` and
`.pontive/` (the claim token; never print it) and gitignores both. `--api` writes the framework's API
guide instead (a `ResourceServer` on `/api/data`); an app that calls that API uses `--calls-api` and
`--instance` (`pontive-start` skill). Or use the one API call in https://www.pontive.com/auth.md.

## Rules

- Secrets (`PONTIVE_CLIENT_SECRET`, `PONTIVE_SESSION_SECRET`, secret keys) only in server-side
  environment variables: never in a response, a log, a template or a committed file.
- `ResourceServer` and `AuthorizationClient` read no environment: pass their settings.
- Never skip `require_bearer`'s checks or verify a token yourself with PyJWT; the SDK checks `typ`
  `at+jwt`, `iss`, `aud`, expiry and the signature.
- Tenant data keys on `principal.org_id`, never `sub`. A delegated principal (`is_delegated`: an agent
  for a user) is never acted on by `sub` alone: check it with `AuthorizationClient`, which sends the
  token (`pontive-agents-and-delegation`).
- The management API client is `pontive.Pontive` / `pontive.AsyncPontive`; never call the management API
  with raw `httpx` when it covers the route, and never send a secret key from a browser. The platform
  API (`api.pontive.com`: projects, instances, their secret keys, domains) is `pontive.Platform` /
  `pontive.AsyncPlatform`, with a workspace secret key (`PONTIVE_WORKSPACE_KEY`) or a personal access
  token (`PONTIVE_ACCESS_TOKEN`) (https://www.pontive.com/docs/sdk/platform-api.md).
