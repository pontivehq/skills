---
name: pontive-organizations-and-roles
description: Model customers as Pontive organizations with members, roles and permissions; read org_id, roles and permissions from the token; switch the session's organization; add custom claims with the app's access-token claims template; and ask the authorization API for object-level checks. Use when the user builds a B2B or multi-tenant app on Pontive, adds RBAC, role checks, permission checks, an organization switcher, member management or custom token claims.
---

# Organizations, roles and claims in Pontive

Read first: https://www.pontive.com/docs/guides/organizations-and-roles.md
API reference: https://www.pontive.com/docs/api-reference/management/organizations.md,
https://www.pontive.com/docs/api-reference/management/apps.md (the claims template),
https://www.pontive.com/docs/api-reference/authz/authzen.md

## The model

- A project's **tenancy mode** is `b2b` or `b2c`, fixed at creation. Only `b2b` has organizations
  (`org_…`); a `b2c` token never has `org_id`.
- Organizations are **flat**, each directly under the instance; the organization is the tenant.
- A **permission** is an action key (`invoice:approve`); a **role** is a set of permissions on a
  resource type. Built in: `root` (the instance; roles apply instance-wide) and `org` (one
  organization). Both seed `owner` and `admin`. Every organization keeps at least one `owner`.
- A session acts in **at most one organization**: the one the app names (`organizationId` on the
  provider, `organization_id` on `/oauth2/authorize`, `?organization_id=` on the server login
  route), else the user's only one, else none. Users are never asked to pick at sign-in.

## The token

```json
{ "sub": "usr_...", "org_id": "org_...", "roles": ["admin"], "permissions": ["invoice:approve", "invoice:read"] }
```

- `roles` is an **array of effective roles**. There is no single `role` claim: check for the role or,
  better, the permission you need.
- Without `org_id`, `roles` and `permissions` are those held on the instance root.
- Re-read on every refresh. A suspended organization grants nothing.
- Too large a set: `permissions`, then `roles`, are left out and named in `claims_overflow`. Checks
  on them then fail closed.

Read them: `session.organization` (`{ id, roles, permissions }`) from `pontive().auth()` in Next.js or
the server SDK; `Auth.getOrganization()` from `@pontive/oidc-client` in the browser; `orgId`,
`roles`, `permissions` on the resource server's `Principal` in an API.

## Switching organization

`<OrganizationSwitcher>` (React), `switchOrganizationPath("/api/auth", orgId, returnTo)` from
`@pontive/pontkit-nextjs/server`, or `await Auth.switchOrganization("org_…")`. A switch to an
organization the user is not in is refused and leaves the session as it was. Reload data scoped to
the old organization (`useSession()` reports `organization-changed`).

## Custom claims: the access-token claims template

The app's `token_config.access_token.claims_template` (dashboard: the app's **Security** page,
*Access token claims*; or `PATCH /v1/apps/{app_id}`) is a JSON object added to every access token
the app issues. String values may hold `{{ expressions }}` over `user.*` (`id`, `email`,
`email_verified`, `external_id`, `metadata.<key>`, profile fields), `organization.*` (`id`, `name`,
`slug`, `external_id`, `metadata.<key>`) and `membership.*` (`roles`, `permissions`), with `||`
fallbacks and quoted literals:

```json
{ "tenant": "{{ organization.external_id || organization.id }}", "plan": "{{ user.metadata.plan || 'free' }}" }
```

- A value that is exactly one expression keeps its type; a null drops the key.
- Reserved claims (`sub`, `org_id`, `roles`, `permissions`, `scope`, `aud`, …) cannot be set; over
  3,072 bytes rendered fails the issuance. `private_metadata` is never readable.
- Preview without saving: `POST /v1/apps/{app_id}/claims-template/preview` with `user_id` and
  optional `organization_id`.
- Read them on the server from `session.claims` (`pontive().auth()` in Next.js or the server SDK, pontkit 1.21+)
  or the resource server's `principal.claims`: every claim of the access token, as
  `Record<string, unknown>`, so check a value's type before using it. No need to decode the token.
- ID tokens are not affected. A token issued to an agent, one acting for a user included, does not carry your app's template.

## Object-level checks: the authorization API

The token is a snapshot of one organization. For a specific object, another organization, or a
change made seconds ago, ask AuthZEN on the request path:

```ts
import { createAuthorizationClient } from "@pontive/pontkit-server/authorization";

const authz = createAuthorizationClient({
  managementUrl: "https://api.us.pontive.com",  // authz.us.pontive.com is derived from it
  issuer: process.env.PONTIVE_ISSUER!,
  credential: { clientId: "svc_...", clientSecret: process.env.PONTIVE_CLIENT_SECRET! }, // holds sys:authz:check
});
await authz.check(principal, "invoice:approve", { type: "org", id: "org_..." });
```

Raw: `POST https://authz.<region>.pontive.com/access/v1/evaluation` (`/evaluations` for up to 100).

## Managing them

Backend or AI client: the Pontive MCP server (`create_organization`, `add_organization_member`,
`create_role`, `create_permission`, `create_resource_type`) or the management API. Customers' own
admins inside the app: `<MemberManagement>` with the `pontive:org:member:read`,
`pontive:org:member:manage` and `pontive:org:member:invite` scopes allowed and requested, and
refresh tokens on.

## Rules

- Key tenant data by `org_id`, never by `sub` (`pontive-supabase` for row-level security).
- Prefer permissions to role names in code: a role's permissions change without a deploy.
- Never decide a write on scopes alone; scopes are consent.
