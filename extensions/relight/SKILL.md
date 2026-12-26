---
name: relight
description: "Use Relight for a different key light on an existing picture. Use Cutout for a transparent silhouette."
---

# Relight

## Requirements

Add the product photo as the first image. Check `studio_providers()` for a ready provider that supports this task. The optional Relief preview in Create needs the depth model download and light guide.

## Steps

1. Read `studio_recipes(id)` for relight. Check enabled state and parameters. Start from its defaults. Use `relight(preset=studio-soft, softness, intensity)` for the recipe settings.
2. In Create, choose Google or ChatGPT and start with Softbox. Place the light on one side and keep the crop and label unchanged.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_edit, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_edit, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Check for doubled shadows, clipped highlights and altered lettering. If relief is unavailable, check the guide and model or use basic lighting. Offer another angle for the light.
