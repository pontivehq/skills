---
name: pontive-supabase
description: Use Pontive for sign-in, organizations and roles with Supabase for data - Supabase trusts Pontive's access tokens as a custom OIDC third-party auth issuer, supabase-js sends them with accessToken, and row-level security policies key every tenant row on the token's org_id, never on sub. Use when the user combines Pontive and Supabase, writes RLS policies for a Pontive app, or builds a Lovable app with Pontive and its own Supabase project.
---

# Pontive with Supabase

Read first, it has every policy and the caveats: https://www.pontive.com/docs/guides/supabase.md

## 1. Add `role: authenticated` to the app's access tokens

Supabase picks the Postgres role from the `role` claim; Pontive tokens carry `roles` (an array) and
no `role`, so without this every request runs as `anon`. Add it to the app's **access-token claims
template**:

```json
{ "role": "authenticated" }
```

Dashboard: app → **Security** → *Access token claims*, beside any claims already there. API:
`PATCH /v1/apps/{app_id}` with `{"token_config":{"access_token":{"claims_template":{"role":"authenticated"}}}}`,
which adds the claim and keeps the template's others and the app's other token settings. Preview
with `POST /v1/apps/{app_id}/claims-template/preview`.

## 2. Trust the issuer in Supabase

Supabase dashboard: Authentication → Sign In / Providers → Third-Party Auth → Add provider →
**Custom OIDC**, Issuer URL exactly the token's `iss` (`https://<auth-domain>`). One integration per
Pontive instance (a sandbox instance on a development Supabase project).

## 3. Send the Pontive token from supabase-js

```ts
import { createClient } from "@supabase/supabase-js";
import { Auth } from "@pontive/oidc-client";

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  accessToken: async () => Auth.getCurrentSession()?.access_token ?? null,
});
```

Next.js server: a client per request with `accessToken: async () => session?.accessToken ?? null`,
`session` from `pontive().auth()`. A client with `accessToken` throws on every `supabase.auth.*` call:
sign-in, sign-out and the profile are Pontive's.

## 4. RLS on the organization

```sql
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id text not null default (auth.jwt()->>'org_id'),   -- Pontive ids are text
  name text not null,
  created_by text not null default (auth.jwt()->>'sub')
);
create index projects_org_id_idx on public.projects (org_id);
alter table public.projects enable row level security;

create policy "Members read their organization's projects" on public.projects
  for select to authenticated using (org_id = (select auth.jwt()->>'org_id'));

create policy "project:write creates projects" on public.projects
  for insert to authenticated with check (
    org_id = (select auth.jwt()->>'org_id') and (select auth.jwt()->'permissions') ? 'project:write');

-- Only tokens Pontive issued to this app (Supabase Auth cannot be turned off):
create policy "Only this app's Pontive tokens" on public.projects as restrictive for all to authenticated
  using ((select auth.jwt()->>'iss') = 'https://<auth-domain>' and (select auth.jwt()->>'client_id') = 'app_...');
```

## Rules

- **Tenant rows key on `org_id`, never `sub`.** A `sub` policy splits an organization's data per
  member and lets a user's rows follow them into every organization. In a `b2c` project too: every
  user's token carries their own organization, so `org_id` keys their data and keeps it theirs
  after an upgrade to `b2b`. `sub` is right only for what follows the person everywhere, such as
  their profile. A suspended organization drops `org_id` from the token, so its rows read as none.
- **Never `auth.uid()`**: it casts `sub` to `uuid`, and `user_…` is not one. Compare
  `auth.jwt()->>'sub'` with a `text` column (Storage's `owner_id` too).
- Wrap `auth.jwt()` in `(select …)`. Test `permissions` with `?`, and prefer permissions to role names.
- Keep `as restrictive` on the issuer policy, or it would grant instead of narrow.
- After an organization switch, reload data and resubscribe Realtime topics (`org:<org_id>`).
- Entitlements are not in the token: check them from an Edge Function or server with
  `POST https://authz.<region>.pontive.com/v1/entitlements/check` and a secret key held there.
- Local Supabase (CLI) has no custom OIDC provider: test on a hosted project. Retry a `401` after a
  signing-key rotation rather than signing the user out.
- Lovable: connect your own Supabase project for organization-scoped RLS. Lovable Cloud can only use
  Pontive as an OIDC sign-in method, and its tokens carry none of Pontive's claims.
