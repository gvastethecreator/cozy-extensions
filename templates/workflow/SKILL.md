---
name: workflow
description: "Use the poster workflow to try a calm or bold mood. Use the default workflow for a plain image."
---

# Workflow Template

## Requirements

Check that the user enabled the workflow and selected a ready provider. A reference image is optional.

## Steps

1. Read `studio_recipes(id)` for example.workflow-template/poster. Choose `example.workflow-template/poster(mood=calm)` or `example.workflow-template/poster(mood=bold)`.
2. Preview `studio_plan_generation(workspaceId, recipeId, prompt, tags, collection)` with the chosen settings. Resolve open choices. Confirm paid credits separately.
3. A direct request for these exact images is consent. Send the approved inputs to `studio_generate(workspaceId, recipeId, prompt, tags, collection, requestId)`. Use a new request ID that starts with batch-. Check `studio_batch(batchId)`.

## Review

Compare the mood with the prompt. If the workflow is off, ask the user to check Settings → Extensions. Ask before generating a variation.
