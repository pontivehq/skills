![Pontive Skills: skills and plugins that teach AI coding agents to build on Pontive](./assets/banner.png)

# Pontive Skills

Skills and plugins that teach AI coding agents to build on [Pontive](https://www.pontive.com): sign-in
and sessions, organizations and roles, protected APIs and MCP servers, agents acting for users,
Supabase, app-builder previews, and migrating users from another provider. Every skill is grounded in
what Pontive ships and points to the live docs rather than copying them.

The skills follow the [Agent Skills](https://agentskills.io/specification) format
(`skills/<name>/SKILL.md`). The `pontive` plugin bundles all of them with Pontive's two MCP servers.

## Install

### Any agent: the skills

```sh
npx skills add pontivehq/skills                          # all skills; pick your agents when asked
npx skills add pontivehq/skills --skill pontive-nextjs   # one skill
npx skills add pontivehq/skills --list                   # see what is inside
```

[`skills`](https://github.com/vercel-labs/skills) installs into Claude Code, Cursor, Codex, GitHub
Copilot, Gemini CLI and many more. It installs the skills only, not the MCP servers.

### Claude Code: the plugin

```sh
/plugin marketplace add pontivehq/skills
/plugin install pontive@pontive
```

Or from a shell: `claude plugin marketplace add pontivehq/skills`, then
`claude plugin install pontive@pontive`. The plugin adds every skill and both MCP servers. Run `/mcp`
and authenticate the `pontive` server to sign in to Pontive.

### Codex

```sh
codex plugin marketplace add pontivehq/skills
codex plugin add pontive@pontive
```

### Cursor

The plugin is described by `.cursor-plugin/plugin.json`. It is not in the Cursor Marketplace yet.
A team admin can import it in the Cursor dashboard (**Plugins & MCPs → New marketplace → Import from
a repository**, with `https://github.com/pontivehq/skills`), after which it installs from
**Customize** in the editor. The Cursor CLI can also add the repository as a marketplace:

```sh
cursor-agent plugin marketplace add https://github.com/pontivehq/skills
```

Then install `pontive` from `/plugin`. To add only the docs MCP server, open
`cursor://anysphere.cursor-deeplink/mcp/install?name=pontive-docs&config=eyJ1cmwiOiJodHRwczovL3d3dy5wb250aXZlLmNvbS9kb2NzL21jcCJ9`.

### GitHub Copilot CLI

```sh
copilot plugin marketplace add pontivehq/skills
copilot plugin install pontive@pontive
```

## Skills

| Skill | Use it to |
| --- | --- |
| `pontive-start` | Start with no Pontive account: an unclaimed development instance from `npx pontive@latest init` or one API call, and the claim link |
| `pontive-nextjs` | Add sign-in, sessions and the account menu to a Next.js App Router app |
| `pontive-react` | Add sign-in and protected routes to a React single-page app (Vite) |
| `pontive-vue` | Add sign-in, sign-up and the account menu to a Vue 3 single-page app (Vite, Vue Router) |
| `pontive-nuxt` | Add sign-in, server sessions and the account menu to a Nuxt 4 app, and call your API from the server |
| `pontive-tanstack-start` | Add sign-in, server sessions and the account menu to a TanStack Start app, and call your API from a server function |
| `pontive-express` | Server-side sign-in and sessions in Express, plain Node, Hono, Workers, Bun or Deno |
| `pontive-python` | Protect a FastAPI, Flask or Django API or an MCP server, sign users in with a server-side session, check permissions, with the `pontive` package |
| `pontive-go` | Protect a Go API (net/http, chi, echo, gin) or MCP server, sign users in with a server-side session, check permissions, with `pontive-go` |
| `pontive-protect-api` | Accept only Pontive access tokens issued for your API, in TypeScript, Python or Go, and decide and charge a paid route in one request |
| `pontive-protect-mcp-server` | Make Pontive the authorization server of your MCP server, with per-tool scopes, a person's approval before destructive tools, and a decision that charges each paid tool call |
| `pontive-organizations-and-roles` | Organizations, roles, permissions, `org_id`, the claims template and fine-grained checks; each B2C user's own organization, what a B2B sign-up creates, and the one-way upgrade from B2C to B2B |
| `pontive-agents-and-delegation` | Agents with their own identity, installations, delegation and token exchange, a person's approval before an agent acts (CIBA included), their paid calls decided and capped, why one was refused (`explain_access`), and how many an organization may install |
| `pontive-billing` | AI credits pricing from the `ai_credits_starter` catalog template, usage events, check and consume from a verified token (`fromToken`), usage per member and agent, pricing per installed agent, and actor limits that cap an agent's or a member's spend |
| `pontive-supabase` | Supabase trusts Pontive tokens; row-level security on `org_id` |
| `pontive-builder-previews` | Sign-in in Lovable, v0, Vercel, Replit, Bolt and CodeSandbox previews |
| `pontive-migrate` | Move users, hashes, TOTP and organizations from Auth0, Clerk, Supabase, Firebase, Cognito or NextAuth |

The same skills are listed for agents that discover skills over HTTP at
[`https://www.pontive.com/.well-known/agent-skills/index.json`](https://www.pontive.com/.well-known/agent-skills/index.json).
This repository is their single source.

## MCP servers

The plugin configures both (`.mcp.json`, and `mcp.json` for agents that read the
[agent-plugins.org](https://agent-plugins.org/) format):

| Server | URL | Sign-in | What it does |
| --- | --- | --- | --- |
| `pontive` | `https://mcp.pontive.com/mcp` | OAuth (your Pontive account) or a secret key | Configures your instances: apps, APIs, roles, permissions, organizations, users, agents, webhooks. Never reveals a secret. Also has the docs tools. |
| `pontive-docs` | `https://www.pontive.com/docs/mcp` | None | `search_docs`, `get_doc`, `list_docs`, `get_integration_guide`, and the prompts *Add Pontive sign-in to this app* and *Protect this API with Pontive*. |

To add them without the plugin:

```sh
claude mcp add --transport http pontive https://mcp.pontive.com/mcp
claude mcp add --transport http pontive-docs https://www.pontive.com/docs/mcp
codex mcp add pontive --url https://mcp.pontive.com/mcp && codex mcp login pontive
codex mcp add pontive-docs --url https://www.pontive.com/docs/mcp
```

Cursor, VS Code, a secret key instead of OAuth, and read-only mode:
[the Pontive MCP server](https://www.pontive.com/docs/guides/pontive-mcp-server) and
[the docs MCP server](https://www.pontive.com/docs/guides/docs-mcp-server).

**What the plugin sends where.** The skills are text and run nothing. The `pontive` MCP server sends
each tool call to Pontive's management API as you (OAuth) or as your secret key's service account;
the `pontive-docs` server receives your docs searches. Neither receives your code unless the agent
puts it in a tool call. [Privacy policy](https://www.pontive.com/legal/privacy).

## Your project's `AGENTS.md`

[`snippets/AGENTS.md`](./snippets/AGENTS.md) is a short "Using Pontive" block to paste into an app's
`AGENTS.md` (read by Codex, Cursor, Lovable, Claude Code and others): where the docs and MCP servers
are, the package names and the rules that matter most.

## Contributing

Each skill is one `SKILL.md` under 500 lines: frontmatter `name` (the folder's name) and a
`description` that says when to use it, then the steps, the code an agent needs inline, and links to
the docs' `.md` pages. Check every fact against the shipped SDKs and APIs. `node scripts/check.mjs`
validates the frontmatter and manifests and checks every docs link; CI runs it on each push.

Publishing to the plugin directories is tracked in [PUBLISHING.md](./PUBLISHING.md).

## License

[MIT](./LICENSE)
