---
name: timeline
description: "Use Timeline Frame for the moment before or after a picture. Choose Animation Sequence for a whole loop."
---

# Timeline Frame

## Requirements

Choose one keyframe or use Create from prompt for the first frame. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for timeline. Check enabled state and parameters. Start from its defaults. Use `timeline(direction=forward, timeDeltaLabel=Seconds, motionAmount=Subtle)` for the recipe settings.
2. Choose After and describe one small change. Keep the camera steady for a continuous shot.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_generate, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Compare positions and lighting with the keyframe. If the frame is still loading, wait or select it again. Offer to use the approved result as the next starting point.
