# Prompt Wizard

Save prompts, discuss a reference or improve wording in Create.

![Prompt Wizard in Studio. Project library and prompt tools](../../docs/images/prompt-wizard.webp)

## Use it

1. Open **Prompt Wizard** in the sidebar. Choose a project, start a session and attach a Library picture. Check the provider before requesting analysis.
2. To improve text in Create, review the proposed wording. Check names and quotes. Use **Undo** to restore the earlier prompt.

## Settings

Choose the provider, model and optional wording instruction in Prompt Wizard settings. Search the shelf to reuse saved prompts.

## Permissions

- `storage` — Save projects, prompts and chat history.
- `catalog.read` — Read pictures and metadata from the Library.
- `catalog.organize` — Organize Library images from the extension.
- `images.process` — Ask Studio to process images locally.
- `runtime` — Manage the optional local model files.
- `analysis.run` — Request analysis through Studio.
- `generation.submit` — Submit an image request for Studio to review.

## Limits

Enhancement uses provider quota. Local analysis needs a separate model. Generating an image is a separate request. Keep the original prompt if the suggestion changes your meaning.

## Version

Optional · [cozy.prompt-wizard 0.2.8](extension.json) · Studio `>=0.3.0` · Extension API `^1.42.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

## Local files and tools

The two [model choices](runtime/catalog.json) need about 30.7 or 32.9 GB for both shards and the vision projector, plus the engine. Review available space before downloading.

See [analysis and chat tools](docs/agents.md) and the [decision on saved prompts](docs/adr/0020-prompt-wizard-chat.md).
