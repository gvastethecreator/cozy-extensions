---
name: remaster
description: "Use Remaster for damage or lost detail. Choose Relight for a change of light alone."
---

# Remaster

## Requirements

Add the original picture as the first reference. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for remaster. Check enabled state and parameters. Start from its defaults. Use `remaster(fidelity, lighting=Preserve Lighting, text=Keep Original)` for the recipe settings.
2. Start with high fidelity. Preserve lighting and keep original text for a repair.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=image_edit, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=image_edit, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Compare fine print and faces with the original. If the result invents detail, narrow the request and keep the source. Offer a side-by-side review.
