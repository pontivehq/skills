---
name: pontive-express
description: Add Pontive sign-in with server-side sessions to an Express or plain Node.js server, or any server on Web Request/Response (Hono, Workers, Bun, Deno), with @pontive/server. Use when the user wants users to sign in to a server-rendered Node app with Pontive. For an API that only checks bearer tokens, use pontive-protect-api instead.
---

# Pontive sign-in in an Express or Node server

Package: `@pontive/server`. Its default entry, `createServerAuth()`, runs Pontive's sign-in
routes and keeps the session in an encrypted HttpOnly cookie, on Web `Request`/`Response`. It is a
**confidential** app: the server holds a client secret, signs in and refreshes.

Read: https://www.pontive.com/docs/quickstart/express.md (the Express quickstart: the routes,
protected pages, the session, deploying), and
https://www.pontive.com/docs/sdk/server-sessions.md (the modes, organizations, and *Other
frameworks*).

## Fastest: let the CLI write it

```sh
npx pontive@latest init        # add --framework express if detection picks something else
```

For an Express app, or a `package.json` with no dependencies yet, it installs `express` and
`@pontive/server` and writes `server.js` (one of yours is left and reported). With no Pontive account
it also creates an unclaimed development instance and fills `.env.local` (`pontive-start` skill).
Run it with `node --env-file=.env.local --watch server.js`. The file uses the package's Express
middleware, `@pontive/server/express` (`@pontive/server` 1.33.10+):

```js
import express from "express";
import { createServerAuth } from "@pontive/server";
import { getSession, pontiveRoutes, pontiveSession, requireSession } from "@pontive/server/express";

const pontive = createServerAuth(); // configured from the PONTIVE_* variables in .env.local

const app = express();
app.use(pontiveRoutes(pontive)); // /api/auth/login, /api/auth/callback, /api/auth/logout
app.use(pontiveSession(pontive)); // keeps the session current ahead of your routes

app.get("/", (req, res) => {
  const session = getSession(req); // null when signed out
  if (!session) return res.send('<form action="/api/auth/login"><button>Sign in</button></form>');
  res.json({ user: session.user });
});

// Signed in only: a page load is sent to sign in and back, anything else gets a 401.
app.get("/account", requireSession(), (req, res) => {
  res.json({ user: getSession(req).user });
});
```

Mount `pontiveRoutes` before any body parser. `getSession(req)` is typed `Session | null`: no
`as any`, no `declare global`. Import these from `@pontive/server/express`, not from
`@pontive/server`. `--calls-api <framework>` writes a `server.js` that also signs in for your API and
calls it on `API_URL` with `session.accessToken`.

## By hand

```ts
import { createServerAuth } from "@pontive/server";

// Every field defaults to its environment variable; a value passed here wins.
export const pontive = createServerAuth({
  // issuer: PONTIVE_ISSUER, clientId: PONTIVE_CLIENT_ID,
  // clientSecret: PONTIVE_CLIENT_SECRET, sessionSecret: PONTIVE_SESSION_SECRET (32+ random characters)
  baseUrl: process.env.PUBLIC_URL, // the public origin, behind a proxy or in a container
});

// pontive.handle(request)   -> a Response for the sign-in routes under /api/auth, or null
// pontive.refresh(request)  -> { session, setCookies, cookieHeader }: run before your handlers
// pontive.getSession(cookieHeader)
```

On Hono, Workers, Bun or Deno call these with the platform's `Request` directly; on Express or
`node:http`, the middleware of `@pontive/server/express` (above) converts `IncomingMessage` to a
`Request` and copies every `set-cookie` back.

## The app in Pontive

- A **web** (confidential) app with a client secret. Redirect URI `https://<origin>/api/auth/callback`
  (`redirectUri` overrides it; it must match verbatim), post-logout redirect URI
  `https://<origin>/login`.
- On a sandbox instance a loopback redirect URI registered without a port, such as
  `http://localhost/api/auth/callback`, matches any port.

## Rules

- `PONTIVE_CLIENT_SECRET`, `PONTIVE_SESSION_SECRET` and `PONTIVE_SECRET_KEY` stay in server-side
  environment variables, never in a response, a log or a committed file. Generate the session
  secret locally; Pontive never issues one.
- Only the server spends the refresh token. Do not add a browser SDK that refreshes too.
- Organizations: `/api/auth/login?organization_id=org_…` starts in one; `session.organization` is
  `{ id, roles, permissions }`, or `null` outside one: a `b2b` user in none, a `b2c` user while
  their own organization is suspended (`pontive-organizations-and-roles` skill).
- Failed sign-ins land on `/login?error=…` and sign-out ends there: give the app a `/login` page.
- Python and Go servers have their own SDKs with the same routes, variables and cookie: the
  `pontive-python` and `pontive-go` skills. A Node, Python and Go app on one host with the same cookie
  name, session secret and app read each other's sessions.
