# Publishing checklist

Where this repository can be listed, how each directory takes submissions, and what is still missing.
Nothing here has been submitted. Researched on 2026-12-03 from each directory's own docs (linked);
re-check them before submitting, since several changed in 2026.

Shared gaps first, since most directories ask for them:

- [ ] **Terms of service URL.** None is published: `https://www.pontive.com/legal/privacy` exists,
      `/legal/terms` answers 404. OpenAI (with MCP) and Cursor require one.
- [ ] **Support contact** (an email or URL) for Anthropic's connector and OpenAI's submission.
- [ ] **The Pontive MCP server resolves publicly.** `mcp.pontive.com` is not in public DNS today
      (NXDOMAIN on 2026-12-03), so a reviewer installing the plugin cannot reach it. The docs MCP
      server, `https://www.pontive.com/docs/mcp`, is live.
- [x] MIT licence, README over 40 words, `homepage`/`repository`/`license` in every manifest.
- [x] Square icon (`assets/icon.png`, 1024 × 1024) and SVG logo (`assets/pontive-logo.svg`).
- [x] No hooks, no secrets, no binaries other than the icon.

## 1. Anthropic's plugin directory (Claude)

- **How:** the developer portal, https://claude.ai/directory/manage → *Submit new* → *Plugin bundle*
  → source (this repo, branch `main`) → *Validate* → listing details (read from `plugin.json` and the
  README) → data-handling questions → compliance (contact email, four acknowledgements) → submit for
  review. Later pushes are picked up automatically.
  Sources: https://claude.com/docs/plugins/submit, https://claude.com/docs/directory/publish
- **Who:** a paid Claude plan; on Team or Enterprise an Owner. The GitHub account connected must be able
  to push to `pontivehq/skills`. The first organization to submit a repo folder owns the listing.
- **Blocking checks** (https://claude.com/docs/plugins/pre-submission-checklist): README ≥ 40 words ✓,
  licence ✓, kebab-case name without reserved words (`pontive`) ✓, remote MCP servers `type: http`
  on `https://` ✓, no secrets ✓, no `.DS_Store` ✓, all files inside the plugin folder ✓. A security scan
  and a human review follow.
- **Local check:** `claude plugin validate . --profile directory` (Claude Code 2.1+) passes with
  nothing to report, and `claude plugin validate .claude-plugin/marketplace.json` passes.
- **MCP servers:** Anthropic also asks for each remote MCP server to be submitted as a **connector**
  and paired with the plugin (https://claude.com/docs/connectors/building/submission). That needs a
  privacy policy URL ✓, a documentation URL ✓ (`https://www.pontive.com/docs/guides/pontive-mcp-server`),
  a support contact ✗, an icon ✓, 1–5 categories, a `title` and a `readOnlyHint` or
  `destructiveHint` on every tool (the Pontive MCP server's catalog sets the hints; check the titles),
  and OAuth by DCR or CIMD ✓ with `https://claude.ai/api/mcp/auth_callback` and any-port loopback
  redirects admitted (https://claude.com/docs/connectors/building/authentication).
- **Policies:** Directory Terms https://support.claude.com/en/articles/13145338, Directory Policy
  https://support.claude.com/en/articles/13145358.

## 2. `anthropics/claude-plugins-official`

- **Does not take pull requests** for third-party plugins: its README sends submissions to
  claude.ai/directory/manage, and a workflow closes external PRs
  (https://github.com/anthropics/claude-plugins-official). Its `marketplace.json` is being phased out
  for third-party plugins (https://code.claude.com/docs/en/plugins/publish.md).
- **Action:** none beyond section 1.

## 3. OpenAI's plugin directory (Codex and ChatGPT)

- **How:** upload a ZIP at https://platform.openai.com/plugins (*Upload new or existing plugin*), as
  **Skills only** or **With MCP**. Needs the Owner role or *Apps Management Write*, and individual or
  business identity verification. One review at a time; results by email; publish once approved.
  Sources: https://developers.openai.com/codex/submit-plugins.md,
  https://developers.openai.com/plugins/deploy/submission.md
- **Manifest** (`.codex-plugin/plugin.json`): `name` ✓, `version` ✓, `description` ✓, `author.name` ✓,
  `interface` with `displayName` (≤ 30) ✓, `shortDescription` ✓, `longDescription` ✓,
  `developerName` ✓, `category` ✓, `capabilities` ✓, `composerIcon` ✓ and `logo` ✓ (SVG accepted,
  square, ≥ 48 px). No hooks ✓.
- **One MCP server per plugin.** This plugin bundles two. Decide before submitting: submit **Skills
  only** (simplest; none of the URLs below needed, but MCP cannot be added to that listing later), or
  a variant with only the `pontive` server.
- **With MCP also needs:** website ✓, support ✗, privacy ✓ and terms ✗ URLs; 5 positive and 3 negative
  test cases; a demo video URL and release notes; a reviewer test account without MFA; domain
  verification at `/.well-known/openai-apps-challenge`; OAuth by DCR or CIMD (bearer keys are
  rejected); and a UserInfo endpoint returning `email` with `email_verified: true` for the `openid
  email` scopes (https://developers.openai.com/plugins/guides/submit-claude-plugin.md).

## 4. Cursor Marketplace

- **How:** the application form at https://cursor.com/marketplace/publish, one application per plugin.
  Every listing and every update is reviewed by hand; Cursor says it works with a small group of
  partners first. Cursor's docs now live under https://docs.grok.com/build/agents-window/plugins.
- **Requirements** (https://docs.grok.com/build/agents-window/reference/plugins): a public repository
  and an open-source plugin ✓, `.cursor-plugin/plugin.json` with `name` ✓, a logo by relative path ✓,
  a README on use and configuration ✓, relative manifest paths without `..` ✓, every `${VAR}` in the
  MCP config declared (none used) ✓.
- **Publisher terms** (https://cursor.com/marketplace-publisher-terms): permissive licence ✓, your
  terms and privacy policy visible to users (terms ✗), ask for a re-index after changes, security
  reports to Cursor's legal contact.
- Reviewers have reportedly asked for a `SECURITY.md` too (forum reports, not in the docs).

## 5. cursor.directory (now grok-build.directory)

- **How:** a web form, https://grok-build.directory/plugins/new: sign in with GitHub, X or Google and
  paste the repository URL. It detects `skills/*/SKILL.md` and `.mcp.json` itself. An automatic
  security scan feeds an admin moderation queue. Source: https://github.com/cursor/community-plugins
  (README; the site moved from cursor.directory).
- **Requirements:** none documented beyond a public repository in that layout ✓.

## 6. skills.sh

- **How:** automatic. A repository appears on the leaderboard from the anonymous telemetry of
  `npx skills add <owner>/<repo>`, ranked by installs; there is no form
  (https://skills.sh/docs/faq). Telemetry counts only repositories GitHub confirms are public.
- **Requirements:** a public repository ✓, `SKILL.md` frontmatter `name` and `description` ✓ in a
  discovered layout (`skills/<name>/`) ✓ (https://github.com/vercel-labs/skills/blob/main/docs/creating-skills.md).
- **Action:** once public, `npx skills add pontivehq/skills` with telemetry on lists it. Optional badge:
  `https://skills.sh/b/pontivehq/skills`.
