---
name: pontive-billing
description: Bill metered usage to the caller's Customer with Pontive and cap what each member, agent or third-party client uses - send usage events and consume entitlements from a verified token (fromToken in TypeScript, Python and Go, with a usage_consume secret key), record who used (actor, on_behalf_of, third_party_client_id, via), read usage per actor, and set actor limits from the plan (package actor_limits, contract edits, billing settings defaults), as the vendor (manual limits) or through the customer's own admins, with hard or soft limits, warn_at warnings and the actor_limit webhooks. Use when the user meters AI or API usage, gates a paid feature with check or consume, bills usage per organization, asks which member or agent used what, or wants to cap an agent's or a member's spend in a Pontive app.
---

# Usage, entitlements and actor limits in Pontive

A **Customer** (`cus_…`), usually an organization's, pays. Usage events go to the ingest host; checks
and consumes of a feature go to the authz host; packages, contracts and limits live on the management
API. Every usage event, check and consume can also say **who used** inside the Customer: a member, an
agent acting for a member, a third-party client, a service account. That attribution feeds per-actor
reports and **actor limits** (`alim_…`), which cap one actor's usage inside the Customer.

Read: https://www.pontive.com/docs/guides/attribute-usage.md,
https://www.pontive.com/docs/guides/cap-agent-spend.md,
https://www.pontive.com/docs/sdk/management-api.md (*Usage and entitlements by token*),
https://www.pontive.com/docs/api-reference/management/billing-actor-limits.md,
https://www.pontive.com/docs/api-reference/management/billing-usage.md,
https://www.pontive.com/docs/api-reference/authz/billing-entitlements.md

The Pontive MCP server has no billing tools: use the SDKs or the API.

## 1. The key

`fromToken` needs an instance secret key with the **`usage_consume`** role: `sys:meter:ingest`,
`sys:billing:check` and `instance:read`, nothing else. The dashboard calls it **Usage consume**; the
platform API takes `"role": "usage_consume"`. Read it from `PONTIVE_SECRET_KEY`; never hard-code it,
never send it to a browser. A `usage_ingest` key only sends events for a Customer you name.
Writing packages, contracts and limits needs `sys:billing:manage`, which the `admin` role holds: a
different key, used by setup scripts or your backend, never by the request path.

## 2. Usage and consume from the token

In a handler behind the resource server's middleware, pass the **verified principal**, never a raw
token.

TypeScript (`@pontive/server` 3.10.0+; the actor-limit helpers 3.17.0+):

```ts
import { Pontive } from "@pontive/server";
import { actorLimitReached } from "@pontive/server/management";

const pontive = new Pontive(); // PONTIVE_SECRET_KEY: usage_consume

await pontive.usage.fromToken(principal).track({
  transactionId: requestId, // yours, fixed when the usage happens: repeats are dropped
  eventType: "llm_completion",
  properties: { model: "gpt-5", input_tokens: 1830 },
});

const d = await pontive.entitlements.fromToken(principal).consume({ feature: "ai_credits", quantity: 12, transactionId: requestId });
if (!d.allowed) {
  const refused = actorLimitReached(d); // the actor limit that refused, or null
  return new Response(d.reason, { status: 402 });
}

await pontive.usage.close(); // on SIGTERM; `flush()` before a serverless handler returns
```

Python (`pontive` 0.13.0+; `actor_limit_reached` 0.17.0+):

```python
client = pontive.Pontive()   # PONTIVE_SECRET_KEY: usage_consume
client.usage.from_token(principal).track(transaction_id=request_id, event_type="llm_completion",
                                         properties={"model": "gpt-5"})
result = client.entitlements.from_token(principal).consume("ai_credits", quantity=12, transaction_id=request_id)
if pontive.management.actor_limit_reached(result) is not None: ...
```

Go (`github.com/pontivehq/pontive-go/billing`, v0.14.0+; `ActorLimitReached()` v0.18.0+):

```go
b, err := billing.New(billing.Config{}) // PONTIVE_SECRET_KEY: usage_consume
defer b.Close(context.Background())
p := resourceserver.PrincipalFrom(r.Context())
err = b.Usage.FromToken(p).Track(ctx, billing.Event{TransactionID: id, EventType: "llm_completion"})
res, err := b.Entitlements.FromToken(p).Consume(ctx, billing.ConsumeRequest{Feature: "ai_credits", Quantity: "12", TransactionID: id})
if err == nil && !res.Allowed && res.ActorLimitReached() != nil { /* an actor limit refused */ }
```

- **A denial is not an error**: `allowed: false` with `reason` `not_entitled`, `allowance_exhausted`,
  `balance_exhausted`, `access_restricted`, `budget_reached` or `actor_limit_reached`. On
  `actor_limit_reached`, `limit` is `{ actor_limit_id, source, target, counts, measure, allowance, used }`.
- **Consume is idempotent** on its transaction id. A `429 consume_busy` is retried by the SDKs after
  `Retry-After`; `ConsumeBusyError` / `management.ErrConsumeBusy` after the retries: retry later with
  the same id.
- **Batching**: 500 events, 1 MiB or one second; `429` and `5xx` retried with the same ids.

## 3. Who used, who pays

| Token | `actor` | `on_behalf_of` | `third_party_client_id` | `via` |
| --- | --- | --- | --- | --- |
| A user's, own app | the user | | | |
| A user's, third-party client | the user | | the client's `app_` id | |
| An agent's own | the agent, with its instance | | | |
| Delegated to an agent (`act.sub` `agt_`) | the agent, with `act`'s instance | the user | | |
| Relayed by a service account (`act.sub` `sa_`) | the user | | the client, if any | the service account |
| A service account's own | the service account | | | |

**Who pays**: the `customerId` / `customer_id` / `TokenOptions.CustomerID` you pass, whatever the
token says; else the token's organization's Customer, looked up and cached 5 minutes; else
`customer_unresolved` and nothing is sent. An agent's or service account's own token has no
organization: pass the Customer. The SDK never creates Customers.

**Without the SDK**, send the fields yourself on `POST https://ingest.{region}.pontive.com/v1/usage/events`
and `POST https://authz.{region}.pontive.com/v1/entitlements/consume` (or `/check`): `actor
{ type, id, instance? }` (`user`, `agent`, `service_account`, `secret_key`, `external`),
`on_behalf_of { type, id }`, `third_party_client_id`, `via { type: "service_account", id }`. They are
never verified and **never refuse usage**: a broken one is dropped with an `invalid_actor` warning.
**A check or consume without `actor` checks no actor limit.**

## 4. Usage by actor

- `POST /v1/billing/usage/search` with `customer_id` (required), `meter`, `from`, `to`,
  `granularity`, `group_by` and `filters`. The reserved keys `actor_type`, `actor_id`,
  `on_behalf_of_id`, `third_party_client_id`, `actor_instance` and `via_id` work whatever the meter;
  a missing one groups as `__none__`. At most 1,000 combinations, then `__other__` and `truncated`.
- `POST /v1/billing/usage/actor-totals` with `actor_type` and `actor_id`: one actor's `direct`,
  `delegated` and `third_party` usage this period in every Customer (`sys:billing:read`).
- The end customer: `GET /v1/me/billing/usage?group_by=actor_id` with a `me` token.
- The first four reserved keys also work in a meter's `group_keys` and an alert's `group_values`.

## 5. Actor limits

| Field | Values |
| --- | --- |
| `target` | `{ type: "actor", actor_type, actor_id }`; `{ type: "each", actor_type }` for each `user`, `agent`, `service_account` or `external` (never `secret_key`); `{ type: "third_party_clients", per: "user" \| "customer" }` |
| `counts` | `all` (default), `direct` or `delegated`; `user` and `external` targets only |
| `measure` | `{ feature }`, a metered feature on a `count` or `sum` meter, or `{ pricing_unit }`, gross, per-unit rates only |
| `allowance` | A decimal **string** per usage period of the Customer (a month on a monthly plan) |
| `limit` | `hard` (default) refuses past it; `soft` never refuses |
| `warn_at` | Up to 3 percentages, 1 to 99, ascending |

Delegated usage counts against the agent **and** the person it acted for. A named limit replaces its
kind's `each` limit, in its own source.

### Three sources: every limit in force applies, so the lowest wins

| Source | Set by | How |
| --- | --- | --- |
| `plan` | You, as terms | A base package's `actor_limits` (`each` or `third_party_clients`, at most 20); a contract edit `set_actor_limit` / `unset_actor_limit` (any target, the **only way to raise** above the package); billing settings' `default_actor_limits` for Customers no contract covers |
| `manual` | You, per Customer | `POST /v1/billing/actor-limits` with `customer_id`; `PATCH` (allowance, limit, warn_at; `warn_at: null` clears it, as `[]` does) and `DELETE`. Only tightens |
| `customer` | The organization's admins (`sys:billing:pay`; in `b2c` the owner) | `PUT` / `DELETE /v1/me/billing/actor-limits` on the auth domain, only where the package's `availability.self_service.actor_limits` is true. Only tightens; named targets must be the organization's own; `each` takes `user`, `agent`, `external`. Flag off: existing limits stay, `DELETE` works, `PUT` is `403 actor_limit_not_allowed` |

Each agent at 500 credits a month, warned at 80%, on the Pro package: edit the draft, then publish
(contracts on older versions keep theirs until migrated).

```ts
const admin = new Pontive(); // a key with sys:billing:manage, not the usage_consume key
await admin.billing.packages.update("pro", {
  actor_limits: [
    { target: { type: "each", actor_type: "agent" }, measure: { feature: "ai_credits" }, allowance: "500", limit: "hard", warn_at: [80] },
  ],
});
await admin.billing.packages.publish("pro");
```

`actor_limits` on a package `PATCH` replaces the list whole: read the package and keep its other items.
A plan limit is never changed through `/v1/billing/actor-limits` (`409 actor_limit_from_plan`).

### Signals

- `actor_limit.threshold_reached` (`data.threshold`) at each `warn_at`, and `actor_limit.reached` at
  100%, for hard and soft limits: once per limit, target actor, threshold and period. `data` is the
  limit with `actor` (null when pooled), `used`, `period_start`, `period_end`. A raise re-arms them.
  Never fired by a check. No emails: send your own from the webhook.
- `actor_limit.created`, `.updated`, `.deleted` (`reason: "actor_deleted"` when the actor went).
- Ingest never refuses: usage past a limit is recorded, fires `reached`, and the next consume is refused.

| Error | When |
| --- | --- |
| `409 actor_limit_conflict` | One already exists for the source, Customer, target, `counts` and measure |
| `409 actor_limit_quota_reached` | 100 a Customer per source, 20 per package or defaults, or the instance's 10,000 |
| `409 actor_limit_from_plan` | Editing a plan limit through `/v1/billing/actor-limits` |
| `403 actor_limit_not_allowed` / `actor_limit_not_editable` | Customer layer off; another source's limit |
| `422 actor_limit_target_invalid` / `actor_limit_measure_unsupported` | A target or measure the source cannot take |

## Rules

- The request path uses a `usage_consume` key; setup and admin code use another key. Neither in the
  browser or in source.
- Pass the verified principal to `fromToken`, never a token string, and never fill `actor` from the
  request body: whoever holds the key asserts it.
- Use your own stable `transactionId` per unit of usage (the request id), so retries never double-bill.
- Cap agents with actor limits, not with your own counters: they are exact under concurrency and
  shared by every server.
- Put commercial terms on the package or contract (`plan`); use manual limits for one Customer; let
  customers tighten only where the package allows.
