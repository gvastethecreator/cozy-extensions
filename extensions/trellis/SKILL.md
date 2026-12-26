---
name: trellis
description: "Use Make 3D model for a textured GLB from one object. Use Character Sheet for drawing multiple views."
---

# TRELLIS.2

## Requirements

Use one Library image of a single object on a transparent background. The model ignores prompt text. Check `studio_providers()` for a ready provider that supports this task. Check the separate node and model downloads, access and licenses in the TRELLIS.2 README in the extension repository before setup. Local inference uses GPU time.

## Steps

1. Read `studio_recipes(id)` for cozy.trellis/model. Check enabled state and parameters. Start from its defaults. Use `cozy.trellis/model()` for the recipe settings.
2. Select the tested local provider with model output and the TRELLIS.2 512 preset. Read `studio_comfy()` and check missing nodes and models first.
3. For open choices or paid credits preview `studio_plan_generation(workspaceId, providerId, model, task=model_generate, recipeId, recipeParams, referenceIds, count, tags, collection)` with one output and the target workspace. Review usage, filing and any warnings.
4. Check that the user requested this model. Obtain required provider approval IDs as in the Studio generation guide. Send the authorized inputs to `studio_generate(workspaceId, providerId, model, task=model_generate, recipeId, recipeParams, referenceIds, count, tags, collection, requestId)` with a new requestId starting with batch-. Local generation uses GPU time. After a timeout repeat with the same requestId and identical input. Check `studio_batch(batchId)` before any retry.

## Review

Rotate the GLB in the Library 3D view. Check the back and silhouette. Missing files can mean incorrect folder registrations. Ask the user to check those and restart ComfyUI after changes. Offer GLB export.
