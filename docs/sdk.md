# Extension SDK and manifest

The workflow template [Poster](../templates/workflow) adds a workflow to Create. See the [build exercise](quick-start.md) to run the builder locally.

## What Studio reads

Studio reads `extension.json` before it starts extension code. The [Poster manifest](../templates/workflow/extension.json) shows the shape. The [Studio parser](https://github.com/gvastethecreator/cozy-studio/blob/v1.0.0-beta.2/packages/shared/src/extensionApi/manifest.ts) defines the fields and allowed values.

| Field | What to put there |
| --- | --- |
| `schemaVersion`, `kind` | Use `1` and `"code"`. |
| `id`, `version` | Choose a stable ID such as `example.hello` and a release version. Use lowercase letters, digits and hyphens in dot-separated parts. |
| `title`, `description`, `labels.es` | Give the name and purpose in English. Put the Spanish title and description under `labels.es`. |
| `studio` | Set the range of Studio application versions that can load the extension. |
| `code.studioApi` | Set the API range separately. Require the newest API feature you use. Beta 2 provides 1.44.0. |
| `code.server`, `code.ui` | Name the built JavaScript paths. For a UI, set `entry` and use mode `module`. A preset alone needs neither entry. |
| `code.permissions` | Request only the Studio operations you use. Explain each one in the README. |
| `code.mcpToolPrefix`, `code.tools` | Give each tool a unique prefixed name, access level, description and relative input schema path. |
| `code.contributes` | Declare the surfaces you add. Examples include `rail`, `workflows`, `libraryActions` and `providerPresets`. |
| `code.runtime` | Point to the catalog of optional model or runtime files. See [local depth](../extensions/shared/depth). |

File paths are relative to the built extension. For `ui/index.js` the build looks for `ui/index` with a source extension of `.ts`, `.tsx`, `.js` or `.jsx`. Keep assets under the [copied directories](../tools/build.ts).

## Server and UI

The [SDK](../sdk/src/index.ts) re-exports Studio's [API types](https://github.com/gvastethecreator/cozy-studio/tree/v1.0.0-beta.2/packages/shared/src/extensionApi). It supplies four helpers.

- **defineServer** receives `ctx` once per process start. Return routes, tools, workflows and any lifecycle hooks. Stop child processes in `stop`. Use `ctx.storage` for extension data and `ctx.settings` for settings.
- **defineUi** receives `host`. Register English and Spanish messages and return views or workflows. Use [Studio components](../sdk/src/react.ts) and scoped CSS. Studio supplies React, the JSX runtimes and React DOM. Keep them external.
- **defineTool** wraps a handler. Match the manifest name, validate arguments and check the current state before a write.
- **defineWorkflow** wraps a pure spec builder. Share it between the UI and server as [Poster](../templates/workflow/shared/poster.ts) does.

Use Studio's theme tokens. Set panel spacing with `var(--gutter, 12px)` and inner padding with `var(--panel-inset, 12px)`.

## Agent tools

Use a lowercase prefix ending in an underscore. Reserve `studio_` and `page_` for Studio and leave `wizard_` to Prompt Wizard. Studio checks `read`, `organize` or `write` access before dispatch. The extension still needs the corresponding permissions.

Throw the SDK's `ToolError` with a lowercase code, safe message and status. The supported statuses are 400, 404, 408, 409 and 413. Include only safe information in the optional details.

## Create workflows

Declare `workflows.contribute` and add an entry to `code.contributes.workflows`. Follow the [Poster manifest](../templates/workflow/extension.json).

1. Use `publisher.name/recipe` as the recipe ID. Bare names belong to first-party workflows. Supply localized labels, parameter schema and version, tasks and a reference limit.
2. Choose a category, icon and optional 4∶3 card under `assets/`. Declare required provider features and image capacity in `requires`.
3. Register the same recipe ID in both bundles. The [view](../templates/workflow/ui/index.tsx) edits the prompt and parameters. Use `generationIssue` for a localized fix before submission. Repeat the check in the builder for server calls.
4. Keep `buildSpec` free of I/O, clocks and randomness. Return the task, prompt and a role for each reference in order. Studio also accepts negative text, directives, quality, dimensions and conditional instruction fields. Studio selects the provider, model and output.
5. Set `mcp` to `generate` for direct agent generation with a server builder. For `ui-only`, check `runOperations` first. [Sprite Atlas](../extensions/sprite-atlas) and [Animation Sequence](../extensions/animation-sequence) support saved runs through `studio_plan_run` and `studio_run`.

### Wildcards

From API 1.43, list model-facing text in `instructionFields`. Examples include `subjects[selected]` and `cellPrompts[grid*]`. Leave out IDs, file names and options. For conditional fields, set `conditionalInstructions` and return only the active paths in the proposal. An empty selection leaves the prompt and exclusions.

Studio can request a proposal before it resolves the inputs. Keep the prompt separate and build the final text from the resolved values. Independent fields count separately. **Every combination** allows up to 16 jobs. Use `InstructionEditor` for the same wildcard controls as Create.

### ComfyUI presets

Declare `providers.presets`. List preset IDs, localized labels and file paths in `providerPresets` under `code.contributes`. Set `modelSets` to the path of the [file catalog](../extensions/comfyui/models/catalog.json). Pin each file's name, models folder, URL, size, SHA-256, license and commercial terms.

A [preset](../extensions/comfyui/presets/sd15-quick.cozy-provider.json) describes the graph and its task, profile, version, memory estimate and license. Map each loader input to its folder and accepted names in preference order. Studio checks the connected server for matching names. A matching name alone cannot verify file contents.

## Instructions that ship

- [usage.json](../templates/workflow/usage.json) appears in Settings. Use schema version 1 and two to four steps per language. Start with where to click. Keep each action within 90 characters.
- [SKILL.md](../templates/workflow/SKILL.md) tells agents how to operate the extension. Match the folder name and quote the description on one line. Keep **Requirements**, **Steps** and **Review**. Number steps from one.
- In the skill, reserve inline code for calls. Write `name(field, field=choice)` to list keys and enum values. Include required fields. Recipe keys describe settings. The [checker](../tools/skill.ts) validates the notation against local schemas. Review meaning and runtime requirements separately.

On the local bridge, call `studio_extensions` with `code` set to true. Then set `skill` to the enabled extension ID. Check the version and live schema before use. Treat the guide as advice. A `contributes.helpers` entry suggests wording for prompts.
