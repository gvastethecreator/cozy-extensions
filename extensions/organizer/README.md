# Organizer

Review proposed collections and tags before changing the Library.

![Organizer in Studio. Plan settings for an illustrated workspace](../../docs/images/organizer.webp)

## Use it

1. Open **Organizer** from the sidebar or send a selection from the Library. Choose a workspace and preview groups from prompts and tags.
2. Open **Edit** on a card. Remove outliers or uncheck a collection. Choose **Tidy** only after review. Use **History** to finish or undo a run.

## Settings

In **Plan settings**, give guidance or choose **Use my lists**. Workspace tags come first. A zero limit for new tags skips the lists.

## Permissions

- `storage` — Keep plans, settings and run history.
- `catalog.read` — Read the workspace pictures and tags for the preview.
- `catalog.organize` — Change tags and collection membership.
- `runtime` — Manage the optional local model files.
- `wildcards.read` — Suggest tags from lists you select.

## Limits

Up to 500 pictures per plan. Text grouping needs no provider. Optional image analysis needs local files. Undo restores tags and membership but leaves new collections empty.

## Version

Optional · [cozy.organizer 0.5.8](extension.json) · Studio `>=1.0.0-beta.2` · Extension API `^1.32.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

## Control the suggestions

**New tags per image** accepts 0–10. Literal phrases from the selected wildcard lists can fill the remaining slots up to 200 tags. Spaces become hyphens. Templates and nested references stay out. If a list disappears, remove its ID from the selection.

The [local model choices](runtime/catalog.json) need about 1.55 or 2.95 GB for model and projector, plus the engine. Upgrading from 0.1.0 requires review of `runtime` and `wildcards.read`. If a run stops before the first edit, review the plan again. After a partial change, use **History**.
