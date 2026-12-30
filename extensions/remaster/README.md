# Remaster

Restore a worn image or reinterpret it in another style.

![Remaster in Studio. Source image with restoration styles and the fidelity slider](../../docs/images/remaster.webp)

## Use it

1. In **Create → Remaster**, attach the original first. Its shape sets the aspect ratio.
2. For a repair, keep the original text and lighting. Generate a copy and compare small print and faces.

## Settings

Set fidelity to 50 or higher for restoration. Lower values give the provider more freedom to reinterpret the source.

## Permissions

- `workflows.contribute` — Add the workflow to Create.

## Limits

Choose a multi-reference provider. A repair can invent missing detail. Keep the original for comparison.

## Version

Starter · [cozy.remaster 1.1.1](extension.json) · Studio `>=0.3.0` · Extension API `^1.38.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)
