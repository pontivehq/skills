---
name: pontive-vue
description: Add Pontive's sign-in and account web components to a Vue 3 app with @pontive/pontkit-vue and @pontive/oidc-client. Use when the user wants authentication or sign-in with Pontive in a Vue or Vite + Vue app. Pontive has no Vue quickstart yet, so this covers the binding and the dev proxy only.
---

# Pontive in a Vue 3 app

Pontive's UI is a set of web components (`pont-*`). Vue mounts them directly, so
`@pontive/pontkit-vue` has no wrapper components: it starts the CDN load and gives the element
types. What the React binding does for you, a Vue app does itself: **set the provider's SDK**.

Read: https://www.pontive.com/docs/sdk/bindings.md (the Vue section, the elements, their events),
https://www.pontive.com/docs/sdk/auth-proxy.md, and the React quickstart for the app settings and
the environment, which are the same: https://www.pontive.com/docs/quickstart/react.md

**Say plainly what is not documented:** there is no Vue quickstart, no Vue router guard, and no Vue
composables. Do not invent `usePontive()`-style APIs. `npx pontive init` does not scaffold Vue.

## Setup

```sh
npm install @pontive/pontkit-vue @pontive/oidc-client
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

createApp(App).use(PontKit).mount("#app"); // starts loading the web components from Pontive's CDN
```

(With the in-browser template compiler instead of SFCs, set
`app.config.compilerOptions.isCustomElement = isPontElement`, imported from `@pontive/pontkit-vue`.)

```vue title="src/App.vue"
<script setup lang="ts">
import { onMounted, ref } from "vue";
import { Auth } from "@pontive/oidc-client";

const appId = import.meta.env.VITE_PONTIVE_APP_ID;
const provider = ref<HTMLElement & { sdk?: unknown }>();
onMounted(() => {
  if (provider.value) provider.value.sdk = Auth; // the one thing Vue must do itself
});
</script>

<template>
  <pont-provider ref="provider" :app-id="appId" domain="/__pontive">
    <pont-account-menu />
    <!-- on your sign-in route: <pont-signin /> -->
  </pont-provider>
</template>
```

Environment, as in the React quickstart: `PONTIVE_AUTH_HOST` (read by `vite.config.ts` only, never
`VITE_`-prefixed) and `VITE_PONTIVE_APP_ID`. Register `http://localhost:5173` and each deployed URL
as the app's allowed origins.

## Rules

- No secret in a Vue app: the app id and auth domain are public; secret keys and client secrets
  live on a server only.
- Events are `pont-*` DOM events: listen with `@pont-…`; the payload is `event.detail`. A cancelable
  one (`pont-logout`, `pont-redirect`) is cancelled with `event.preventDefault()` when you handle it
  yourself; otherwise the element does its own default.
- The provider's other inputs (`signinUrl`, `scope`, `apiBaseUrl`, …) are listed in the bindings page;
  only `app-id` and `domain` are shown as Vue attributes there, so set the rest as element properties
  in `onMounted` beside `sdk` if the attribute form does not take.
- Never call `Auth.configure()` yourself: `<pont-provider>` configures the SDK it is given.
- Production needs the `/__pontive` forwarding on the host (auth proxy recipes), or a custom auth
  domain.
- If the docs MCP server is connected, `get_integration_guide({ framework: "vue" })` says the same,
  including which parts are undocumented.
