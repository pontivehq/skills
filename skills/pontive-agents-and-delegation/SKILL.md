---
name: pontive-agents-and-delegation
description: Give an AI agent its own identity in Pontive and let it act for a user - define the agent, install it in organizations with roles, authenticate it with client credentials, delegate a user's authority to it and exchange for a delegated token (RFC 8693), and handle delegated tokens safely in APIs and MCP servers. Use when the user builds an AI agent, assistant, background worker or MCP client that calls APIs as itself or on behalf of users with Pontive, or asks about agent identity, delegation, on-behalf-of or the act claim.
---

# Agents and delegation in Pontive

An **agent** (`agt_…`) is its own principal: defined by the instance (`owner_type: root`) or by one
organization (`org`), installed where it works with roles, and authenticated with its own
credential. **Delegation** lets it act *for a user*: the token's `sub` is the user, `act.sub` the
agent, and every check answers for what **both** may do.

Read: https://www.pontive.com/docs/api-reference/management/agents.md,
https://www.pontive.com/docs/api-reference/management/delegations.md,
https://www.pontive.com/docs/guides/protect-an-api.md (*Delegated calls from agents*),
https://www.pontive.com/docs/sdk/permission-aware-rag.md

There is no agents guide page yet: build from the API reference and the steps below, and do not
invent SDK helpers for the agent side (there are none; it is plain OAuth).

## 1. Define and install the agent

With the Pontive MCP server (`https://mcp.pontive.com/mcp`) or the management API:

| Step | MCP tool | API |
| --- | --- | --- |
| Define it: `name`, `owner_type`, `requested_roles`, `token_ttl` (60–3600 s, default 900) | `create_agent` | `POST /v1/agents` |
| Offer an instance agent to organizations (`org_access: all` or `selected`) | `add_agent_organizations` | `POST /v1/agents/{agent_id}/organizations` |
| Install it where it works, with `roles` (`delegated_only: true` lends them only to delegations) | `install_organization_agent`, `install_root_agent`, `install_resource_agent` | `POST /v1/organizations/{organization}/agent-installations` |
| Give it API access: a client grant on each registered API (replaces the API's grants: list them first) | `list_api_clients`, `set_api_clients` | registered APIs |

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

`authz` is `createAuthorizationClient` from `@pontive/pontkit-server/authorization` (credential
holding `sys:authz:check`). Use `checkBatch`, `listAccessible` and `filterAccessible` the same way.

## Rules

- Never hand a user's refresh token or a client secret to a model or log it.
- Scopes are consent; the roles of both the user and the agent's installation decide.
- A suspended installation or a revoked grant stops the agent at its next check.
- Organizations can block or allow third-party clients and agents (`client-policy` routes).
