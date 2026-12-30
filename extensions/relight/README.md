# Relight

Move the key light in a picture while keeping the subject in place.

![Relight in Studio. Golden hour preview with the key light moved above the subject](../../docs/images/relight.webp)

## Use it

1. Open **Create → Relight**. Choose a provider with precise edits, such as a compatible Google or ChatGPT model. Add the source first.
2. Try **Softbox**. Move the key light, generate a copy and check the shadows and lettering.

<details>
<summary>Watch the light move across the picture</summary>

![Watch the light move across the picture](../../docs/images/relight-motion.webp)

</details>

## Settings

Adjust color, intensity and softness. Turn on the light guide for the optional **Relief** preview.

## Permissions

- `workflows.contribute` — Add the workflow to Create.
- `workflows.pixels` — Read the input and guide for the lighting preview.
- `runtime` — Manage the optional local model files.

## Limits

Local depth needs a separate 99 MB [model](runtime/depth.json). Basic lighting works without it. The preview estimates depth and cannot predict the exact shadows.

## Version

Starter · [cozy.relight 1.0.4](extension.json) · Studio `>=0.3.0` · Extension API `^1.37.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)
