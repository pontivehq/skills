---
name: pontive-express
description: Add Pontive sign-in with server-side sessions to an Express or plain Node.js server, or any server on Web Request/Response (Hono, Workers, Bun, Deno), with @pontive/pontkit-server. Use when the user wants users to sign in to a server-rendered Node app with Pontive. For an API that only checks bearer tokens, use pontive-protect-api instead.
---

# Pontive sign-in in an Express or Node server

Package: `@pontive/pontkit-server`. Its default entry, `createServerAuth()`, runs Pontive's sign-in
routes and keeps the session in an encrypted HttpOnly cookie, on Web `Request`/`Response`. It is a
**confidential** app: the server holds a client secret, signs in and refreshes.

Read: https://www.pontive.com/docs/sdk/server-sessions.md (the confidential mode, organizations,
and *Other frameworks*).

## Fastest: let the CLI write it

```sh
npx pontive@latest init        # add --framework express if detection picks something else
```

For an Express app it installs `@pontive/pontkit-server` and writes `pontive.ts` (or `.js`) exporting
`pontiveRoutes` (serves `/api/auth/login`, `/api/auth/callback`, `/api/auth/logout`) and
`pontiveSession` (refreshes ahead of your routes and sets `req.pontiveSession`, `null` when signed
out). For plain Node it writes `handlePontive(req, res)` for `node:http`. With no Pontive account it
also creates an unclaimed development instance and fills `.env.local` (`pontive-start` skill).
Then:

```ts
import express from "express";
import { pontiveRoutes, pontiveSession } from "./pontive";

const app = express();
app.use(pontiveRoutes);
app.use(pontiveSession);
app.get("/", (req, res) => {
  const session = (req as any).pontiveSession;
  res.send(session ? `Hello ${session.user.email}` : `<a href="/api/auth/login">Sign in</a>`);
});
```

Those helpers are code the CLI writes into the app, not exports of the package: do not import
`pontiveRoutes` from `@pontive/pontkit-server`.

## By hand

```ts
import { createServerAuth } from "@pontive/pontkit-server";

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
`node:http`, convert `IncomingMessage` to a `Request` and copy every `set-cookie` back, as the
CLI's generated `pontive.ts` does.

## The app in Pontive

- A **web** (confidential) app with a client secret. Redirect URI `https://<origin>/api/auth/callback`
  (`redirectUri` overrides it; it must match verbatim), post-logout redirect URI
  `https://<origin>/login`.
- On a development instance a loopback redirect URI registered without a port, such as
  `http://localhost/api/auth/callback`, matches any port.

## Rules

- `PONTIVE_CLIENT_SECRET`, `PONTIVE_SESSION_SECRET` and `PONTIVE_SECRET_KEY` stay in server-side
  environment variables, never in a response, a log or a committed file. Generate the session
  secret locally; Pontive never issues one.
- Only the server spends the refresh token. Do not add a browser SDK that refreshes too.
- Organizations: `/api/auth/login?organization_id=org_…` starts in one; `session.organization` is
  `{ id, roles, permissions }` or `null` (`pontive-organizations-and-roles` skill).
- Python and Go have no Pontive SDK for sign-in. Use a standard OIDC library against the instance's
  issuer, and say that it is not a documented Pontive path.
