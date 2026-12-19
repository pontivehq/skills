---
name: pontive-nextjs
description: Add Pontive sign-in, sessions and the account menu to a Next.js App Router app with @pontive/nextjs. Use when the user wants authentication, sign-in or sign-up, protected pages, or the signed-in user on the server in a Next.js app with Pontive.
---

# Pontive in a Next.js app

Package: `@pontive/nextjs` (App Router). It brings `@pontive/react` (the components)
and `@pontive/server` (sessions). Do not install `@pontive/pontkit-core`: the components load
from Pontive's CDN.

Read before writing code:

- Quickstart: https://www.pontive.com/docs/quickstart/nextjs.md
- Server sessions, both modes: https://www.pontive.com/docs/sdk/server-sessions.md
- The auth proxy, and recipes for other hosts: https://www.pontive.com/docs/sdk/auth-proxy.md
- Every component, prop and event: https://www.pontive.com/docs/sdk/bindings.md

With the docs MCP server (`https://www.pontive.com/docs/mcp`) connected, `get_integration_guide`
with `framework: "nextjs"` returns the same setup.

## 1. Pick the path

| The developer has | Do |
| --- | --- |
| No Pontive instance yet | `npx pontive@latest init` in the app's directory. It writes the setup in §2 (under `src/` in an app there) and creates an unclaimed development instance with its keys in `.env.local`. See the `pontive-start` skill or https://www.pontive.com/auth.md. A file of yours is left and reported; an edit the starter no longer fits is reported for you to do by hand; `app/page.tsx` is replaced only when you agree (`--yes` for an agent). |
| An instance | The quickstart, §2: server sessions. Its app's keys in `.env.local`. |
| A browser-mode app (no client secret, the auth server on the app's origin under `/__pontive`) | Keep it: the auth proxy page has its rewrites and hosts. |

Use a **development** instance (auth domain `…-<instance>.auth.<region>.pontive.dev`) while building.

## 2. Server sessions (the quickstart), in short

The server holds the session in a sealed cookie; the browser holds no token. The quickstart's
files, which `pontive init` writes; copy them from it exactly:

```sh
npm install @pontive/nextjs
```

```sh title=".env.local"
PONTIVE_ISSUER=https://acme-x7k2p9qa-dev.auth.us.pontive.dev   # none of these is NEXT_PUBLIC_
PONTIVE_CLIENT_ID=app_...
PONTIVE_CLIENT_SECRET=...
PONTIVE_SESSION_SECRET=...   # 32 characters or more: openssl rand -hex 32
```

```ts title="lib/pontive.ts"
import "server-only";
import { pontiveAuth } from "@pontive/nextjs/server";

export const pontive = pontiveAuth();   // configured from the PONTIVE_* variables
```

```ts title="app/api/auth/[...pontive]/route.ts"
import { pontive } from "@/lib/pontive";

export const { GET, POST } = pontive.handlers;   // /api/auth/login, /callback, /logout, the widgets' routes
```

```ts title="proxy.ts"
import type { NextRequest } from "next/server";
import { pontive } from "@/lib/pontive";

export function proxy(request: NextRequest) {
  return pontive.middleware(request);   // keeps the session current
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
```

`proxy.ts` is Next 16's; on Next 15 it is `middleware.ts` exporting `middleware`. `app/layout.tsx`
wraps `{children}` in `<pontive.Provider>`. Read the session in a server component, inside
`<Suspense>` (it renders at request time):

```tsx
const session = await pontive.auth();   // null when signed out
session?.user.email;
session?.organization;                   // { id, roles, permissions }; null outside one (b2c: only while suspended)
```

Sign-in is a link or form to `/api/auth/login`, sign-out a POST to `/api/auth/logout`. Your own
sign-in page with `<Signin />` on it: `pontiveAuth({ signInPath: "/sign-in" })` (server sessions
page).

## 3. Rules

- **Never put a secret in a `NEXT_PUBLIC_` variable** or in client code. The app id and auth domain
  are public; `PONTIVE_CLIENT_SECRET`, `PONTIVE_SESSION_SECRET` and `PONTIVE_SECRET_KEY` are not.
  `<pontive.Provider>` gives the browser what it may know, so it needs no `NEXT_PUBLIC_` copy.
- Components use hooks: mount them from a `"use client"` file.
- Browser mode: register the app's **allowed origins**, `https://localhost:3000` for
  `next dev --experimental-https` and every deployed URL. An unregistered origin is
  `403 permission_denied`.
- `<AccountMenu>` needs `offline_access pontive:me:read pontive:me:manage` allowed on the app and
  refresh tokens on. In browser mode `scope` replaces the default, so keep `openid email profile`
  in it, and `apiBaseUrl` is the absolute regional management API
  (`https://api.<region>.pontive.com`), never the proxy path.
- Confidential mode: register `https://<origin>/api/auth/callback` as a redirect URI and
  `https://<origin>/` as a post-logout redirect URI (`afterSignOutPath`, `/` by default). Sign-in
  starts at `/api/auth/login`.
- Keep only one thing spending the refresh token: the browser SDK in browser mode, the server in
  confidential mode. Never refresh by hand.

## 4. Check it

```sh
curl -i http://localhost:3000/api/auth/login
# 302 to the issuer's /oauth2/authorize with your client_id: the routes and keys are right.
```

Next: organizations and roles (`pontive-organizations-and-roles` skill), calling your own API
(`pontive-protect-api`), app-builder previews (`pontive-builder-previews`).
