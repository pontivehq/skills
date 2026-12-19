---
name: pontive-agents-and-delegation
description: Give an AI agent its own identity in Pontive and let it act for a user - define the agent, install it in organizations with roles, authenticate it, delegate a user's authority to it and exchange for a delegated token (RFC 8693), handle delegated tokens safely in APIs and MCP servers, let it use a user's connected accounts, require a person's approval before an agent acts (approval rules, approval_required, CIBA), decide and bill an agent's paid call in one request (the decision, actor limits), find out why an agent was refused (explain_access), and cap how many agents an organization installs. Use when the user builds an AI agent, assistant, background worker or MCP client that calls APIs as itself or on behalf of users with Pontive, asks about agent identity, delegation, on-behalf-of or the act claim, needs a user's Google or Slack token, wants a human to approve an agent's action such as a payment or a delete, wants to cap an agent's spend or installs, or asks why an agent may not do something.
---

# Agents and delegation in Pontive

An **agent** (`agt_…`) is its own principal: defined by the instance (`owner_type: root`) or by one
organization (`org`), installed where it works with roles, and authenticated with its own
credential. **Delegation** lets it act *for a user*: the token's `sub` is the user, `act.sub` the
agent, and every check answers for what **both** may do.

An AI feature you build is registered as an agent, not a service account: a service account is never
held to approval rules and is never attributed as an agent. A client a user brings (Claude, ChatGPT,
Cursor, a CLI, self-registered by CIMD or DCR) is a **connected app**, `third_party_client` in the
API: it acts only as that user, within the scopes they consented to, and holds no roles. The
dashboard has both under *Agents*.

Read: https://www.pontive.com/docs/api-reference/management/agents.md,
https://www.pontive.com/docs/api-reference/management/delegations.md,
https://www.pontive.com/docs/guides/protect-an-api.md (*Delegated calls from agents*),
https://www.pontive.com/docs/sdk/permission-aware-rag.md,
https://www.pontive.com/docs/guides/agent-approvals.md,
https://www.pontive.com/docs/guides/agent-connected-accounts.md,
https://www.pontive.com/docs/guides/attribute-usage.md,
https://www.pontive.com/docs/guides/decide-a-paid-tool-call.md,
https://www.pontive.com/docs/guides/explain-access.md,
https://www.pontive.com/docs/guides/charge-per-agent.md,
https://www.pontive.com/docs/reference/installed-agent-limits.md

There is no agents guide page yet: build from the API reference and the steps below. The agent
side is plain OAuth, plus two SDK helpers: asking a person first (CIBA, section 5) and getting a
user's provider token (section 9). Do not invent others.

## 1. Define and install the agent

With the Pontive MCP server (`https://mcp.pontive.com/mcp`) or the management API:

| Step | MCP tool | API |
| --- | --- | --- |
| Define it: `name`, `key`, `owner_type`, `requested_roles`, `token_ttl` (60–3600 s, default 900) | `create_agent` | `POST /v1/agents` |
| Offer an instance agent to organizations (`org_access: all` or `selected`) | `add_agent_organizations` | `POST /v1/agents/{agent_id}/organizations` |
| Install it where it works, with `roles` (`delegated_only: true` lends them only to delegations) | `install_organization_agent`, `install_root_agent`, `install_resource_agent` | `POST /v1/organizations/{organization}/agent-installations` |
| Give it API access: a client grant on each registered API (replaces the API's grants: list them first) | `list_api_clients`, `set_api_clients` | registered APIs |

An instance agent's **`key`** (`^[a-z][a-z0-9_]*$`, 2 to 64 characters, unique in the instance) is
generated from its name when you give none (`Research Assistant` is `research_assistant`; one already
taken is `409 key_conflict`, so give another) and never changes. Packages price agents by key, so give
an agent the same key in every instance. An organization's own agents have none.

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

1. The instance allows it: `agent_delegation_enabled` is **off by default** (dashboard: *Agents →
   Settings → Agent delegation*; `PATCH /v1/apps/settings`, https://www.pontive.com/docs/api-reference/management/third-party-clients.md).
2. A **delegation grant** from your backend, never from the agent: `POST /v1/delegations` with
   `user_id`, `agent_id`, `organization_id` (omit for the instance root, which needs a root
   installation), `scopes` (within the agent's client grants), `connections` (section 9) and
   optional `expires_at`; at least one scope or one connection. The user must be a member and the
   agent installed there. Users see and revoke it among their authorized apps.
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
exchanged, and there is no `actor_token`. `resource` is required. The one exception is the
provider-token exchange of section 9, which takes the agent's own delegated token.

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
acting as itself) or a **connected app** (self-registered by CIMD or DCR, always acting for the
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
dashboard's *Agents → Approval rules*, *For agents* and *For connected apps*.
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
is never gated: check connected apps' calls by token, as the action check does.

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
`set_default_app`, `PATCH /v1/apps/settings` with `default_app_id`, moves it). With none, a
signed-out approver is told the instance has none.

## 6. An agent's paid call: the decision, and capping its spend

A resource server that bills uses a secret key with the **`decision`** role: `sys:authz:check`,
`sys:billing:check`, `sys:meter:ingest`, `sys:api:read` and `instance:read`. A paid call is **decided in one request**,
`POST https://authz.{region}.pontive.com/v1/transactions/authorize`: may the caller do it, by the token it called
with, and is it paid for. Allowed, it is charged; a call priced after it runs holds its worst case
(`requireAndHold`) and settles what it used.

```ts
const d = await pontive.transactions.requireAndConsume(principal, {
  permission: "invoice_pay", resource: { type: "invoice", id },
  feature: "ai_credits", quantity: 12, transactionId: requestId, // one per call, the same on each retry
  call: { name: "POST /invoices/{id}/pay", arguments: { id } }, // what a replay must repeat
}); // a refusal throws AuthorizationRefusedError, an approval error, or EntitlementRefusedError
```

Python `client.transactions.require_and_consume(principal, permission=..., resource=ResourceRef(...),
feature=..., quantity=12, transaction_id=..., call=DecisionCall(...))`; Go `d.RequireAndConsume(ctx, p,
transactions.ConsumeRequest{..., Call: transactions.Call{Name: ..., Arguments: ...}})` from
`github.com/pontivehq/pontive-go/transactions`. Every decision names its **call**, a tool's name and
arguments or a route's method and path template with its details, and sends its digest as
`call_digest`: a replay of the transaction id must be the same call, within 24 hours and at most 3
times, else `422 idempotency_key_reused` or `idempotency_key_exhausted`, and the call must not run.
The SDKs also send the API the token was verified for as `audience`, so a token minted for another
API is refused. A refusal names its half and one reason:

| `refused_by` | `reason` |
| --- | --- |
| `authorization` | `delegation_inactive`, the user's grant to the agent is no longer live; `outside_organization`, the object is outside the token's organization; `not_permitted`, with `refused_side` `subject` (the user), `actor` (the agent) or `both` |
| `approval` | `approval_required`, `approval_denied`, `approval_expired`, `approval_queue_full`, `approval_rate_limited`, `approval_limit_reached`, as in section 5. Billing is checked first, so no one approves a call that could not be paid |
| `entitlement` | A consume's: `not_entitled`, `allowance_exhausted`, `balance_exhausted`, `access_restricted`, `budget_reached`, `actor_limit_reached` |

The SDK always asks: a permission in the token is no local pass, so a revoked delegation stops the
agent's next paid call. Answer the caller the coarse reason, never an explanation (section 7). Routes,
MCP tools and the HTTP body: https://www.pontive.com/docs/guides/decide-a-paid-tool-call.md, and the
`pontive-protect-api` and `pontive-protect-mcp-server` skills.

**Usage without a decision.** The same key records who used from the verified token:

```ts
await pontive.usage.fromToken(principal).track({ transactionId: requestId, eventType: "llm_completion" });
const c = await pontive.entitlements.fromToken(principal).consume({ feature: "ai_credits", quantity: 12, transactionId: requestId });
if (c.reason === "actor_limit_reached") return overLimit(c.limit); // the actor limit that refused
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

## 7. Why was the agent refused: explain access

`POST https://api.{region}.pontive.com/v1/authz/explain`, the Pontive MCP server's read-only
`explain_access`, or **Explain access** on an agent's or a user's dashboard page answers why a user,
service account or agent acting for a user may or may not do a permission on an object **now**, and
with a `feature` whether billing would pay. It changes nothing: no approval made or spent, nothing
consumed. Ask it instead of reading roles, memberships and installations by hand.

```ts
const admin = new Pontive(); // an owner, admin, developer or viewer key, never the decision key
const answer = await admin.authz.explainAccess({
  subject: { type: "user", id: "user_…" },
  actor: "agt_…", // the agent acting for the user; leave it out to explain the subject alone
  permission: "invoice_pay",
  resource: { type: "invoice", id: "res_…" },
  organization_id: "org_…", // stands in for the token's organization
  feature: "ai_credits",    // optional: adds billing's check, recording nothing
});
```

Python `client.authz.explain_access({...})`; Go `client.Authz.ExplainAccess(ctx,
&management.AccessExplanationRequest{...})`. The answer reads as a decision's (`allowed`,
`refused_by`, `reason`) plus `explanation`:

- **`authorization.steps`**, in evaluation order, each `allowed`, `refused` or `not_reached`; the first
  `refused` is the answer. `delegation` is `live` with its `dlg_` grant, or refused with `cause`
  `user_inactive`, `agent_inactive`, `installation_inactive`, `grant_expired` or `no_grant`; then
  `bound`, `subject`, `actor` (with the agent's `installations`, `delegated_only` ones included) and
  `approval`. Each `matched` role names where it is held (`on`) and how (`via`: `membership`, `group`,
  `root`, `installation`, `service_account`), and `confers` for an ancestor's role.
- **`granted_by`**: the roles that would grant the permission on the object, what to give the user or
  the agent's installation.
- **`entitlement.steps`**, with a feature: `feature`, `allowance`, `balance`, `budget`, and
  `actor_limits` with every limit that applies.

It needs `sys:authz:explain`, which the owner, admin, developer and viewer roles hold and a `decision`
key never does (`403 explain_not_permitted`, also for `explain: true` on a decision); at most 20 a
second per instance (`429 explain_rate_limited`). **Never show it to the agent** or return it from your
API: it names the roles that would let the call through. Refused decisions are on an agent's
**Activity** tab and in the request log (`GET /v1/logs/requests?decision=refused`), whose entry links
to **Explain access now**, prefilled. https://www.pontive.com/docs/guides/explain-access.md has the
answer in full.

## 8. How many agents an organization may install

An organization's **installed-agent limits** cap how many distinct agents are installed in it, on it
and on its resources. Two sources apply together: `billing`, written from the plan's `agents`
subscriptions (https://www.pontive.com/docs/guides/charge-per-agent.md, `pontive-billing`), and
`manual`, yours.

- **Read** `GET /v1/organizations/{organization}/agent-limits`: `agent_limits` by source, and
  `agent_limit_effective`, each with its `count`, so your app shows "4 of 10" and disables Install at the
  limit. An organization member's token with the agent-read scope may read it.
  `pontive.organizations.getAgentLimits(org)`, `client.organizations.get_agent_limits(org)`,
  `client.Organizations.GetAgentLimits(ctx, org)`.
- **Set** `PUT /v1/organizations/{organization}/agent-limits/manual` with
  `{ "limits": [{ "agents": { "definer": "any" }, "limit": 25 }] }`, at most 10; `DELETE` removes them.
  Needs `sys:org:suspend`. Writing the `billing` source while billing is on is `403 forbidden`.
- **Refused:** an install, an organization's creation of its own agent, or a resume past a limit is
  `409 installed_agent_limit_reached`, its `details` naming the filter and the limit:
  `InstalledAgentLimitReachedError` (`agents`, `limit`) in TypeScript and Python,
  `apiErr.InstalledAgentLimitReached()` in Go. Auto-installs at the limit are skipped; lowering a limit
  removes nothing. It is not `422 agent_limit_reached`, which caps how many agents may be defined.

https://www.pontive.com/docs/reference/installed-agent-limits.md has the filters and errors.

## 9. The user's connected accounts: provider tokens

A user who connected their Google, Slack or other account to the customer's app (connected
accounts) can let an agent use it: the agent is released the user's provider token by token
exchange at the auth domain. Read first:
https://www.pontive.com/docs/guides/agent-connected-accounts.md (both paths, the refusals, the
`/connect` page, approvals, the audit).

- **Who.** A registered agent acting for a user (path A), or a registered API's backend service
  account (`sa_…`, owned by the instance) acting for the user whose token its API received (path B:
  an MCP server serving Claude). **A connected app never gets one**, nor an agent acting as itself.
  The customer's own backend keeps the secret-key route
  (https://www.pontive.com/docs/guides/connected-accounts.md).
- **Set-up, both layers.** The admin lists the caller among the connection's clients with at most
  which provider scopes: `PUT /v1/apps/{app_id}/connections/{connection}/clients` with
  `{ "items": [{ "client_id": "agt_…", "scopes": ["…"] }] }` (`sys:app:manage`, refused to actor
  tokens; dashboard: the app's *Sign-in* tab, the connection, *Clients*). On path A the grant names
  it too: `connections: [{ "app_id": "app_…", "connection": "slack", "scopes": ["…"] }]` on
  `POST /v1/delegations`, and agent delegation is on. The generated management clients do not have
  these fields yet: call the routes over HTTP.
- **Get it**, one client per credential (it keeps each release up to 5 minutes):

```ts
import { InteractionRequiredError, providerTokens } from "@pontive/server";

const tokens = providerTokens({ issuer, clientId: "agt_…", clientSecret }); // or the API backend's sa_…
const slack = await tokens.get({
  subjectToken: delegatedToken, // the agent's delegated token, the user's token, or delegationId: "dlg_…"
  appId: "app_…",
  connection: "slack",
  scopes: ["channels:history"],
  purpose: "Summarize Ann's unread channels", // audited; the approver's summary
});
// slack.accessToken, slack.expiresAt, slack.scopes (what it carries), slack.connectedAccountId
```

Python `ProviderTokens(issuer=…, client_id=…, client_secret=…).get(subject_token=…, app_id=…,
connection=…, scopes=[…])` (or `aget`); Go `providertoken.New(providertoken.Config{…})` then
`Get(ctx, providertoken.Request{…})`. On the wire: the token-exchange grant with
`requested_token_type=urn:pontive:params:oauth:token-type:provider-access-token`, `app_id`,
`connection`, `scope`, `purpose`; `resource` is refused. Never a refresh token.

- **The user must act**: `interaction_required`, `InteractionRequiredError` with `reason`
  `account_not_connected`, `reconnect_required`, `insufficient_granted_scopes` (`missingScopes`) or
  `approval_required`, and `interactionUri`, the hosted `/connect` page or `/approve`. Show the user
  the link, then call `get` again. In an MCP server, `withToolScopes` (Python `@elicit_interaction`,
  Go `mcpsdk.ToolScopes`) sends it by URL-mode elicitation and runs the tool once more; otherwise
  the tool error names it.
- **Approval** is a rule with the action `{ "type": "connection", "app_id": "app_…", "connection":
  "slack" }`, `acting: ["for_user"]` only; the exchange spends it. It allows **this release**, not
  the token's use.
- **Say so to the customer:** a released token cannot be recalled (revoking the grant stops the next
  release only), some providers' tokens never expire, and the token may carry more scopes than the
  caller was allowed (the answer's `scope` and the audit show it). Each release is audited as
  `user.provider_token_revealed` with the agent as actor, and counts a quarter of an `m2m_token`.

## Rules

- Never hand a user's refresh token or a client secret to a model or log it.
- Never put a released provider token in a tool result, a log or the model's context, and never
  hand one to a connected app or an MCP client: the agent or the server calls the provider itself.
- Scopes are consent; the roles of both the user and the agent's installation decide.
- A suspended installation or a revoked grant stops the agent at its next check.
- An approval is a person's decision: never approve for the user, and never work around an
  `approval_required` answer (another token, another route, the check skipped). Losing the
  authority behind a request (revoked grant, suspended installation) cancels it.
- Organizations can block or allow connected apps and agents (`client-policy` routes; dashboard:
  the organization's *Agents → Client policy*).
- Answer an agent with a decision's coarse `reason`, never an explanation or `granted_by`: those are
  for the people who administer access.
