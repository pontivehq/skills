---
name: pontive-vue
description: Add Pontive sign-in, sign-up, a signed-in-only page and the account menu to a Vue 3 single-page app (Vite, Vue Router) with @pontive/pontkit-vue and @pontive/oidc-client. Use when the user wants authentication or sign-in with Pontive in a Vue or Vite + Vue app.
---

# Pontive in a Vue 3 app

Pontive's UI is a set of web components (`pont-*`). Vue mounts them directly, so
`@pontive/pontkit-vue` has no wrapper components: it starts the CDN load and gives the element
types. What the React binding does for you, a Vue app does itself: **set the provider's SDK**.

Read before writing code (Markdown at each URL):

- The Vue quickstart: https://www.pontive.com/docs/quickstart/vue.md
- The auth proxy, with production recipes: https://www.pontive.com/docs/sdk/auth-proxy.md
- Components, attributes and events: https://www.pontive.com/docs/sdk/bindings.md

There are no Vue composables and no router guard in the package. Do not invent `usePontive()`-style
APIs. `npx pontive init` does not scaffold Vue; without an account, create the instance with the API
call in https://www.pontive.com/auth.md and `"app": { "type": "spa" }` (`pontive-start` skill).

## Setup

```sh
npm install @pontive/pontkit-vue @pontive/oidc-client vue-router
npm install --save-dev @pontive/pontkit-loader
```

```ts title="vite.config.ts"
import { defineConfig, loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";
import { viteAuthProxy } from "@pontive/pontkit-loader/proxy";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    // SFC templates are compiled here, so tell this compiler that pont-* tags are custom elements.
    plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("pont-") } } })],
    server: { proxy: viteAuthProxy({ authHost: env.PONTIVE_AUTH_HOST }) },
  };
});
```

```ts title="src/main.ts"
import { createApp } from "vue";
import PontKit from "@pontive/pontkit-vue";
import App from "./App.vue";
import { router } from "./router";

createApp(App).use(PontKit).use(router).mount("#app"); // PontKit loads the web components
```

(With the in-browser template compiler instead of SFCs, set
`app.config.compilerOptions.isCustomElement = isPontElement`, imported from `@pontive/pontkit-vue`.)

```vue title="src/App.vue"
<script setup lang="ts">
import { onMounted, ref } from "vue";
import { Auth } from "@pontive/oidc-client";
import { auth } from "./auth"; // reactive({ resolved: false, isAuthenticated: false })

type AuthState = { resolved: boolean; isAuthenticated: boolean };
const env = import.meta.env; // templates cannot read import.meta themselves
const provider = ref<HTMLElement & { sdk?: unknown; auth?: AuthState }>();
const onAuthChanged = (e: Event) => Object.assign(auth, (e as CustomEvent<AuthState>).detail);

onMounted(() => {
  provider.value!.sdk = Auth; // the one thing Vue must do itself
  if (provider.value!.auth) Object.assign(auth, provider.value!.auth);
});
</script>

<template>
  <pont-provider
    ref="provider"
    :app-id="env.VITE_PONTIVE_APP_ID"
    :domain="env.VITE_PONTIVE_AUTH_DOMAIN"
    :api-base-url="env.VITE_PONTIVE_API_BASE_URL"
    scope="openid email profile offline_access pontive:me:read pontive:me:manage"
    signin-url="/signin"
    signup-url="/signup"
    signin-redirect-url="/"
    @pont-auth-changed="onAuthChanged"
  >
    <pont-account-menu v-if="auth.isAuthenticated" />
    <RouterView />
  </pont-provider>
</template>
```

Routes: `/signin/:rest(.*)*` renders `<pont-signin />`, `/signup/:rest(.*)*` renders `<pont-signup />`
(a flow moves through sub-paths). A signed-in-only view watches `auth` and, once `resolved` and signed
out, does `router.replace({ path: "/signin", query: { redirect_url: "/dashboard" } })`; the provider
sends the user back to `redirect_url` after sign-in.

Environment (`.env.local`): `PONTIVE_AUTH_HOST` (read by `vite.config.ts` only, never `VITE_`-prefixed),
`VITE_PONTIVE_AUTH_DOMAIN=/__pontive`, `VITE_PONTIVE_APP_ID`, `VITE_PONTIVE_API_BASE_URL`
(`https://api.us.pontive.com` for the account menu). Register `http://localhost:5173` and each
deployed URL as the app's allowed origins; for the account menu, allow `offline_access`,
`pontive:me:read`, `pontive:me:manage` and turn refresh tokens on.

## Rules

- No secret in a Vue app: the app id and auth domain are public; secret keys and client secrets live
  on a server only.
- Branch on the provider's auth state (`pont-auth-changed`, `.auth`) in Vue, not with
  `<pont-signed-in>`/`<pont-signed-out>`: those detach their children, which Vue owns.
- Events are `pont-*` DOM events: listen with `@pont-…`; the payload is `event.detail`. A cancelable
  one (`pont-logout`, `pont-redirect`) is cancelled with `event.preventDefault()` when you handle it
  yourself.
- Never call `Auth.configure()` yourself: `<pont-provider>` configures the SDK it is given.
- Production needs the `/__pontive` forwarding on the host (auth proxy recipes), or a custom auth
  domain.
- Calling your own API from the SPA with a token for it is not documented yet; do not invent it.
- `get_integration_guide({ framework: "vue" })` on the docs MCP server returns the quickstart.
