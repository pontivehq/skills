---
name: pontive-migrate
description: Migrate users, password hashes, TOTP, social sign-ins and organizations into Pontive from Auth0, Clerk, Supabase Auth, Firebase Auth, Amazon Cognito or NextAuth.js (Auth.js), with the `pontive migrate` CLI or the import API (POST /v1/users/import, POST /v1/organizations/import, /v1/user-imports), dry run first, then switch the app's code. Passwords that cannot be exported move at each user's first sign-in through lazy migration on the migration source, checked by Cognito, Auth0 or the customer's own signed HTTP endpoint, so nobody resets. Use when the user wants to move an app's authentication or user base to Pontive from another provider, import users or password hashes, set up lazy password migration, or undo an import.
---

# Migrate to Pontive

Two halves: **move the users** (this skill), then **switch the app** to the Pontive SDK (`pontive-nextjs`,
`pontive-react`, `pontive-express`, `pontive-protect-api`).

Guides, one per provider with the SDK swap and cutover: https://www.pontive.com/docs/guides/migrate.md,
then `…/docs/guides/migrate/<auth0|clerk|firebase|supabase|cognito|nextauth>.md`; the lazy
migration HTTP verifier's contract is https://www.pontive.com/docs/guides/migrate/http-verifier.md.
API reference:
https://www.pontive.com/docs/api-reference/management/user-imports.md and
https://www.pontive.com/docs/api-reference/management/migration-sources.md. The CLI's full manual is
its README: `npx pontive@latest migrate --help`, or https://www.npmjs.com/package/pontive.

## What carries over

- Users keyed by the old provider's id: `legacy_subject` (always) and `external_id` (by default), so
  an app database keyed by the old id keeps working. Matching is by those, **never by email**.
- Password hashes: `bcrypt`, `argon2`, `scrypt`, `firebase_scrypt`, `pbkdf2`, `django`, `werkzeug`,
  `aspnet_identity`, `wordpress`, `ldap`, `digest`. Each is re-hashed at the user's first sign-in;
  one that breaks the password policy forces a change unless the run allows it.
- TOTP secrets and recovery codes (with `--totp-app app_…`), Google, GitHub, Apple and OIDC
  identities (with `--identity-connection google=app_…:google`); without those, users re-enroll or
  re-link by verified email at first sign-in. Microsoft and Entra identities are left out.
- Organizations with members and roles, after their users. A new organization needs an `owner`:
  map source roles with `--role-map source_role=pontive_role,…` (e.g. Clerk
  `org:admin=owner,org:member=member`); roles other than `owner` and `admin` must exist on the
  `org` type first. A member holding an unmapped role is left out (`role_not_mapped`).
- The project's tenancy mode decides what users get. In `b2c` every imported user, by import or at
  a lazy sign-in, gets their own organization, deleted with them by a revert, and organizations
  are refused (`409 tenancy_mode_b2c`): a source with team organizations goes into a `b2b`
  instance. In `b2b` imported users get no organization from `sign_up_organization`; the import's
  organizations place them.
- Root roles, the user's roles on the instance outside any organization: a user line's `root_roles`
  (Cognito's groups are exported there). The same `--role-map` maps them, and the import grants
  them with the user in the same batch (`pontive` 1.22+; the key needs `sys:root:grant`); the roles
  must exist on the `root` type first (`POST /v1/authz/resource-types/root/roles`). A user holding
  an unmapped one gets none of them (`role_not_mapped`) but is still imported; `owner` is never
  granted this way (`owner_requires_transfer`), nor any role to a deactivated user
  (`user_not_active`). Without the CLI, `import_users` takes the same `root_roles`.
- Users without an email are left out: Pontive requires one.

## With the CLI (preferred)

`pontive` 1.21+ on npm. Credentials come from the environment, never flags:
`PONTIVE_SECRET_KEY` (a **sandbox** instance's `pontive_sk_sandbox_…` first) plus the provider's own.

```sh
export PONTIVE_SECRET_KEY=pontive_sk_sandbox_us_...
npx pontive@latest migrate source create --name "Auth0 production" --type auth0   # -> msrc_...
npx pontive@latest migrate export auth0 --hashes hashes.ndjson                    # -> pontive-users.ndjson (mode 0600)
npx pontive@latest migrate import pontive-users.ndjson --source msrc_...          # DRY RUN: read the report
npx pontive@latest migrate import pontive-users.ndjson --source msrc_... --apply --yes --delete-after
npx pontive@latest migrate records uimp_... --outcome failed
npx pontive@latest migrate revert uimp_... --apply --yes                          # undo
```

In an agent the CLI is in agent mode (`CLAUDECODE`, `CURSOR_AGENT`, `CODEX_SANDBOX`, `GEMINI_CLI`,
`CI`, or `--json`): one JSON object on stdout, no prompts, and `--apply` needs `--yes`. **Run the dry
run, show the user its report, and apply only when they agree.** Imports are resumable
(`.pontive-import-state.json`) and idempotent.

| Provider | `export` reads | Environment | Passwords | Organizations |
| --- | --- | --- | --- | --- |
| `auth0` | Management API export job, organizations, members, roles | `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` | bcrypt from Auth0 support's hash export, `--hashes <file>`; without it, lazy migration, below | yes |
| `clerk` | Backend API | `CLERK_SECRET_KEY` | dashboard CSV export, `--csv <file>` (TOTP too) | yes |
| `supabase` | `auth.users`, `auth.identities`, `auth.mfa_factors` | `SUPABASE_DB_URL`; run with `npx -p pontive -p pg pontive …` | bcrypt, TOTP | no |
| `firebase` | Admin SDK `listUsers` | `GOOGLE_APPLICATION_CREDENTIALS`; `-p firebase-admin` | Firebase scrypt: put the project's hash parameters on the source (`--salt-separator --rounds --mem-cost`, `FIREBASE_SIGNER_KEY`) and check one with `source validate` | no |
| `cognito` | `ListUsers`; groups as root roles (`root_roles`, mapped with `--role-map`) and `metadata.cognito_groups` | AWS credentials, `--user-pool-id`; `-p @aws-sdk/client-cognito-identity-provider` | **none**: Cognito exports no hashes. Turn on lazy migration on the source, below; without it users reset by email | no: groups are pool-wide |

Never commit the export, print a hash or TOTP secret, or keep the file after import.

## Lazy migration: passwords without a hash

When hashes cannot be exported (Cognito never; Auth0 only by support ticket, never on Free) or the
user prefers not to, import the profiles anyway and turn on `lazy_migration` on the **migration
source**: at each user's first password sign-in Pontive asks the old system once, and on `valid`
hashes the password natively. Nobody resets. Guide: https://www.pontive.com/docs/guides/migrate.md
section *Lazy migration*. The CLI does not configure it: use the dashboard, *Users → Migration →
Sources*, or `PATCH /authn/migration-sources/{id}` with `sys:migration:manage`.

```json
{ "lazy_migration": { "enabled": true, "mode": "imported_users",
    "verifier": { "type": "http", "url": "https://legacy.acme.com/pontive/verify" },
    "max_requests_per_second": 20 } }
```

- **Mode.** `imported_users`, the default and the one to recommend: only users imported through the
  source with no password or hash, `password_status: pending_migration`. `all_users` also asks for
  an identifier no Pontive user has and creates the user from the answer; opt-in, one source per
  instance, limited to 5 failed checks per identifier and 20 per IP per 15 minutes, leaks by timing
  whether an address is in Pontive, and a compromised verifier could create accounts. Recommend it
  only when profiles cannot be exported first.
- **Verifier.** `cognito`: `region`, `user_pool_id`, `client_id`, `client_secret`; an app client for
  Pontive with a secret, `EnablePropagateAdditionalUserContextData` on and `ALLOW_USER_PASSWORD_AUTH`.
  `auth0`: `domain`, `connection`, `client_id`, `client_secret`; a Regular Web Application with a
  secret, the Password grant on, the database connection enabled for it, and **Trust Token Endpoint
  IP Header** on, which validate cannot detect, so tell the user to check it. `http`: `url`, https and
  a hostname; for Okta, WorkOS, Stytch or the app's own database.
- **HTTP verifier contract.** Pontive POSTs `{ type: "password.verify", id, instance_id,
  migration_source_id, identifier: { type, value }, legacy_subject?, password, ip_address,
  user_agent }` signed with Standard Webhooks headers under the source's `whsec_` secret. The endpoint
  verifies with a Standard Webhooks library and answers `200 { result: "valid" | "invalid" |
  "unknown_user", mfa_required?, user: { legacy_subject, … } }`; `user.legacy_subject` must equal the
  request's. A signed `{ type: "check" }` from validate expects `200 { "result": "ok" }`. The
  secret is answered **once**, as `signing_secret`, by the create or `PATCH` that made the verifier
  `http`, and by `POST /authn/migration-sources/{id}/rotate-secret` `{ expire_previous_in }` (0 to
  604800 s, default 86400; both secrets sign during the overlap). Show it to the user to store;
  never write it to a file or log. The endpoint must never log the body.
- **Window and rate.** `accept_until` defaults to 90 days after enabling, at most 365 days ahead
  (`accept_until_too_far`). `PATCH` replaces `lazy_migration` whole, so resend everything else, but
  an omitted `accept_until` keeps the stored date, an extension included; the 90-day default applies
  only when first enabled or re-added after `lazy_migration: null`. An omitted `client_secret` is
  kept while the type stays, a string replaces it, `null` removes it (Cognito only; Auth0 answers
  `422 migration_source_client_secret_required`). `max_requests_per_second` 1 to 200, default 20:
  keep it below the old system's limit.
- **Check and watch.** `POST /authn/migration-sources/{id}/validate` probes the verifier without a
  password. The source's `pending_users`, and `GET /users?password_status=pending_migration`, show
  who is left; a source with pending users cannot be deleted (`migration_source_in_use`).
- **What users see.** A password the old system confirms but with a second factor asked moves, and
  the sign-in waits for a code emailed to the verified address, then offers MFA enrollment; with no
  verified email nothing moves and the sign-in answers `password_reset_required`. A verifier that is
  down, failing or over its rate answers `sign_in_unavailable`, never a wrong password. After the
  window, pending users reset with Forgot password. Keep the old system's password check up until
  the window closes.

## NextAuth.js (Auth.js): no exporter, write the file

`pontive migrate` has no NextAuth exporter; migration source type `nextauth` exists. Read the app's
own adapter tables and write `pontive-users/v1` NDJSON, one user per line:

```json
{"format":"pontive-users/v1","source_type":"nextauth"}
{"kind":"user","legacy_subject":"<users.id>","external_id":"<users.id>","email":"jane@acme.com","email_verified":true,"name":"Jane","external_identities":[{"connection_type":"github","provider_user_id":"<accounts.providerAccountId>"}]}
```

The guide https://www.pontive.com/docs/guides/migrate/nextauth.md has the one `psql` query that
writes this file from the adapter's tables (`users`/`accounts`; Prisma `"User"`/`"Account"`; Drizzle
`"user"`/`"account"`).

- OAuth accounts (`accounts.provider` `google`, `github`, `apple`, or another OIDC provider as
  `oidc`) become `external_identities`; pass `--identity-connection` for each type on import.
- A Credentials provider's own hash goes in `password_hash`, e.g.
  `{"hasher":"bcrypt","value":"$2b$10$…"}` for bcrypt. Ask the user which algorithm their code used;
  never guess.
- Then `migrate source create --type nextauth` and `migrate import` as above. Replacing NextAuth in
  the app: `pontive-nextjs`. Keeping NextAuth with Pontive as its provider instead:
  https://www.pontive.com/docs/sdk/nextauth.md

## Without the CLI: the API

Management API with the instance's secret key, `Authorization: Bearer $PONTIVE_SECRET_KEY`, as the
CLI uses it (a user token needs `sys:migration:manage`, which only the instance's owners and admins
hold). Base `https://api.<region>.pontive.com/v1`.

1. `POST /authn/migration-sources` `{ "name", "source_type", "hash_config"? }` → `msrc_…`
2. `POST /user-imports` `{ "name", "migration_source_id", "options": { "on_existing": "skip", "identity_connections": [...], "totp_app_ids": [...], "emit_events": true } }` → `uimp_…`
3. `POST /users/import` `{ "user_import_id", "dry_run": true, "users": [ …at most 100… ] }`; read
   each row's result, then resend with `"dry_run": false`. **`dry_run` defaults to true.**
4. `POST /organizations/import`, the same way: at most 100 organizations and 1,000 members a batch,
   members by `legacy_subject`, `user_external_id` or `user_id`.
5. `GET /user-imports/{id}/records?outcome=failed`; undo with `POST /user-imports/{id}/revert`.

## Rules

- Import into a sandbox instance first and sign in as a migrated user before touching production.
- A run's options are fixed when it is created, which the first dry run does: changing a flag
  before anything is applied makes the CLI start a new run; after a batch is applied it is refused.
- Every imported user fires `user.created` unless the run turns events off (`--no-events`):
  warn the user if webhooks send welcome emails.
- Not covered here: Lovable Cloud, Replit Auth, Better Auth (no exporter; write the NDJSON yourself
  if their data is reachable, or use the HTTP verifier), and session carry-over (not built).
