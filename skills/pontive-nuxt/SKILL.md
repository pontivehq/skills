---
name: pontive-nuxt
description: Add Pontive sign-in, server sessions, signed-in-only pages and the account menu to a Nuxt 4 app with the @pontive/nuxt module, and call your own API from the server as the signed-in user. Use when the user wants authentication or sign-in with Pontive in a Nuxt app.
---

# Pontive in a Nuxt app

Package: `@pontive/nuxt`, one Nuxt 4 module. The app's server holds the session in a sealed,
HttpOnly cookie and the browser holds no token. The module brings `@pontive/vue` (the components and
`useAuth()`, imported automatically) and `@pontive/server`. Do not install `@pontive/pontkit-core`.
Composition API and `<script setup>` only.

Read before writing code (Markdown at each URL):

- Quickstart: https://www.pontive.com/docs/quickstart/nuxt.md
- The module's options, its components and `pontive-auth`: https://www.pontive.com/docs/sdk/bindings.md
- The session's fields and the provider's props: https://www.pontive.com/docs/sdk/server-sessions.md

No instance yet? `npx pontive@latest init` detects Nuxt, installs the module, adds it to
`nuxt.config.ts`, replaces `app/app.vue` only when you agree (`--yes` for an agent), and creates an
unclaimed development instance with its keys in `.env` (`pontive-start` skill).

## Setup

```sh
npm install @pontive/nuxt
```

```sh title=".env"
# Nuxt loads .env, never .env.local. Read by the server only.
PONTIVE_ISSUER=https://acme-x7k2p9qa-dev.auth.us.pontive.dev
PONTIVE_CLIENT_ID=app_...
PONTIVE_CLIENT_SECRET=...
PONTIVE_SESSION_SECRET=...   # 32 characters or more: openssl rand -base64 32
```

```ts title="nuxt.config.ts"
export default defineNuxtConfig({
  modules: ['@pontive/nuxt'],
})
```

```vue title="app/app.vue"
<script setup lang="ts">
const { user } = useAuth() // who is signed in, as the server read it for this page
</script>

<template>
  <PontiveProvider>
    <template v-if="user">
      <AccountMenu />
      <p>Signed in as {{ user.email }}</p>
      <form action="/api/auth/logout" method="post"><button type="submit">Sign out</button></form>
    </template>
    <form v-else action="/api/auth/login"><button type="submit">Sign in</button></form>
  </PontiveProvider>
</template>
```

```ts title="server/api/orders.get.ts"
import { requireSession } from '@pontive/nuxt/server'

export default defineEventHandler((event) => {
  const session = requireSession(event) // a 401 when no one is signed in
  return listOrders(session.user.id)
})
```

```vue title="app/pages/settings.vue"
<script setup lang="ts">
definePageMeta({ middleware: 'pontive-auth' }) // signed-out visitors sign in first, and come back
</script>
```

The app is a **web** app: register `http://localhost/api/auth/callback` as its redirect URI and
`http://localhost/` as its post-logout URI (a sandbox instance matches any port), and each deployed
origin's too. The module serves sign-in, its callback, sign-out and the organization switch under
`/api/auth`, and keeps each request's session fresh.

## Calling your own API

```ts title="nuxt.config.ts"
export default defineNuxtConfig({
  modules: ['@pontive/nuxt'],
  pontive: { api: { scopes: ['read'] } }, // resource: PONTIVE_API_IDENTIFIER, e.g. api://acme
  runtimeConfig: { apiUrl: '' },           // NUXT_API_URL, on the server only
})
```

```ts title="server/api/data.get.ts"
import { requireSession } from '@pontive/nuxt/server'

export default defineEventHandler(async (event) => {
  const session = requireSession(event)
  const { apiUrl } = useRuntimeConfig(event)
  return await $fetch('/api/data', { baseURL: apiUrl, headers: { authorization: `Bearer ${session.accessToken}` } })
})
```

The page reads it with `useFetch('/api/data')`. `PONTIVE_API_IDENTIFIER` and `NUXT_API_URL` go in
`.env`. The API checks the token (`pontive-protect-api` skill).

## Rules

- Keys go in `.env` (development and `nuxt preview`) or the host's environment (production), never in
  `public` runtime config: the client secret, the session secret and any secret key stay on the
  server. `NUXT_PONTIVE_*` variables win over `PONTIVE_*` where set.
- Read the session on the server with `getSession(event)` or `requireSession(event)`; the access token
  stays there. Call your API from a server route, never from the browser with the token.
- `pontive-auth` decides what the page shows, not what the user may do: every server route that
  reads private data calls `requireSession(event)`, and the API checks the token on every request.
- Wrap the app in `<PontiveProvider>` once, in `app/app.vue`. Use the components (`<Signin>`,
  `<AccountMenu>`, `<OrganizationSwitcher>` …), not raw `pont-*` tags, and branch with `useAuth()`
  or `<SignedIn>` / `<SignedOut>`.
- Keep server rendering on for pages that read the session, and never cache them for everyone.
- Sign-in starts at `/api/auth/login` (a link or a GET form); sign-out is a POST to `/api/auth/logout`.
  `signInPath` and `signUpPath` in the module's options put `<Signin>` and `<Signup>` on your own
  pages instead of Pontive's hosted page.
- A Vue app without Nuxt is the `pontive-vue` skill.
- `get_integration_guide({ framework: "nuxt" })` on the docs MCP server returns the quickstart.
