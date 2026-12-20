# Cozy Extensions agent rules

This repository is public. Read these rules before you change anything.

## Public repository

- Never commit secrets, tokens or keys, including release signing keys.
- Never commit absolute local paths, user names, email addresses, real Library data, plans or test runs made from real data, screenshots of a real Studio, or transcripts. `bun run check` scans for paths, emails and keys; keep it passing.
- Fixtures and samples stay synthetic. Use ids like `example.hello`.
- Never name style packs, style catalog ids or private projects.
- Build output (`dist/`, `packs/`), local data, model files and helper builds stay out of git.

## The contract

- The Extension API contract lives in Cozy Studio, `packages/shared/src/extensionApi`. Change it there, never with a copy here. The SDK only re-exports its types and adds `defineServer`, `defineUi`, `defineTool` and `defineWorkflow`.
- An extension talks to Studio only through `ctx` (server) and `host` (UI). Never read Studio's database, Library folders or settings files directly.
- Declare every permission an extension uses in `extension.json`. Studio refuses any `ctx` call outside the granted list.
- Tool names start with the extension's `mcpToolPrefix`. `studio_` and `page_` belong to Studio. Only Prompt Wizard uses `wizard_`. It needs a Studio version that has released that prefix.
- An extension keeps its data in `ctx.storage` and its settings in `ctx.settings`, never elsewhere.
- The UI never bundles React; the build keeps it external and Studio supplies one copy. Style with Studio's CSS tokens scoped to the view's root.
- A server that starts helper processes stops them in `stop()`.

## Trust

- Studio installs every code extension turned off. Only the user turns one on. Agents never install, enable, approve or remove a code extension; Studio refuses those calls.
- Adding a permission in a new version makes Studio ask the user again. Keep permissions minimal.
- Release signing is reserved; do not invent a key store or commit a key.

## Commands

Use Bun. `bun run check` before you hand work over; `bun run build` when an extension or the build tools changed. To test in Studio, run a separate dev Studio on spare ports with its own data, Library and images folders, never the user's running Studio.
