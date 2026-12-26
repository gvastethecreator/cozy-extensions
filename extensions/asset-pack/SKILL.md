---
name: asset-pack
description: "Use Asset Pack for matching individual icons or props. Use Sprite Sheet for a grid of animation frames."
---

# Asset Pack

## Requirements

List the items in order. Optionally add one approved style image. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for asset-pack. Check enabled state and parameters. Start from its defaults. Use `asset-pack(subjects, selected, use=inventory, size, margin)` for the recipe settings.
2. Choose Inventory and select one named item at a time. Keep size and margins stable. The selected index starts at zero.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.
5. For existing results offer `assetpack_prepare(workspaceId, imageIds)` with 1–24 ordered images from one workspace. The user loads the proposal in Export and downloads the ZIP. Preparation spends nothing. Use different static PNG, JPEG or WebP images from one workspace, each up to 4,194,304 pixels. Load the proposal in Export within five minutes.

## Review

Check the smallest icon at actual size. If the artwork touches an edge, add transparent padding to the source first. The ZIP contains the three contact sheets.
