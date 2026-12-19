---
name: pontive-tanstack-start
description: Add Pontive sign-in, server sessions, signed-in-only routes and the account menu to a TanStack Start (React) app with @pontive/tanstack-start, and call your own API from a server function as the signed-in user. Use when the user wants authentication or sign-in with Pontive in a TanStack Start app.
---

# Pontive in a TanStack Start app

Package: `@pontive/tanstack-start`. A request middleware keeps the session in a sealed, HttpOnly
cookie on the app's server, and the browser holds no token. It re-exports `@pontive/react` (the
components) and brings `@pontive/server`. Do not install `@pontive/pontkit-core`.

Read before writing code (Markdown at each URL):

- Quickstart: https://www.pontive.com/docs/quickstart/tanstack-start.md
- The middleware's options, `getPontive()`, `requireAuth()` and the server helpers: https://www.pontive.com/docs/sdk/bindings.md
- The session's fields and the provider's props: https://www.pontive.com/docs/sdk/server-sessions.md

No instance yet? `npx pontive@latest init` detects TanStack Start (`@tanstack/react-start`), installs
the package, creates `src/start.ts`, edits `src/routes/__root.tsx`, replaces `src/routes/index.tsx`
only when you agree (`--yes` for an agent), and creates an unclaimed development instance with its
keys in `.env.local` (`pontive-start` skill).

## Setup

```sh
npm install @pontive/tanstack-start
```

```sh title=".env.local"
# Read by the server only.
PONTIVE_ISSUER=https://acme-x7k2p9qa-dev.auth.us.pontive.dev
PONTIVE_CLIENT_ID=app_...
PONTIVE_CLIENT_SECRET=...
PONTIVE_SESSION_SECRET=...   # 32 characters or more: openssl rand -base64 32
```

```ts title="src/start.ts"
import { createCsrfMiddleware, createStart } from '@tanstack/react-start'
import { pontiveMiddleware } from '@pontive/tanstack-start/server'

export const startInstance = createStart(() => ({
  requestMiddleware: [
    // Start's own check on server functions, which a createStart() of your own turns off.
    createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' }),
    pontiveMiddleware(), // the routes under /api/auth, and a fresh session for every request
  ],
}))
```

```tsx title="src/routes/__root.tsx"
import { Outlet, createRootRoute } from '@tanstack/react-router'
import { PontiveProvider, getPontive } from '@pontive/tanstack-start'

export const Route = createRootRoute({
  beforeLoad: async () => ({ pontive: await getPontive() }), // every route's context knows who is signed in
  component: () => (
    <PontiveProvider {...Route.useRouteContext().pontive}>
      <Outlet />
    </PontiveProvider>
  ),
  // head, shellComponent: as the app has them
})
```

```tsx title="src/routes/index.tsx"
import { createFileRoute } from '@tanstack/react-router'
import { AccountMenu } from '@pontive/tanstack-start'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const { session } = Route.useRouteContext().pontive
  if (!session) return <form action="/api/auth/login"><button type="submit">Sign in</button></form>
  return (
    <>
      <AccountMenu />
      <p>Signed in as {session.user.email}</p>
      <form action="/api/auth/logout" method="post"><button type="submit">Sign out</button></form>
    </>
  )
}
```

```tsx
// A route only signed-in users see: a signed-out visitor signs in first, and comes back.
export const Route = createFileRoute('/settings')({ beforeLoad: requireAuth(), component: Settings })
```

The app is a **web** app: register `http://localhost/api/auth/callback` as its redirect URI and
`http://localhost/` as its post-logout URI (a sandbox instance matches any port), and each deployed
origin's too.

## Calling your own API

```ts title="src/start.ts"
pontiveMiddleware({ api: { scopes: ['read'] } }) // resource: PONTIVE_API_IDENTIFIER, e.g. api://acme
```

```ts
import { createServerFn } from '@tanstack/react-start'
import { sessionMiddleware } from '@pontive/tanstack-start/server'

// Runs on the server as the signed-in user, and refuses anyone else.
export const getData = createServerFn()
  .middleware([sessionMiddleware])
  .handler(async ({ context }) => {
    const res = await fetch(`${process.env.API_URL}/api/data`, {
      headers: { authorization: `Bearer ${context.session.accessToken}` },
    })
    return res.text()
  })
```

A route's `loader` calls it when `context.pontive.session` is set. `PONTIVE_API_IDENTIFIER` and
`API_URL` go in `.env.local`. The API checks the token (`pontive-protect-api` skill).

## Rules

- Keys go in `.env.local` (development and `vite preview`) or the host's environment (production),
  never in a `VITE_` variable: the client secret, the session secret and any secret key stay on the
  server. `pontiveMiddleware()` reads them on the first request, never at module scope.
- Keep `createCsrfMiddleware` beside `pontiveMiddleware()` in `src/start.ts`: a `createStart()` of your
  own turns off Start's default check on server functions.
- `requireAuth()` decides what the page shows, not what the user may do: every server function that
  reads private data names `sessionMiddleware` (or calls `requireSession()`), and the API checks the
  token on every request. In a server route's handler, `getSession()` gives the session or null.
- Call your API from a server function with `context.session.accessToken`, never from the browser:
  the token stays on the server.
- Use `PontiveProvider` and the components from `@pontive/tanstack-start` (it re-exports
  `@pontive/react` with the router's navigation), not raw `pont-*` tags.
- Pages that read the session are rendered on the server per request: never cache them for everyone.
- A React app without Start is the `pontive-react` skill.
- `get_integration_guide({ framework: "tanstack-start" })` on the docs MCP server returns the
  quickstart.
