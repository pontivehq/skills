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

No instance yet? `npx pontive@latest init` in the app's directory writes the setup below and
creates an unclaimed development instance, with its keys in `.env.local` (`pontive-start` skill).
It replaces `src/App.tsx` only when you agree (`--yes` for an agent).

## Setup

The quickstart's, step for step:

```sh
npm install @pontive/react @pontive/pontkit-loader
```

```sh title=".env.local"
PONTIVE_ISSUER=https://acme-x7k2p9qa-dev.auth.us.pontive.dev
PONTIVE_CLIENT_ID=app_...
```

```ts title="vite.config.ts"
import { pontive } from "@pontive/pontkit-loader/vite";

export default defineConfig({ plugins: [react(), pontive()] });
```

`pontive()` proxies `/__pontive` to the issuer in `vite` and `vite preview`, and gives the browser
the client id alone, as `import.meta.env.PONTIVE_CLIENT_ID`: never the issuer, never a secret.

```tsx title="src/main.tsx"
import { PontiveProvider } from "@pontive/react";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PontiveProvider domain="/__pontive" appId={import.meta.env.PONTIVE_CLIENT_ID}>
      <App />
    </PontiveProvider>
  </StrictMode>,
);
```

`<Signin />` goes on `/login` and `<Signup />` on `/signup`, the provider's defaults; the rest sits
in `<Authenticated>`, which sends a signed-out visitor to `/login`. With React Router as the
app's router:

```tsx title="src/App.tsx"
import { BrowserRouter, Route, Routes, useNavigate } from "react-router";
import { AccountMenu, Authenticated, Signin, Signup } from "@pontive/react";

function Guarded({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  return <Authenticated onRedirect={(url) => navigate(url)}>{children}</Authenticated>;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login/*" element={<Signin />} />
        <Route path="/signup/*" element={<Signup />} />
        <Route path="*" element={<Guarded><AccountMenu /></Guarded>} />
      </Routes>
    </BrowserRouter>
  );
}
```

## Rules

- The SPA has **no secret**: only the app id and the auth domain, both public. Never put a secret
  key or client secret in a `VITE_` variable, or in the browser at all.
- `/login/*` and `/signup/*` end in `/*`: a flow moves through sub-paths.
- Register `http://localhost:5173` and every deployed URL as the app's **allowed origins**.
- Production needs the same `/__pontive` forwarding where the app is hosted (auth proxy recipes):
  `pontive()` is the dev server's. A host that only serves files cannot forward: use a custom auth
  domain and give the provider's `domain` its URL.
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
