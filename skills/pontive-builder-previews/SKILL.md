---
name: pontive-builder-previews
description: Make Pontive sign-in work in app-builder and preview deployments - Lovable, v0, Vercel preview URLs, Replit, Bolt and CodeSandbox - with the app's builder_previews presets and the auth domain's hosted preview callback, or a development-only wildcard redirect URI under a host you own, plus popup sign-in inside the preview iframe. Use when sign-in fails in a builder preview, the preview URL changes per draft or branch, a redirect URI is not registered for a preview host, or the user asks about wildcard redirect URIs.
---

# Pontive sign-in in app-builder previews

Two things break in a preview: its **host changes** per draft, branch or reopen, so an exact
redirect URI stops matching; and it runs **inside an iframe** on the builder's site, where identity
providers refuse to render and cookies are third-party. Pontive handles both, **on development
instances only**. Production keeps exact redirect URIs on your own domain.

App fields: https://www.pontive.com/docs/api-reference/management/apps.md (`builder_previews`,
`redirect_uris`). There is no previews guide page yet; the rules below are the shipped behaviour.

## Option 1: turn on the builder (the builder's own host)

On a development instance's first-party app, set `builder_previews` to the builders in use, in the
app's **Builder previews** card in the dashboard or with `PATCH /v1/apps/{app_id}`:

```json
{ "builder_previews": ["lovable"] }
```

| Preset | Preview hosts it admits |
| --- | --- |
| `lovable` | `*.lovableproject.com`, `*.lovable.app`, `*.lovable.dev` |
| `v0` | `*.vusercontent.net`, `*.lite.vusercontent.net`, `*.v0.app`, `*.v0.dev` |
| `vercel` | `*.vercel.app` |
| `replit` | `*.replit.dev`, `*.*.replit.dev`, `*.replit.app` |
| `bolt` | `*.bolt.host`, `*.webcontainer-api.io`, `*.local-credentialless.webcontainer-api.io`, `*.local-corp.webcontainer-api.io` |
| `codesandbox` | `*.csb.app` |

Nothing else to register. On such a host the SDKs (`@pontive/oidc-client` 1.11+, `@pontive/pontkit-server`
1.17+) sign in through the hosted preview callback
`https://<auth-domain>/oauth2/preview-callback?origin=<preview origin>`, which hands the response
back to the page by `postMessage`; embedded sign-in, CORS, `/v1/me` and logout admit the preview
origin too. Tell the developer what it trusts: **every page on that builder's hosts**, so enable only
the builders they use, only while building. A production instance refuses it:
`422 builder_previews_not_allowed`.

## Option 2: a wildcard redirect URI under a host you own

Development instances accept `https://*.preview.example.com/callback`:

- `*` is the whole **leftmost** label and matches exactly one label: `pr-42.preview.example.com`
  matches, `a.b.preview.example.com` and `preview.example.com` do not.
- `https` only; port, path and query exact; no partial labels (`myapp-*.vercel.app`).
- Never on a shared host: `*.vercel.app`, `*.lovable.app`, `*.lovableproject.com`, `*.replit.dev`,
  `*.vusercontent.net`, `*.netlify.app` are refused (`422 field_invalid_format`).
  `*.myproject.vercel.app` is fine.
- A production instance refuses any wildcard (`422 redirect_uri_wildcard_not_allowed`).
- Not for post-logout redirect URIs, and never for third-party (CIMD, DCR) clients.

## Inside the preview iframe

- `@pontive/oidc-client` opens provider steps in a **popup** when framed or on a builder host
  (`popup: "auto" | "always" | "never"`, passed through the provider's `config`, never by calling
  `Auth.configure()`). Ask the user to allow pop-ups for the builder's site.
- Server sessions (`@pontive/pontkit-server`): on a preview host the login route uses the hosted
  callback (`previewCallback: "auto"`) and answers a **Sign in** button that opens the popup; or call
  `openSignInPopup("/api/auth/login?popup=1")` from `@pontive/oidc-client`. Its own cookies become
  `SameSite=None; Secure` there (`iframeSafe: "auto"`).
- Safari, and Firefox with Total Cookie Protection, withhold cookies in the frame whatever they say:
  open the preview in its own tab and sign in there. In a preview, call the auth domain directly
  rather than through a `/__pontive` proxy.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `redirect_uri is not registered for this app` | The preview moved; or the wildcard is a label short |
| The page says the hosted preview callback is not admitted | The builder is not enabled, or the instance is production |
| Popup blocked | Allow pop-ups for the builder |
| Signed in in the popup, not in the preview | Third-party cookies blocked: open the preview in its own tab |

Going live: a production instance, its own app, exact redirect URIs on your domain. The
development app keeps its presets and wildcards.
