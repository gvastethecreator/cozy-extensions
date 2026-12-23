---
name: camera
description: "Use Camera View for a new composition from text. For an edit that must preserve a photo, use an image editing workflow."
---

# Camera View

## Requirements

Describe the subject in words. Leave image references empty. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for camera. Check enabled state and parameters. Start from its defaults. Use `camera(azimuth, elevation, distance)` for the recipe settings.
2. Set the orbit, elevation and zoom. Start at zero orbit for a front view and increase elevation to look down.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Check the horizon and visible faces. If the request rejects an image, remove the attachment. Offer a second angle after the framing works.
