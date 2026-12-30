# Report a problem

## A bug you can describe in public

[Open an issue](https://github.com/gvastethecreator/cozy-extensions/issues/new). Include the extension ID and version, Studio version, operating system, steps, expected result and what happened instead. State whether the problem affects a catalog install or a local build. Use a synthetic example.

## A possible vulnerability

Keep the details private. For a flaw that affects Studio or an extension running in Studio, follow [Cozy Studio's private reporting instructions](https://github.com/gvastethecreator/cozy-studio/blob/v1.0.0-beta.2/SECURITY.md). Identify this repository and the affected version. Include the smallest safe reproduction and describe which data or operations are at risk.

For a repository-only issue, ask the maintainer for a private channel before sharing details. Do not post secrets, exploit instructions, personal paths, Library files or unedited logs in public.

## Before you turn on code

Review the source, version and requested permissions. An extension can run a Bun process and load a module in the Studio page. Studio checks calls through its API. These checks do not sandbox arbitrary code.

For an unexpected change, turn the extension off in **Settings → Extensions**. Keep the version and a sanitized description of the last action. If you exposed a credential, revoke it with its provider.
