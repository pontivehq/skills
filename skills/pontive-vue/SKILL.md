---
name: pontive-vue
description: Add Pontive sign-in, sign-up, signed-in-only routes and the account menu to a Vue 3 single-page app (Vite, Vue Router) with @pontive/vue, and call your own API as the signed-in user. Use when the user wants authentication or sign-in with Pontive in a Vue or Vite + Vue app (not Nuxt).
---

# Pontive in a Vue 3 single-page app

Packages: `@pontive/vue` (the `createPontive()` plugin, `useAuth()`, the `requireAuth()` router guard
and the components; it brings `@pontive/oidc-client`) and `@pontive/pontkit-loader` (its Vite plugin).
Do not install `@pontive/pontkit-core`. Composition API and `<script setup>` only.

Read before writing code (Markdown at each URL):

- Quickstart: https://www.pontive.com/docs/quickstart/vue.md
- The auth proxy, with Vercel, Netlify, Cloudflare, CloudFront, nginx and Caddy recipes: https://www.pontive.com/docs/sdk/auth-proxy.md
- Components, props and events: https://www.pontive.com/docs/sdk/bindings.md

No instance yet? `npx pontive@latest init` detects Vite + Vue, installs both packages, writes the
files below (`src/App.vue` and `src/router/index.ts` replaced only when you agree, `--yes` for an
agent) and creates an unclaimed development instance (`pontive-start` skill).

## Setup

```sh
npm install @pontive/vue @pontive/pontkit-loader
```

```sh title=".env.local"
PONTIVE_ISSUER=https://acme-x7k2p9qa-dev.auth.us.pontive.dev   # read by vite.config.ts only
PONTIVE_CLIENT_ID=app_...
```

```ts title="vite.config.ts"
import { pontive } from '@pontive/pontkit-loader/vite'

export default defineConfig({
  // The dev and preview servers proxy /__pontive to PONTIVE_ISSUER; the browser gets the client id.
  plugins: [vue(), pontive()],
})
```

```ts title="src/main.ts"
import { createPontive } from '@pontive/vue'

const app = createApp(App)
app.use(createPontive({ domain: '/__pontive', appId: import.meta.env.PONTIVE_CLIENT_ID })) // before the router
app.use(router)
app.mount('#app')
```

```vue title="src/App.vue"
<script setup lang="ts">
import { PontiveProvider } from '@pontive/vue'
</script>

<template>
  <PontiveProvider>
    <RouterView />
  </PontiveProvider>
</template>
```

```ts title="src/router/index.ts"
import { requireAuth, Signin, Signup } from '@pontive/vue'

routes: [
  { path: '/login', component: Signin },   // the SDK's sign-in page
  { path: '/signup', component: Signup },  // and its sign-up page
  { path: '/', component: HomeView, beforeEnter: requireAuth() },
]
```

```vue title="src/views/HomeView.vue"
<script setup lang="ts">
import { AccountMenu, useAuth } from '@pontive/vue'

const { user, organization } = useAuth()
</script>

<template>
  <AccountMenu />
  <p>Signed in as {{ user?.email }} in {{ organization?.id }}</p>
</template>
```

Register `http://localhost/` as a redirect and post-logout URI of the app (a sandbox instance matches
any port), and each deployed origin's `/` too. `requireAuth()` sends a signed-out visitor to `/login`
with `redirect_url`; the provider sends them back there after sign-in. With Vue Router installed,
that, and the switch between `/login` and `/signup`, are route changes, not page loads.

## Calling your own API

```ts title="src/main.ts"
app.use(createPontive({
  domain: '/__pontive',
  appId: import.meta.env.PONTIVE_CLIENT_ID,
  api: { resource: import.meta.env.PONTIVE_API_IDENTIFIER, scopes: ['read'] }, // e.g. api://acme
}))
```

```ts
const { getToken } = useAuth()
const res = await fetch('/api/data', { headers: { Authorization: `Bearer ${await getToken()}` } })
```

`PONTIVE_API_IDENTIFIER` goes in `.env.local` beside the others. Reach the API on the app's own origin
(`server.proxy` and `preview.proxy` for `/api` in `vite.config.ts`, and the same route on the host in
production), so it needs no CORS. The API checks the token (`pontive-protect-api` skill).

## Rules

- No secret in a Vue app: the client id and your API's identifier are public; secret keys and client
  secrets live on a server only, never in a `VITE_` variable.
- `app.use(createPontive(…))` before `app.use(router)`, and `<RouterView />` inside
  `<PontiveProvider>`, never the reverse: `requireAuth()` waits for the session, which only a mounted
  provider resolves.
- `requireAuth()` decides what the browser shows, not what the user may do: the API checks the access
  token on every request.
- Use the components (`<Signin>`, `<AccountMenu>` …), not raw `pont-*` tags: they set inputs as
  properties once the element is defined, so objects and arrays work. Events are listeners
  (`@organization-changed`) that get the DOM event; a cancelable one is cancelled with
  `event.preventDefault()`.
- Branch with `<SignedIn>` / `<SignedOut>` (each with a `fallback` slot) or `useAuth()`'s
  `isLoaded` and `isSignedIn`, never `<pont-signed-in>` / `<pont-signed-out>`, which detach children
  Vue owns.
- Never call `Auth.configure()` yourself: the provider configures the SDK.
- `pontive()` proxies in development and `vite preview` only. In production, forward `/__pontive` on
  the host (auth proxy recipes) or use a custom auth domain.
- A Nuxt app is the `pontive-nuxt` skill: its server-rendered pages need a server session.
- `get_integration_guide({ framework: "vue" })` on the docs MCP server returns the quickstart.
