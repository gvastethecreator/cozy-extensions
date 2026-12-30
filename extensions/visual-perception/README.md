# Visual Perception

Turn a picture into a depth map, surface normals or an object mask.

![Visual Perception in Studio. Reference and sample normals with a provider compatibility warning](../../docs/images/visual-perception.webp)

## Use it

1. In **Create → Visual Perception**, add the source first. Keep its framing and choose a map. For **Segmentation → Points and boxes**, click a point or drag a box.
2. For one object, open **Object mask** in Create. Mark a point inside it. Review the overlay before you save the binary PNG.

## Settings

Use **Relative depth** for a near-to-far guide. For marks, move with the arrows and hold Shift for fine steps. Enter places a point or corner. Escape cancels.

## Permissions

- `workflows.contribute` — Add the workflow to Create.
- `workflows.pixels` — Show the mask over the original for review.

## Limits

Visual Perception needs perception maps and accepts up to four images. Object mask and Relative depth each need one image and precise edits. Check edges against the original. Depth has no physical units.

## Version

Starter · [cozy.visual-perception 1.1.5](extension.json) · Studio `>=0.3.0` · Extension API `^1.43.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

## Marks and masks

For geometric segmentation, use **Copy JSON** for `annotationsJson`. Coordinates range from 0 to 1000. Use `[y, x]` or `[ymin, xmin, ymax, xmax]`. Keep to 32 marks and 80 characters per label. The serialized directives must fit within 16,000 characters.

The agent recipes `object-mask` and `relative-depth` return drafts. For a mask, supply integer `x` and `y` from 0 to 1000. Resize to the source and threshold above 127. Review the overlay before use. Moving the point clears the previous review.
