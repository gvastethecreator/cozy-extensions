---
name: visual-perception
description: "Use Visual Perception for depth, normals or segmentation. Choose Cutout for a ready-to-save transparent subject."
---

# Visual Perception

## Requirements

Attach the source image at its original framing. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for visual-perception. Check enabled state and parameters. Start from its defaults. Use `visual-perception(mode=depth, depthRange=auto)` for the recipe settings.
2. Choose Depth with automatic range. Request lossless PNG output. Keep the source aspect ratio. For depth without units use `relative-depth()`. For one object use `object-mask(x, y)` with a point inside it, each coordinate from 0 to 1000.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_edit, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, outputFormat=png)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_edit, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, outputFormat=png, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Check near and far ordering and align edges over the source. If edges shift, check the crop and output size. Offer a normals map for the same view.
