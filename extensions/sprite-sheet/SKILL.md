---
name: sprite-sheet
description: "Use Sprite Sheet for one illustrated grid. Choose Sprite Atlas for reviewed rows and an export manifest."
---

# Sprite Sheet

## Requirements

Use a source image to preserve its style. Check `studio_providers()` for a ready provider that supports this task.

## Steps

1. Read `studio_recipes(id)` for spritesheet. Check enabled state and parameters. Start from its defaults. Use `spritesheet(view=Side Scroll, grid=2x2, style, background)` for the recipe settings.
2. Choose a side view and a two by two grid. Without a source, set both view and style explicitly.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=sprite_sheet, recipeId, recipeParams, prompt, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. A direct request for exactly these images is consent. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=sprite_sheet, recipeId, recipeParams, prompt, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. This uses provider resources. Confirm paid credits separately. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Count the cells and compare margins, scale and feet. If frames merge, simplify the action or request fewer cells. Offer an atlas when the target needs exact slicing.
