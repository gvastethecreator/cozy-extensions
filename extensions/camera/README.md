# Camera View

Frame a subject from a new angle with a 3D camera preview.

![Camera View in Studio. Camera angle, height and live framing after a drag in the 3D preview](../../docs/images/camera.webp)

## Use it

1. In **Create → Camera View**, describe the subject in words. Leave the reference area empty.
2. Drag the preview to orbit. Scroll to zoom, or use the sliders. Generate when the angle looks right.

<details>
<summary>Watch the camera orbit the subject</summary>

![Watch the camera orbit the subject](../../docs/images/camera-motion.webp)

</details>

## Settings

An orbit of zero faces the subject. Raise elevation to look down. Adjust distance to change the crop.

## Permissions

- `workflows.contribute` — Add the workflow to Create.

## Limits

This workflow accepts no reference images. Studio still requires a provider with multi-reference support. The sliders work without WebGL. Use the preview to check the angle before generation.

## Version

Starter · [cozy.camera 1.0.6](extension.json) · Studio `>=0.3.0` · Extension API `^1.24.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

The UI bundles Three.js. See the MIT notice at `assets/THREE-LICENSE.txt` in the built package.
