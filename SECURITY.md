# Security

These skills and plugins are instructions that AI coding agents read and act on. A change that points an agent at the wrong host, MCP server or command is a security issue, not a docs bug.

## Reporting a vulnerability

Report privately through GitHub: **Security → Report a vulnerability** on this repository. Please do not open a public issue.

Include what an installing agent would be led to do, and the file and line. We aim to acknowledge reports within three working days.

## What protects this repository

- `main` is protected: every change goes through a reviewed pull request, CI must pass, and history cannot be rewritten.
- CI (`scripts/check.mjs`) refuses any URL in a skill, the AGENTS.md snippet or a plugin manifest outside Pontive's own hosts.
- Pontive's website serves these skills only from a reviewed copy, so a change here reaches `/.well-known/agent-skills` only through another review.

For Pontive's services themselves (the MCP server, APIs, sign-in), use the same reporting channel.
