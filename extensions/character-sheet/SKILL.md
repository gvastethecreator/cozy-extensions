---
name: character-sheet
description: "Use Character Sheet for a reusable identity in several views. Choose Character Lab for one specific pose."
---

# Character Sheet

## Requirements

Use a short description of the face, clothing and proportions. An approved reference is optional. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for character. Check enabled state and parameters. Start from its defaults. Use `character(layout=Classic Turnaround, shot, focus)` for the recipe settings.
2. Choose Classic Turnaround and keep one outfit throughout. Show the whole body for a character intended to walk.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Compare the face, colors and costume across views. If they drift, simplify the outfit and use a single clear reference. Offer one approved view for animation.
