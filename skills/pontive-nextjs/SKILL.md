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
| No Pontive instance yet | `npx pontive@latest init` in the app's directory. It installs `@pontive/nextjs`, writes `lib/pontive.ts` (`export const pontive = pontiveAuth()`), `app/api/auth/[...pontive]/route.ts` and `proxy.ts`, edits `app/layout.tsx` to wrap `{children}` in `<pontive.Provider>`, and replaces `app/page.tsx` with a page that shows who is signed in (under `src/` in an app there). That is server sessions, confidential mode. It creates an unclaimed development instance with its credentials in `.env.local`. See the `pontive-start` skill or https://www.pontive.com/auth.md. A file of yours is left and reported; an edit the starter no longer fits is reported for you to do by hand; `app/page.tsx` is replaced only when you agree (`--yes` for an agent). |
| An instance, and wants the embedded sign-in widgets | The quickstart: browser mode, no client secret, auth endpoints served from the app's own origin under `/__pontive`. |
| An instance, and wants the server to sign in and refresh | Server sessions, confidential mode: `clientSecret` and `sessionSecret`. |

Use a **development** instance (auth domain `…-<instance>.auth.<region>.pontive.dev`) while building.

## 2. Browser mode (the quickstart), in short

```sh
npm install @pontive/nextjs
```

```sh title=".env.local"
PONTIVE_AUTH_HOST=acme-x7k2p9qa-dev.auth.us.pontive.dev   # server only, never NEXT_PUBLIC_
NEXT_PUBLIC_PONTIVE_AUTH_DOMAIN=/__pontive
NEXT_PUBLIC_PONTIVE_APP_ID=app_...
NEXT_PUBLIC_PONTIVE_API_BASE_URL=https://api.us.pontive.com   # the instance's region
```

```js title="next.config.mjs"
import { authProxyRewrites } from "@pontive/nextjs/server";

export default {
  async rewrites() {
    return authProxyRewrites({ authHost: process.env.PONTIVE_AUTH_HOST });
  },
};
```

```tsx title="components/providers.tsx"
"use client";
import { PontiveProvider } from "@pontive/nextjs";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <PontiveProvider
      domain={process.env.NEXT_PUBLIC_PONTIVE_AUTH_DOMAIN!}
      appId={process.env.NEXT_PUBLIC_PONTIVE_APP_ID!}
      apiBaseUrl={process.env.NEXT_PUBLIC_PONTIVE_API_BASE_URL!}
      signinUrl="/signin"
      signupUrl="/signup"
      signinRedirectUrl="/"
      scope="openid email profile offline_access pontive:me:read pontive:me:manage"
    >
      {children}
    </PontiveProvider>
  );
}
```

Pages `app/signin/page.tsx` and `app/signup/page.tsx` are client components rendering `<Signin />`
and `<Signup />`. The header uses `<SignedIn>`, `<SignedOut>` and `<AccountMenu />`. For the server,
`lib/pontive.ts` builds `pontiveAuth({ issuer: \`https://${PONTIVE_AUTH_HOST}\`, clientId, authPath })`
lazily, `proxy.ts` (Next 16; `middleware.ts` exporting `middleware` on Next 15) returns
`pontive().middleware(req)` with a matcher that excludes `__pontive`, and
`app/api/auth/[...pontive]/route.ts` forwards `GET` and `POST` to `pontive().handlers`. Copy those
three files from the quickstart exactly.

Read the session in a server component:

```tsx
const session = await pontive().auth();   // null when signed out
session?.user.email;
session?.organization;                     // { id, roles, permissions }; null outside one (b2c: only while suspended)
```

## 3. Rules

- **Never put a secret in a `NEXT_PUBLIC_` variable** or in client code. The app id and auth domain
  are public; `PONTIVE_CLIENT_SECRET`, `PONTIVE_SESSION_SECRET` and `PONTIVE_SECRET_KEY` are not.
  With `pontiveAuth()` and no config, render the provider with `{...await pontive.providerProps()}`
  from a server component, so the browser needs no `NEXT_PUBLIC_` copy at all.
- Components use hooks: mount them from a `"use client"` file.
- Register the app's **allowed origins**: `https://localhost:3000` for `next dev --experimental-https`,
  and every deployed URL. An unregistered origin is `403 permission_denied`.
- `<AccountMenu>` needs `offline_access pontive:me:read pontive:me:manage` allowed on the app and
  refresh tokens on. `scope` replaces the default, so keep `openid email profile` in it.
- `apiBaseUrl` is the absolute regional management API (`https://api.<region>.pontive.com`), never
  the proxy path.
- Confidential mode: register `https://<origin>/api/auth/callback` as a redirect URI and
  `https://<origin>/login` as a post-logout redirect URI. Sign-in starts at `/api/auth/login`.
- Keep only one thing spending the refresh token: the browser SDK in browser mode, the server in
  confidential mode. Never refresh by hand.

## 4. Check it

```sh
curl -ik -X POST https://localhost:3000/__pontive/oauth2/token
# 400 "grant_type is required": the rewrite reaches the auth server. HTML back: it did not match.
```

Next: organizations and roles (`pontive-organizations-and-roles` skill), calling your own API
(`pontive-protect-api`), app-builder previews (`pontive-builder-previews`).
