---
name: character-lab
description: "Use Character Lab for a pose or variation of one character. Choose a sheet for a full turnaround."
---

# Character Lab

## Requirements

For poses, describe the character or use a clear reference. Effects require a source image. Check `studio_providers()` for a ready provider that supports this task. Put the identity image first.

## Steps

1. Read `studio_recipes(id)` for character-lab. Check enabled state and parameters. Start from its defaults. Use `character-lab(mode=poses, actionId, subject)` for the recipe settings.
2. For a front pose choose Poses and the front view. Describe the subject once and keep additional instructions about the pose short. Set actionId to poses:front.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

If an action is unavailable, reselect it in its own mode. Check hands, costume and facing direction. Offer the matching back pose.
