---
name: pontive-organizations-and-roles
description: Model customers as Pontive organizations with members, roles and permissions, in a b2b project or as each user's own organization in a b2c one; read org_id, roles and permissions from the token; switch the session's organization; choose what a b2b sign-up does about an organization; upgrade a b2c project to b2b; add custom claims with the app's access-token claims template; and ask the authorization API for object-level checks. Use when the user builds a B2B, B2C or multi-tenant app on Pontive, adds RBAC, role checks, permission checks, plan tiers, an organization switcher, member management or custom token claims, gets 409 tenancy_mode_b2c, or moves a B2C app to B2B.
---

# Organizations, roles and claims in Pontive

Read first: https://www.pontive.com/docs/guides/organizations-and-roles.md
API reference: https://www.pontive.com/docs/api-reference/management/organizations.md,
https://www.pontive.com/docs/api-reference/management/apps.md (the claims template),
https://www.pontive.com/docs/api-reference/authz/authzen.md

## The model

- A project's **tenancy mode** is `b2c` (the default) or `b2b`, chosen at creation. Both have
  organizations (`org_…`): the `org` type, with its `owner` and `admin` roles, is in every instance.
  - **`b2c`**: every user gets one organization of their own when they are created, on every path
    (hosted sign-up, a social first sign-in, `POST /v1/users`, an instance invitation, import, lazy
    migration). They are its only member and its `owner`; it is named "My space" unless the
    instance's `organization_name_template` says otherwise; it is deleted with them. Hosted pages
    and the elements show it as the user's space. Pontive prices none of them: B2C is priced by MAU.
  - **`b2b`**: organizations are your customers, with any number of members.
  - A `b2c` project is upgraded to `b2b` once, never back (below).
- Organizations are **flat**, each directly under the instance; the organization is the tenant.
- A **permission** is an action key (`invoice:approve`); a **role** is a set of permissions on a
  resource type. Built in: `root` (the instance; roles apply instance-wide) and `org` (one
  organization). Both seed `owner` and `admin`. Every organization keeps at least one `owner`.
- A session acts in **at most one organization**. In `b2c`, the user's own. In `b2b`, the one the
  app names (`organizationId` on the provider, `organization_id` on `/oauth2/authorize`,
  `?organization_id=` on the server login route), else the user's only one, else the one they last
  used in that app (if they still belong and the app admits it), else none. Users are never asked
  to pick at sign-in.

## The token

```json
{ "sub": "user_...", "org_id": "org_...", "roles": ["admin"], "permissions": ["invoice:approve", "invoice:read"] }
```

- `roles` is an **array of effective roles**. There is no single `role` claim: check for the role or,
  better, the permission you need.
- In `b2c` every user token carries `org_id`, the user's own organization, with the roles held
  there. Assign plan tiers as roles on that organization, beside `owner`. A connected app
  (CIMD or DCR) acts there too, whatever the connected apps' profile's `organizations` says.
- The one exception: a **suspended** organization (an admin's suspension, or billing's under
  `access_outcomes` `suspend`) drops from the token. A `b2c` user still signs in, with no `org_id`
  and `session.organization` `null`: handle it as a `b2b` session in no organization. To keep
  users in their space when they stop paying, leave billing settings' `access_outcomes` at
  `restrict` and `downgrade`, the defaults, not `suspend`.
- Without `org_id`, `roles` and `permissions` are those held on the instance root.
- Re-read on every refresh. A suspended organization grants nothing.
- Too large a set: `permissions`, then `roles`, are left out and named in `claims_overflow`. Checks
  on them then fail closed.

Read them: `session.organization` (`{ id, roles, permissions }`) from `pontive().auth()` in Next.js or
the server SDK; `Auth.getOrganization()` from `@pontive/oidc-client` in the browser; `orgId`,
`roles`, `permissions` on the resource server's `Principal` in an API.

## Switching organization

`<OrganizationSwitcher>` (React), `switchOrganizationPath("/api/auth", orgId, returnTo)` from
`@pontive/nextjs/server`, or `await Auth.switchOrganization("org_…")`. A switch to an
organization the user is not in is refused and leaves the session as it was. Reload data scoped to
the old organization (`useSession()` reports `organization-changed`). In `b2c` the switcher shows
the user's one organization under *Your space*, with nothing to switch to.

## B2C: what it refuses

Anything that would give an organization a second member or a user a second organization answers
**`409 tenancy_mode_b2c`** ("not available in a b2c project"):

- creating an organization (`POST /v1/organizations`, `POST /v1/me/organizations`) or importing
  organizations;
- adding a member, inviting into an organization or accepting such an invitation, invite links.
  Instance invitations work, and the invited user gets their own organization;
- leaving, transferring ownership, deleting an organization: it goes only with its user, whose
  deletion deletes it first;
- taking `owner` from the owner (other roles beside it are fine: tiers), and a non-empty
  `roles_on_join`;
- an organization's own groups, and granting a group anywhere but the instance root;
- custom resource types and turning the FGA capability on: no resources, no sharing between users,
  no agent scoped to one resource. Checks on `root` and `org` work, unmetered;
- organization-defined agents, and `org_access: selected` on an agent or an app;
- `sign_up_organization` and turning `allow_self_service_organization_creation` on;
- organization-scope webhook subscriptions.

Renaming it, its `external_id`, metadata, service accounts, its billing Customer and suspending it
work as for any organization.

## B2B: an organization at sign-up

`PATCH /v1/organizations/settings`
(https://www.pontive.com/docs/api-reference/management/organizations.md):

- `sign_up_organization`: what a self sign-up with no invitation does, by any method, a social
  first sign-in included. `none`: no organization; the user joins by invitation or creates one.
  `create`: one they own, with no screen. `ask`: the hosted `organization_name` screen asks its
  name first. Every invitation skips it, an instance invitation included. Users your backend
  creates (`POST /v1/users`, import, lazy migration) get none from it.
- Its default: `none` for a new instance on Free, whose 5-organization cap would refuse the
  sixth sign-up (over the cap a sign-up is `403 quota_exceeded`); `ask` on a paid plan; `create`
  for an upgraded project. It is decided once, when the instance is created, from the workspace's
  plan at that moment, and kept after, a plan change included: read it, and set it when it matters.
- `organization_name_template`: the name of an organization made at sign-up, from `{first_name}`,
  `{last_name}`, `{name}`, `{nickname}`, `{username}` or `{email}`, at most 200 characters;
  `null` gives "My space" in `b2c` and "My organization" in `b2b`.
- `allow_self_service_organization_creation` (off by default): on, a signed-in user creates an
  organization they own with `POST https://<auth-domain>/v1/me/organizations` `{ "name" }` and a
  me token (`pontive:me:manage`), or the switcher's *Create organization* (shown only then, with
  the me scopes requested); off, `403 self_service_organization_creation_disabled`.

## Upgrading B2C to B2B

Once and never back, by a workspace owner or admin: the project's settings in the dashboard;
`POST /v1/projects/{project_id}/upgrade/preview` then `POST /v1/projects/{project_id}/upgrade` with
the preview's `token` on the platform API
(https://www.pontive.com/docs/api-reference/platform/projects.md); the MCP tools
`preview_project_upgrade` then `upgrade_project`; or `platform.projects.previewUpgrade(id)` then
`platform.projects.upgrade(id, { token })` in `@pontive/server`.

- **Show the preview's `charges` to the user and get their go-ahead first.** From the upgrade the
  project pays the B2B uplift, prorated, and every active organization is metered, one per active
  user: for a large B2C app that is a large bill. The token lasts 15 minutes.
- Nothing is rewritten: organization ids, members, roles, installations, Customers, sessions and
  tokens stay. Each organization becomes ordinary and takes members, invitations, organization
  agents and, as the plan allows, custom resource types.
- It sets `sign_up_organization: create` and the connected apps' profile's `organizations: all`; new
  organizations are named "My organization" unless the template says otherwise.
- `409`: `preview_stale` (expired, or the figures moved: preview again), `organization_limit_exceeded`
  (on Free an instance holds more than 5 organizations, the preview's `organization_limit`: change
  plan first), `tenancy_mode_b2b` (already `b2b`). There is no downgrade. On Free, `503
  service_unavailable` in the seconds after an instance is created, before its region has reported
  how many organizations it holds: try again shortly.
- After it, deleting a user who is an organization's last owner is `409 last_owner`, every
  converted one-member organization included: delete the organization first.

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
- `PATCH /v1/apps/{app_id}` merges the template claim by claim: a claim it names is added or
  replaced, one it leaves out is kept, `null` removes one, and `"claims_template": null` clears it.
- Reserved claims (`sub`, `org_id`, `roles`, `permissions`, `scope`, `aud`, …) cannot be set; over
  3,072 bytes rendered fails the issuance. `private_metadata` is never readable.
- Preview without saving: `POST /v1/apps/{app_id}/claims-template/preview` with `user_id` and
  optional `organization_id`.
- Read them on the server from `session.claims` (`pontive().auth()` in Next.js or `@pontive/server`, 1.21+)
  or the resource server's `principal.claims`: every claim of the access token, as
  `Record<string, unknown>`, so check a value's type before using it. No need to decode the token.
- ID tokens are not affected. A token issued to an agent, one acting for a user included, does not carry your app's template.

## Object-level checks: the authorization API

The token is a snapshot of one organization. For a specific object, another organization, or a
change made seconds ago, ask AuthZEN on the request path:

```ts
import { createAuthorizationClient } from "@pontive/server/authorization";

const authz = createAuthorizationClient({
  managementUrl: "https://api.us.pontive.com",  // authz.us.pontive.com is derived from it
  issuer: process.env.PONTIVE_ISSUER!,
  credential: { clientId: "sa_...", clientSecret: process.env.PONTIVE_CLIENT_SECRET! }, // holds sys:authz:check
});
await authz.check(principal, "invoice:approve", { type: "org", id: "org_..." });
```

Raw: `POST https://authz.<region>.pontive.com/access/v1/evaluation` (`/evaluations` for up to 100).

## Managing them

Backend or AI client: the Pontive MCP server (`create_organization`, `add_organization_member`,
`create_role`, `create_permission`, `create_resource_type`) or the management API. In `b2c`,
`create_organization`, `add_organization_member` and `create_resource_type` answer
`tenancy_mode_b2c`. Customers' own admins inside the app: `<MemberManagement>` with the
`pontive:org:member:read`, `pontive:org:member:manage` and `pontive:org:member:invite` scopes
allowed and requested, and refresh tokens on. In `b2c` it shows the owner alone, with no invite
action.

## Rules

- Key tenant data by `org_id`, never by `sub`, in `b2c` too: the data then follows the user's
  organization through the upgrade (`pontive-supabase` for row-level security).
- Prefer permissions to role names in code: a role's permissions change without a deploy.
- Never decide a write on scopes alone; scopes are consent.
