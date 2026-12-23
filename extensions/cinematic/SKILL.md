---
name: cinematic
description: "Use Cinematic Storyboard to plan a sequence as a grid. Choose Timeline Frame to extend a single shot."
---

# Cinematic Storyboard

## Requirements

Write three short beats in order. Add a reference when continuity matters. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for cinematic. Check enabled state and parameters. Start from its defaults. Use `cinematic(frames=3, rows, cols, lens, tone)` for the recipe settings.
2. Select three frames. Match the grid to the scene count and keep the same lens and tone unless the story calls for a change.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Read the grid in order. If scenes merge, give each a distinct action. Offer a full image of the strongest shot.
