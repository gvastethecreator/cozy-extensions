---
name: parallax
description: "Use Parallax Backgrounds for layers that scroll at different speeds. Choose a single landscape for a still."
---

# Parallax Backgrounds

## Requirements

Describe one scene and keep a shared horizon. Check `studio_providers()` for a ready provider that supports this task. Choose a provider that supports transparency for the overlays.

## Steps

1. Read `studio_recipes(id)` for parallax-backgrounds. Check enabled state and parameters. Start from its defaults. Use `parallax-backgrounds(layers, selected, horizon_y, focal_safe_zone)` for the recipe settings.
2. Start with an opaque back layer. Generate one layer at a time from back to front. Keep the foreground clear around the subject and use transparent overlays. Set outputBackground to transparent for overlays.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, outputBackground)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, outputBackground, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.
5. Offer `parallax_prepare(workspaceId, imageIds)` with 2–16 Library images, one per layer in back-to-front order. Use different static PNG, JPEG or WebP images from one workspace, each up to 4,194,304 pixels. Load the proposal in Export within five minutes. This free proposal leaves review and ZIP download to the user.

## Review

Check for seams and gaps while scrolling. If the plan fails, check that movement never decreases toward the front. Offer a scrolling preview before ZIP export.
