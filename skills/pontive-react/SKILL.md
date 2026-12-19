---
name: pontive-react
description: Add Pontive sign-in, protected routes and the account menu to a React single-page app built with Vite, using @pontive/react. Use when the user wants authentication or sign-in with Pontive in a React SPA, Vite app or React Router app (not Next.js or TanStack Start).
---

# Pontive in a React single-page app

Packages: `@pontive/react` (provider, hooks, components; it brings `@pontive/oidc-client`)
and, for the Vite dev-server proxy, `@pontive/pontkit-loader` as a dev dependency. Do not install
`@pontive/pontkit-core`. For Next.js use the `pontive-nextjs` skill instead.

Read before writing code:

- Quickstart: https://www.pontive.com/docs/quickstart/react.md
- The auth proxy, with Vercel, Netlify, Cloudflare, CloudFront, nginx and Caddy recipes: https://www.pontive.com/docs/sdk/auth-proxy.md
- Components, props and events: https://www.pontive.com/docs/sdk/bindings.md

No instance yet? `npx pontive@latest init` detects Vite + React, installs `@pontive/react` and
`@pontive/pontkit-loader`, adds `pontive()` from `@pontive/pontkit-loader/vite` to `vite.config.ts`
(the dev server proxies `/__pontive` to the issuer, and the browser gets the client id alone), wraps
`<App />` in `PontiveProvider` in `src/main.tsx`, replaces `src/App.tsx` when you agree (`--yes` for
an agent), and creates an unclaimed development instance (`pontive-start` skill). Its files read
`PONTIVE_ISSUER` and `PONTIVE_CLIENT_ID` from `.env.local`, not the `VITE_` variables below.

## Setup

```sh
npm install @pontive/react
npm install --save-dev @pontive/pontkit-loader
```

```ts title="vite.config.ts"
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { viteAuthProxy } from "@pontive/pontkit-loader/proxy";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return { plugins: [react()], server: { proxy: viteAuthProxy({ authHost: env.PONTIVE_AUTH_HOST }) } };
});
```

```sh title=".env.local"
PONTIVE_AUTH_HOST=acme-x7k2p9qa-dev.auth.us.pontive.dev   # not VITE_-prefixed: never bundled
VITE_PONTIVE_AUTH_DOMAIN=/__pontive
VITE_PONTIVE_APP_ID=app_...
VITE_PONTIVE_API_BASE_URL=https://api.us.pontive.com
```

```tsx title="src/App.tsx"
import { BrowserRouter, Route, Routes, useNavigate } from "react-router-dom";
import { AccountMenu, Authenticated, PontiveProvider, SignedIn, SignedOut, Signin, Signup } from "@pontive/react";

function Guarded({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  return <Authenticated onRedirect={(url) => navigate(url)}>{children}</Authenticated>;
}

export default function App() {
  return (
    <PontiveProvider
      domain={import.meta.env.VITE_PONTIVE_AUTH_DOMAIN}
      appId={import.meta.env.VITE_PONTIVE_APP_ID}
      apiBaseUrl={import.meta.env.VITE_PONTIVE_API_BASE_URL}
      signinUrl="/signin"
      signupUrl="/signup"
      signinRedirectUrl="/"
      scope="openid email profile offline_access pontive:me:read pontive:me:manage"
    >
      <BrowserRouter>
        <SignedOut><a href="/signin">Sign in</a></SignedOut>
        <SignedIn><AccountMenu /></SignedIn>
        <Routes>
          <Route path="/signin/*" element={<Signin />} />
          <Route path="/signup/*" element={<Signup />} />
          <Route path="/dashboard" element={<Guarded><p>Signed in only</p></Guarded>} />
        </Routes>
      </BrowserRouter>
    </PontiveProvider>
  );
}
```

## Rules

- The SPA has **no secret**: only the app id and the auth domain, both public. Never put a secret
  key or client secret in a `VITE_` variable.
- `/signin/*` and `/signup/*` end in `/*`: a flow moves through sub-paths.
- Register `http://localhost:5173` and every deployed URL as the app's **allowed origins**.
- Production needs the same `/__pontive` forwarding where the app is hosted (auth proxy recipes). A
  host that only serves files cannot forward: use a custom auth domain and set
  `VITE_PONTIVE_AUTH_DOMAIN` to it.
- `<AccountMenu>` needs `offline_access pontive:me:read pontive:me:manage` allowed on the app and
  refresh tokens on.
- Session in code: `useAuthState()` (`{ isAuthenticated, resolved }`) and `useSession()` (the last
  change, with `organizationId`). For `signOut()`, `getOrganization()`, `switchOrganization()` and
  `getCurrentSession()`, import `Auth` from `@pontive/oidc-client`, the instance the provider
  configured. **Never call `Auth.configure()` yourself**: pass callbacks in the provider's `config`.
- To call your own API with a token issued for it, give the provider `api={{ resource, scopes }}`
  (the API's identifier and the scopes to ask for) and send `useAccessToken()`'s token as
  `Authorization: Bearer` (`@pontive/react` 1.33.12+); `npx pontive@latest init --calls-api <framework>`
  writes it. The API side is the `pontive-protect-api` skill.

Run `npm run dev`, open `http://localhost:5173/signup`, sign up, and you land on `/` signed in.
