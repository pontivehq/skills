---
name: pontive-billing
description: Bill metered usage to the caller's Customer with Pontive, price AI with prepaid credits, and cap what each member, agent or connected app uses - set up AI credits pricing from the ai_credits_starter catalog template (imported by reference, a dry run first), send usage events and consume entitlements from a verified token (fromToken in TypeScript, Python and Go, with a decision secret key), record who used (actor, on_behalf_of, third_party_client_id, via), read usage per actor, price a plan per installed agent, and set actor limits from the plan (package actor_limits, contract edits, billing settings defaults), as the vendor (manual limits) or through the customer's own admins, with hard or soft limits, warn_at warnings and the actor_limit webhooks. Use when the user meters AI or API usage, sets up AI credits pricing, gates a paid feature with check or consume, bills usage per organization, asks which member or agent used what, or wants to cap an agent's or a member's spend in a Pontive app.
---

# Usage, AI credits, entitlements and actor limits in Pontive

A **Customer** (`cus_…`), usually an organization's, pays. Usage events go to the ingest host; checks
and consumes of a feature go to the authz host; packages, contracts and limits live on the management
API. Every usage event, check and consume can also say **who used** inside the Customer: a member, an
agent acting for a member, a connected app, a service account. That attribution feeds per-actor
reports and **actor limits** (`alim_…`), which cap one actor's usage inside the Customer.

Read: https://www.pontive.com/docs/guides/attribute-usage.md,
https://www.pontive.com/docs/guides/cap-agent-spend.md,
https://www.pontive.com/docs/guides/price-an-ai-product-with-credits.md,
https://www.pontive.com/docs/reference/catalog-templates.md,
https://www.pontive.com/docs/sdk/management-api.md (*Usage and entitlements by token*),
https://www.pontive.com/docs/api-reference/management/billing-actor-limits.md,
https://www.pontive.com/docs/api-reference/management/billing-usage.md,
https://www.pontive.com/docs/api-reference/authz/billing-entitlements.md

The Pontive MCP server's billing tools are the catalog template ones, `list_catalog_templates`,
`get_catalog_template_version`, `list_catalog_template_imports`, `preview_catalog_template` and
`import_catalog` (section 2); for everything else use the SDKs or the API.

## 1. The keys

The request path uses an instance secret key with the **`decision`** role: `sys:authz:check`,
`sys:billing:check`, `sys:meter:ingest`, `sys:api:read` and `instance:read`, nothing else. The dashboard calls it
**Decision**; the platform API takes `"role": "decision"`. It sends usage and consumes through
`fromToken`, decides a paid call in one request (`requireAndConsume`, `requireAndHold`:
https://www.pontive.com/docs/guides/decide-a-paid-tool-call.md, and the `pontive-protect-api` and
`pontive-protect-mcp-server` skills) and meters LLM calls
(https://www.pontive.com/docs/guides/meter-llm-calls.md). With `sys:api:read` it reads the registered APIs
and their scopes, so a resource server that reads its scopes needs no second key. It never holds
`sys:authz:explain`. Read it
from `PONTIVE_SECRET_KEY`; never hard-code it, never send it to a browser. A `usage_ingest` key only
sends events for a Customer you name.
Writing packages, contracts, limits and the catalog needs `sys:billing:manage`, which the `admin` role
holds: a different key, used by setup scripts or your backend, never by the request path. Listing,
reading and rendering catalog templates, and reading their imports, need only `sys:billing:read`.

## 2. Set up AI credits pricing

The **`ai_credits_starter`** catalog template builds a credits product in one import: the `ai_credits`
pricing unit, the `llm_call` event type, four token meters (`llm_input_tokens`,
`llm_cached_input_tokens`, `llm_cache_write_tokens`, `llm_output_tokens`) priced per model from the
providers' list prices, `llm_calls`, the `ai_requests` and `premium_models` features, a 1,000-credit
pack, the `ai_free` and `ai_pro` packages and the `ai_agents` add-on. **Import it by reference:** send
the import `template: { key, version, parameters }`, and billing renders the template with your
parameters into an ordinary `billing-catalog/v1` document and imports that, so the document, about
62 KB of per-model prices, never passes through your code or your context. The first import uses
`mode: "create_only"`, which only adds: an object your catalog already has with a difference is a
conflict, never a change. It has no catalog rules; those stay yours.

| Parameter | Default |
| --- | --- |
| `currency` | `USD`, the rate card's |
| `credit_price` | `0.01`: one credit, in the currency |
| `markup` | `0.3` over the providers' list prices, 0 to 10 |
| `key_prefix` | None. 1 to 16 lowercase letters, digits and underscores, starting with a letter: `acme` gives `acme_ai_credits`, `acme_llm_call`, `acme_ai_pro` |
| `providers` | `openai` and `anthropic` |
| `seat_price`, `seat_credits` | `20` and `1000`: a seat a month on `ai_pro`, and the credits it grants |
| `agent_price`, `agent_credits` | `20` and `1000`: an installed agent a month in `ai_agents`, and its credits |

Show the user the template's parameters and defaults from the list, and read its imports first: if this
instance imported it before, this is an update (below). Use a `key_prefix` when the catalog may already
hold the template's keys. Then a dry run, the plan shown to the user, and the apply only when the plan
has no conflicts, naming the version the plan's `template` echoes (`@pontive/server` 1.33.3+, `pontive`
0.21.3+, `pontive-go` v0.23.2+):

```ts
import { Pontive } from "@pontive/server";

const admin = new Pontive(); // a key with sys:billing:manage, not the decision key

for await (const t of admin.billing.catalog.templates.list()) console.log(t.key, t.version, t.parameters);

const template = { key: "ai_credits_starter", parameters: { key_prefix: "acme", currency: "EUR", seat_price: "25" } }; // each left out takes its default
const plan = await admin.billing.catalog.import({ template, mode: "create_only" }); // a dry run of the latest version
// plan.template: the version billing rendered, and every parameter with its default resolved
if (plan.conflicts.length === 0) {
  await admin.billing.catalog.import({ template: { ...template, version: plan.template!.version }, mode: "create_only", dry_run: false });
}
```

Python:

```python
client = pontive.Pontive()   # a key with sys:billing:manage, not the decision key
for t in client.billing.catalog.templates.list():
    print(t["key"], t["version"], t["parameters"])
template = {"key": "ai_credits_starter", "parameters": {"key_prefix": "acme"}}
plan = client.billing.catalog.import_({"template": template, "mode": "create_only"})   # a dry run of the latest version
if not plan["conflicts"]:
    client.billing.catalog.import_({"template": {**template, "version": plan["template"]["version"]},
                                    "mode": "create_only", "dry_run": False})
```

Go:

```go
client, err := management.New(management.Config{}) // a key with sys:billing:manage, not the decision key
for t, err := range client.Billing.Catalog.Templates.All(ctx, nil) { /* t.Key, t.Version, t.Versions, t.Parameters */ }
req := management.TemplateImportRequest(management.TemplateAICreditsStarter, map[string]any{"key_prefix": "acme"}) // create_only, a dry run
plan, err := client.Billing.Catalog.Import(ctx, req)
if err == nil && len(plan.Conflicts) == 0 {
	req.Template.Version = management.Ptr(plan.Template.Version) // apply what the dry run planned
	req.DryRun = management.Ptr(false)
	_, err = client.Billing.Catalog.Import(ctx, req)
}
```

- **Always name `mode: "create_only"` on a first import.** The import route's default is `apply`, which
  changes existing objects to the template's. `dry_run` is `true` unless you send `false`.
- **The apply names its version,** the one the dry run's `plan.template.version` echoes, so what applies
  is what the user saw, whatever billing release comes between. Billing refuses an `apply` by reference
  with `dry_run: false` and no version: `422 missing_required_field`, `template.version`.
- **The plan** lists `created`, `changed`, `unchanged`, `absent` (yours, left alone) and `conflicts`,
  each `{ kind, key, field, message }`, and `template`, the version rendered with every parameter. An
  apply with any conflict is `409 import_conflict` and applies nothing. The same import twice changes
  nothing.
- **Never copy a previewed document into the import.** `templates.preview()` and
  `preview_catalog_template` are for showing the user what a template creates; the reference imports
  exactly that document. To change it, change the parameters; change the imported objects afterwards
  as any catalog object: the template never touches them again unless you update it.
- **The MCP server:** `list_catalog_templates` and `list_catalog_template_imports`, then
  `import_catalog` with `body.template` `{ key, parameters }` and `body.mode` `create_only`, a dry run
  unless `body.dry_run` is `false`. Show the user the plan and get their go-ahead, then call again with
  `body.template.version` set to the plan's `template.version` and `body.dry_run: false`. Never pass a
  `preview_catalog_template` document as `body.document`.
- **Errors:** `404 template_not_found`; `422 template_parameters_invalid`, one `details` entry per
  `template.parameters.<key>` (`parameters.<key>` on a preview); `422 missing_required_field` on
  `template.version` or `template.key`; `422 effective_at_before_rates`; `409 import_conflict`; and on
  the import `403 module_required` while the instance's billing is off. Listing, reading and rendering
  still answer then.

**Meter calls against it** with the metered LLM client, the preset and the same prefix:
`pontive.ai.fromToken(principal).fetch({ preset: "ai_credits_starter", keyPrefix: "acme" })` as the
OpenAI or Anthropic SDK's `fetch`; Python
`with client.ai.from_token(principal).bind(preset="ai_credits_starter", key_prefix="acme"):`; Go
`ai.Bind(ctx, b.Entitlements.FromToken(p), ai.Preset(ai.PresetStarter), ai.KeyPrefix("acme"))`. Each
call is held before the provider is called and settled with the tokens it reported:
https://www.pontive.com/docs/guides/meter-llm-calls.md,
https://www.pontive.com/docs/python/meter-llm-calls.md,
https://www.pontive.com/docs/go/meter-llm-calls.md. The token features are `on_unavailable: deny`.

### Update to a newer version

Billing records every applied import of a template, by reference or by a document with its template
header, never a dry run: `version`, `parameters` (every one, defaults resolved), `key_prefix` (`null`
for none), `mode`, `source`, `effective_at`, `created_at` and `actor`, newest first.
`templates.listImports(key)` (Python `list_imports`, Go `ListImports` and `AllImports`, MCP
`list_catalog_template_imports`, `GET /v1/billing/catalog/templates/{template}/imports`) lists it.

For each key prefix whose newest import is at an older version than the list's `version`, apply the
latest by reference with **that import's `parameters`**, dry run first, then the version the plan
echoes. Never the defaults: they would replace the vendor's own markup or `credit_price` and reprice
every model. One update per key prefix; one whose newest import is at the latest is up to date.

```ts
import type { CatalogTemplateImport } from "@pontive/server/management";

let previous: CatalogTemplateImport | undefined;
for await (const r of admin.billing.catalog.templates.listImports("ai_credits_starter")) {
  if (r.key_prefix === "acme") { previous = r; break; } // newest first
}
const update = { key: "ai_credits_starter", parameters: previous!.parameters };
const dry = await admin.billing.catalog.import({ template: update, mode: "apply" }); // show dry.created and dry.changed
await admin.billing.catalog.import({ template: { ...update, version: dry.template!.version }, mode: "apply", dry_run: false });
```

```python
previous = next(r for r in client.billing.catalog.templates.list_imports("ai_credits_starter") if r["key_prefix"] == "acme")
update = {"key": "ai_credits_starter", "parameters": previous["parameters"]}
plan = client.billing.catalog.import_({"template": update, "mode": "apply"})   # a dry run of the latest version
client.billing.catalog.import_({"template": {**update, "version": plan["template"]["version"]}, "mode": "apply", "dry_run": False})
```

```go
var previous *management.CatalogTemplateImport
for rec, err := range client.Billing.Catalog.Templates.AllImports(ctx, management.TemplateAICreditsStarter, nil) {
	if err != nil {
		return err
	}
	if rec.KeyPrefix != nil && *rec.KeyPrefix == "acme" { // newest first
		previous = &rec
		break
	}
}
req := management.TemplateImportRequest(previous.Key, previous.Parameters)
req.Mode = management.Ptr(management.ImportModeApply)
plan, err := client.Billing.Catalog.Import(ctx, req) // a dry run of the latest version
req.Template.Version = management.Ptr(plan.Template.Version)
req.DryRun = management.Ptr(false)
_, err = client.Billing.Catalog.Import(ctx, req)
```

- **What it changes.** New models are new rates; changed prices are rates appended from `effective_at`,
  never edited. A recorded parameter the newer version no longer has is refused
  (`template_parameters_invalid`): leave it out; a new one takes its default.
- **Versions are kept.** A released version (`YYYY-MM`, listed in `versions`) is never removed or
  edited. `templates.getVersion(key, version)` (`get_version`, `GetVersion`, MCP
  `get_catalog_template_version`) reads an older version's parameters, the only ones an import naming
  it accepts. Offer the user the latest version only: older ones exist so records stay reproducible.
- **No rollback.** Applying an older version only appends its prices from `effective_at`, and the
  models a newer version added stay. To revert prices, apply again with the earlier parameters, or edit
  the rates.
- **`effective_at`**, RFC 3339, is when changed and new rates on a rate card the instance has start;
  leave it out for now. A future one schedules the update: until then the card keeps its rates, and a
  model new in the version is priced at the card's default rate, the dearest model's price, never free.
  An `effective_at` that would leave a rate series unpriced is `422 effective_at_before_rates`
  (`param: effective_at`), on a dry run too: for a template, any before the first instant of its
  version's month on a card priced earlier. Its message names the earliest `effective_at` that leaves
  no gap. `create_only` is never refused so. Typed as `EffectiveAtBeforeRatesError` in TypeScript and
  Python, `management.ErrEffectiveAtBeforeRates` in Go. Schedule only when the user asks.
- **The dashboard** does the same on the catalog page's **Start from a template**: "Update to
  {latest}" per key prefix, pre-filled from its newest import, applied from now, or "Up to date with
  {version}, imported {date}". It has no version or date picker.

## 3. Usage and consume from the token

In a handler behind the resource server's middleware, pass the **verified principal**, never a raw
token.

TypeScript (`@pontive/server` 1.33.0+):

```ts
import { Pontive } from "@pontive/server";
import { actorLimitReached } from "@pontive/server/management";

const pontive = new Pontive(); // PONTIVE_SECRET_KEY: a key with the decision role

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
client = pontive.Pontive()   # PONTIVE_SECRET_KEY: a key with the decision role
client.usage.from_token(principal).track(transaction_id=request_id, event_type="llm_completion",
                                         properties={"model": "gpt-5"})
result = client.entitlements.from_token(principal).consume("ai_credits", quantity=12, transaction_id=request_id)
if pontive.management.actor_limit_reached(result) is not None: ...
```

Go (`github.com/pontivehq/pontive-go/billing`, v0.14.0+; `ActorLimitReached()` v0.18.0+):

```go
b, err := billing.New(billing.Config{}) // PONTIVE_SECRET_KEY: a key with the decision role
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
- **A replay is bounded.** A repeat of a recorded transaction id is answered within 24 hours of the
  first consume and at most 3 times, then `422 idempotency_key_exhausted`; one from another Customer
  or attribution is `422 idempotency_key_reused`. A decision also binds the id to its call, so a replay
  for another call is `idempotency_key_reused` (`pontive-protect-api`).
- **Batching**: 500 events, 1 MiB or one second; `429` and `5xx` retried with the same ids.

## 4. Who used, who pays

| Token | `actor` | `on_behalf_of` | `third_party_client_id` | `via` |
| --- | --- | --- | --- | --- |
| A user's, own app | the user | | | |
| A user's, connected app | the user | | the app's `app_` id | |
| An agent's own | the agent, with its instance | | | |
| Delegated to an agent (`act.sub` `agt_`) | the agent, with `act`'s instance | the user | | |
| Relayed by a service account (`act.sub` `sa_`) | the user | | the connected app, if any | the service account |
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

## 5. Usage by actor

- `POST /v1/billing/usage/search` with `customer_id` (required), `meter`, `from`, `to`,
  `granularity`, `group_by` and `filters`. The reserved keys `actor_type`, `actor_id`,
  `on_behalf_of_id`, `third_party_client_id`, `actor_instance` and `via_id` work whatever the meter;
  a missing one groups as `__none__`. At most 1,000 combinations, then `__other__` and `truncated`.
- `POST /v1/billing/usage/actor-totals/search` with `actor_type` and `actor_id`: one actor's `direct`,
  `delegated` and `third_party` usage this period in every Customer (`sys:billing:read`).
- The end customer: `GET /v1/me/billing/usage?group_by=actor_id` with a `me` token.
- The first four reserved keys also work in a meter's `group_keys` and an alert's `group_values`.

## 6. Actor limits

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
const admin = new Pontive(); // a key with sys:billing:manage, not the decision key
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

## 7. Price per installed agent

A subscription in quantity mode **`agents`** bills per agent installed in the customer's organization,
on it or on its resources, and its `max` caps installs. Read
https://www.pontive.com/docs/guides/charge-per-agent.md,
https://www.pontive.com/docs/reference/agents-quantity-mode.md and
https://www.pontive.com/docs/reference/agent-limits.md.

```ts
import { agentsQuantity } from "@pontive/server/management";

const agent = await admin.billing.products.create({ key: "agent", kind: "subscription", name: "Agent" });
await admin.billing.packages.create({
  key: "team", name: "Team", rate_card_id: "rc_…", // a card with a monthly rate for the agent product
  subscriptions: [{ product_id: agent.id, quantity: agentsQuantity({ definer: "instance" }, { max: 10 }) }],
}); // quantity: { mode: "agents", agents: { definer: "instance" }, max: "10" }
```

- **The filter** is `{ definer: "instance" | "organization" | "any", keys? }`. `keys`, at most 20 with
  `instance` only, are agent **keys**, never `agt_` ids, so a package means the same agents in every
  instance: give each instance agent a `key` (`create_agent`, `POST /v1/agents`). A package's `agents`
  subscriptions never overlap (`422 package_invalid`): a keyless filter counts the agents no keyed one
  names.
- **The count moves itself** on each install, uninstall, suspension or resume, prorated by the
  subscription's `proration`; `on_decrease: "none"` stops install-and-remove churn. `set_quantity` on it
  is `422 edit_invalid`.
- **The cap.** Each `max` is in the Customer's access as `agent_limits`, and billing writes it to the
  organization as its `billing` installed-agent limits: an install past it is
  `409 installed_agent_limit_reached` (`pontive-agents-and-delegation`).
- **Credits per agent:** a grant with `per: "seat"` and `seats_from_product_id` the agents product.
  The template's `ai_agents` add-on is that.
- **Organization Customers only**; for an external Customer, mark one product `agents: true`. To charge
  for agents that did something instead, a `unique_count` meter over `actor_id` filtered on
  `actor_type` `agent`.

## Rules

- The request path uses a `decision` key; setup and admin code use another key. Neither in the
  browser or in source.
- Pass the verified principal to `fromToken`, never a token string, and never fill `actor` from the
  request body: whoever holds the key asserts it.
- Use your own stable `transactionId` per unit of usage (the request id), so retries never double-bill.
- Import a template by reference, `mode: "create_only"` the first time, a dry run first, and apply only
  after the user has seen the plan, naming the version it echoed; never copy a rendered document into
  the import. Update with the newest import's parameters for its key prefix, never the defaults.
- Cap agents with actor limits, not with your own counters: they are exact under concurrency and
  shared by every server.
- Put commercial terms on the package or contract (`plan`); use manual limits for one Customer; let
  customers tighten only where the package allows.
