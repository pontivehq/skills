---
name: pontive-agents-and-delegation
description: Give an AI agent its own identity in Pontive and let it act for a user - define the agent, install it in organizations with roles, authenticate it with client credentials, delegate a user's authority to it and exchange for a delegated token (RFC 8693), handle delegated tokens safely in APIs and MCP servers, and require a person's approval before an agent acts (approval rules, approval_required answers, approval_permissions, CIBA), and attribute and cap an agent's billed usage (fromToken, actor limits). Use when the user builds an AI agent, assistant, background worker or MCP client that calls APIs as itself or on behalf of users with Pontive, asks about agent identity, delegation, on-behalf-of or the act claim, wants a human to approve an agent's action such as a payment or a delete, or wants to cap an agent's spend.
---

# Agents and delegation in Pontive

An **agent** (`agt_…`) is its own principal: defined by the instance (`owner_type: root`) or by one
organization (`org`), installed where it works with roles, and authenticated with its own
credential. **Delegation** lets it act *for a user*: the token's `sub` is the user, `act.sub` the
agent, and every check answers for what **both** may do.

Read: https://www.pontive.com/docs/api-reference/management/agents.md,
https://www.pontive.com/docs/api-reference/management/delegations.md,
https://www.pontive.com/docs/guides/protect-an-api.md (*Delegated calls from agents*),
https://www.pontive.com/docs/sdk/permission-aware-rag.md,
https://www.pontive.com/docs/guides/agent-approvals.md,
https://www.pontive.com/docs/guides/attribute-usage.md

There is no agents guide page yet: build from the API reference and the steps below. The agent
side is plain OAuth, plus one SDK helper for asking a person first (CIBA, section 5); do not invent
others.

## 1. Define and install the agent

With the Pontive MCP server (`https://mcp.pontive.com/mcp`) or the management API:

| Step | MCP tool | API |
| --- | --- | --- |
| Define it: `name`, `owner_type`, `requested_roles`, `token_ttl` (60–3600 s, default 900) | `create_agent` | `POST /v1/agents` |
| Offer an instance agent to organizations (`org_access: all` or `selected`) | `add_agent_organizations` | `POST /v1/agents/{agent_id}/organizations` |
| Install it where it works, with `roles` (`delegated_only: true` lends them only to delegations) | `install_organization_agent`, `install_root_agent`, `install_resource_agent` | `POST /v1/organizations/{organization}/agent-installations` |
| Give it API access: a client grant on each registered API (replaces the API's grants: list them first) | `list_api_clients`, `set_api_clients` | registered APIs |

**In a `b2c` project** each user's own organization is where an agent acts for them. Define it at
the instance, offer it to all organizations (`org_access: all`) and set `auto_install: true`: it is
installed in each user's organization when they are created, and, turned on later, in every
existing one in the background. An organization-defined agent and `org_access: selected` answer
`409 tenancy_mode_b2c`. The grant names the user's organization (the token's `org_id`); there are
no resources to install on. After an upgrade to `b2b` the installations stay where they are.

**Credentials are never minted by an MCP tool.** Create the agent's client secret in the dashboard
(or `POST /v1/agents/{agent_id}/client-secrets` from a trusted backend), or use a public key
(`private_key_jwt`) or a federated credential, so no secret passes through a model.

## 2. The agent acting as itself

```sh
curl -s -u "agt_...:$AGENT_CLIENT_SECRET" \
  -d grant_type=client_credentials -d resource=https://api.acme.com -d scope="files:read" \
  "https://<auth-domain>/oauth2/token"
```

`agent_instance` (optional) names the running copy; it is recorded on the token and in audit.

## 3. The agent acting for a user

1. The instance allows it: `agent_delegation_enabled` is **off by default**
   (`PATCH /v1/apps/settings`, https://www.pontive.com/docs/api-reference/management/third-party-clients.md).
2. A **delegation grant** from your backend, never from the agent: `POST /v1/delegations` with
   `user_id`, `agent_id`, `organization_id` (omit for the instance root, which needs a root
   installation), `scopes` (within the agent's client grants) and optional `expires_at`. The user
   must be a member and the agent installed there. Users see and revoke it among their authorized
   apps.
3. The agent exchanges, authenticating as at `client_credentials`:

```sh
curl -s -u "agt_...:$AGENT_CLIENT_SECRET" \
  -d grant_type=urn:ietf:params:oauth:grant-type:token-exchange \
  -d subject_token="$USER_ACCESS_TOKEN" \
  -d subject_token_type=urn:ietf:params:oauth:token-type:access_token \
  -d resource=https://api.acme.com -d scope="files:read" \
  "https://<auth-domain>/oauth2/token"
# With no user present: subject_token=dlg_... and
# subject_token_type=urn:pontive:params:oauth:token-type:delegation-grant
```

The token lasts at most 15 minutes, has **no refresh token**, is live only while the grant is,
and carries no app claims template. One hop only: a token that already has `act` cannot be
exchanged, and there is no `actor_token`. `resource` is required.

## 4. Receiving delegated tokens (your API or MCP server)

```ts
const caller = await rs.requireBearer({ scopes: ["files:read"] })(request);
if (caller instanceof Response) return caller;
if (caller.isDelegated) {
  // caller.sub is the user, caller.actor.sub the agent. Never act with the user's full authority.
  await authz.check(caller, "doc:read", { type: "doc", id }); // checks by token: user ∩ agent
}
```

`authz` is `createAuthorizationClient` from `@pontive/server/authorization` (credential
holding `sys:authz:check`). Use `checkBatch`, `listAccessible` and `filterAccessible` the same way.

## 5. Approvals: a person in the loop

A customer can require a person's approval before a **registered agent** (`agt_…`, delegated or
acting as itself) or a **third-party client** (self-registered by CIMD or DCR, always acting for the
signed-in user) does an action: a permission (`invoice_pay` on an invoice), or an API
scope and through it an MCP tool (`pontive-protect-mcp-server` for tools). Users and first-party
apps never wait. The check then answers **approval required** with a link; the approver signs in
on Pontive's page and approves once or for a window, and the caller's retry is allowed.

Read first: https://www.pontive.com/docs/guides/agent-approvals.md (rules, permission gates, tool
gates, CIBA, the default app). Each SDK's API in full:
https://www.npmjs.com/package/@pontive/server (*Agent approvals*),
https://github.com/pontivehq/pontive-python#agent-approvals,
https://github.com/pontivehq/pontive-go#approvals.

**The rule.** `create_approval_rule` (Pontive MCP server), `POST /v1/approval-rules`, or the
dashboard's *Agents → Approval rules* (third-party clients' rules: *Apps → Third-party clients*).
Each rule has one target, `callers`: `third_party_clients` (the whole group; one is never named,
since its identity is self-asserted), `all_agents`, or `agents` with `agent_ids` (1 to 20). An agent
target's `acting` is `for_user`, `as_self` or both, by default every way the approver can serve:

```json
{
  "action": { "type": "permission", "resource_type": "invoice", "permission": "invoice_pay" },
  "callers": "all_agents",
  "approver": { "type": "permission", "permission": "invoice_approve", "on": "resource", "exclude_user": true },
  "max_window_seconds": 900
}
```

`approver` `{ "type": "user" }` is the user acted for (it cannot serve `as_self`: an agent acting as
itself has no user); a permission approver is anyone holding it on the resource or organization.
Rules are instance (`/v1/approval-rules`) or organization (`create_organization_approval_rule`,
`/v1/organizations/{organization}/approval-rules`). **A rule for one agent** is an organization rule
naming it (an agent the organization defines or has installed), or an instance rule for an agent
installed at the root; there are no installation rules. Rules only add: when several match, each
needs its approval, and a rule naming an agent adds to the one for every agent. Per action and
level owner, one `third_party_clients` rule, one `all_agents` rule, and an agent named in one
`agents` rule (`409 approval_rule_conflict` otherwise). `GET …/approval-rules?agent_id=agt_…` lists
the rules reaching an agent (`include_organizations=true` on the instance's list adds every
organization's). `sys:` permissions cannot be gated.

**Your API: gate a permission.** For a gated caller, a gated root or organization permission
leaves the token's `permissions` claim for `approval_permissions`, so code reading `permissions`
itself fails closed. The SDK's permission helpers make the **action check** for it, and only an
action check creates or spends a request: plain checks, batches and listings never do (listing rows
carry `approval_required: true`). Make it right before acting; a spent approval stays spent.

```ts
import { requirePermission } from "@pontive/server/resource-server/express";
import { approvalDigest, ApprovalRequiredError } from "@pontive/server/authorization";

const rs = createResourceServer({ issuer, resource: "https://api.acme.com",
  approvals: { credential: process.env.PONTIVE_SECRET_KEY! } }); // without it: approval_unavailable

// A root or organization permission, from the token: no network call unless it needs approval
app.post("/payouts", express.json(), requirePermission(rs, "payouts_send", {
  summary: (req) => `Send a payout of ${req.body.amount}`, details: (req) => req.body,
}), sendPayout);

// A permission on a resource: the action check
try {
  const ok = await authz.check(caller, "invoice_pay", { type: "invoice", id }, {
    approval: { summary: `Pay invoice ${id}`, detailsDigest: await approvalDigest(body) },
  });
  if (!ok) return new Response("forbidden", { status: 403 });
} catch (err) {
  // 403 { error: { code: "approval_required", approval_request_id, approval_url, retry_after } }
  if (err instanceof ApprovalRequiredError) return err.toResponse();
  throw err;
}
```

Python: `require_bearer(rs, permissions=[...])`, and `authz.check(..., approval=ApprovalContext(summary=...,
details_digest=details_digest(body)))` raising `ApprovalRequiredError` (`err.body()`, `err.headers()`).
Go: `BearerOptions.Permissions`, and `az.Check(..., authz.CheckOptions{Approval: &approval.Context{...}})`
returning an `*authz.ApprovalRequiredError` (`ar.WriteResponse(w)`). A check by a bare user subject
is never gated: check third-party clients' calls by token, as the action check does.

**The agent: on `approval_required`.** Show the user `approval_url` (it is also emailed to the
approvers), wait `retry_after` seconds, and retry **the same call with the same arguments**: Pontive
finds the request by caller, user, organization, action, resource and the arguments' digest, and a
retry while pending makes no second request. `approval_denied`: stop unless the user asks again.
`approval_expired`: a retry asks again. `approval_queue_full` and `approval_rate_limited`: no
request was made; wait. An agent never approves: only a signed-in user decides, never a token
acting for one.

**Asking first (CIBA, poll mode).** An agent acting for a user, with a live delegation grant from
them, can ask before acting and get a token once approved. No rule needs to match.

```ts
import { requestApproval } from "@pontive/server";

const { access_token } = await requestApproval({
  issuer, clientId: "agt_…", clientSecret, loginHint: "user_…", // or loginHintToken: <the user's token>
  organizationId: "org_…",
  action: { type: "permission", resourceType: "invoice", permission: "invoice_pay" },
  resource: { type: "invoice", id: "res_inv42" },
  summary: "Pay invoice INV-0042, $2,500.00 to Globex", details: invoice,
  tokenResource: "https://api.acme.com",
});
```

It posts `/oauth2/bc-authorize`, then polls the token endpoint (`authorization_pending`,
`slow_down`); a denial or expiry throws `ApprovalDeniedError`. Python: `CibaClient(...).request_approval(...)`;
Go: `approval.NewCIBA(...)` then `RequestApproval`. The token is delegated (at most 15 minutes, no
refresh token, `authorization_details` naming the request); the approval is spent when the API's
action check sees it, not by holding the token, so call the API within five minutes. A backend can
listen for `approval_request.approved` (webhooks) instead of polling.

**Approvers who are signed out** sign in on the hosted page through the instance's **default app**
(the first first-party app created; *Make default* on the dashboard's Apps page or
`make_default_app` moves it). With none, a signed-out approver is told the instance has none.

## 6. Billing an agent's usage, and capping it

A resource server that bills usage records **who used** from the token it verified, with a secret key
holding the **`usage_consume`** role:

```ts
await pontive.usage.fromToken(principal).track({ transactionId: requestId, eventType: "llm_completion" });
const d = await pontive.entitlements.fromToken(principal).consume({ feature: "ai_credits", quantity: 12, transactionId: requestId });
if (d.reason === "actor_limit_reached") return overLimit(d.limit); // the actor limit that refused
```

A delegated token is recorded as `actor` the agent (with its `agent_instance`) `on_behalf_of` the
user; an agent's own token as the agent alone, and it has no organization, so pass the Customer:
`fromToken(principal, { customerId })`. Python `from_token`, Go `FromToken`.

**Actor limits** cap an agent's usage of a metered feature per period: one named agent, or `each`
agent with an allowance of its own, `hard` or `soft`, with `warn_at` percentages. Delegated usage
counts against the agent **and** the person. Three sources apply at once, the lowest wins:

- **plan**: a package's `actor_limits`, a contract edit (`set_actor_limit`, the only way to raise one)
  or billing settings' `default_actor_limits`;
- **manual**: yours on one Customer, `POST /v1/billing/actor-limits`;
- **customer**: the organization's admins, `PUT /v1/me/billing/actor-limits`, where the package's
  `self_service.actor_limits` allows. A delegated token can never write it: an agent cannot lift its
  own cap.

Watch `actor_limit.threshold_reached` and `actor_limit.reached`. The **`pontive-billing`** skill and
https://www.pontive.com/docs/guides/cap-agent-spend.md have the details.

## Rules

- Never hand a user's refresh token or a client secret to a model or log it.
- Scopes are consent; the roles of both the user and the agent's installation decide.
- A suspended installation or a revoked grant stops the agent at its next check.
- An approval is a person's decision: never approve for the user, and never work around an
  `approval_required` answer (another token, another route, the check skipped). Losing the
  authority behind a request (revoked grant, suspended installation) cancels it.
- Organizations can block or allow third-party clients and agents (`client-policy` routes).
