---
name: animation-sequence
description: "Use Animation Sequence for a walk cycle or GIF. Use Timeline Frame for a single adjacent moment."
---

# Animation Sequence

## Requirements

Use a workspace, motion description and optional identity reference. Check `studio_providers()` and read the saved workflow run procedure in Studio’s workflows-and-recipes guide.

The run saves its wildcard choices for the prompt, identity and motion. Resume by run ID to keep them. To draw again, plan and start a new run from the original templates.

## Steps

1. Read `studio_recipes(id)` for animation-sequence and check runOperations. List existing work with `studio_plan_run(workspaceId, recipeId)`. Reuse the requested run.
2. For a new plan use `animation-sequence(motionPreset=sideview-walk)` as settings. Walk loops six frames at 6 fps. Keep a single identity image, a stable background and room around the feet. For custom timing choose Free and use `animation-sequence(frameCount, fps, cyclic)`. Preview `studio_plan_run(workspaceId, recipeId, prompt, settings, selection)` with providerId, model, referenceIds, tags and collection in selection.
3. Start only the approved plan with `studio_run(workspaceId, recipeId, action=start, prompt, settings, selection, planId)`. This saves a run without spending.
4. Read `studio_plan_run(workspaceId, recipeId, runId)`. Review the current step, dependencies, usage and cost. A direct request for this exact step or retry is consent. With approval use `studio_run(workspaceId, recipeId, runId, action=continue, stepId, planId, confirmed)` with confirmed true. Get separate credit approval. Each dispatch uses the provider.
5. Repeat step 4 after completion or timeout. Never duplicate a running step. For a failed step fix the cause and review again before an approved `studio_run(workspaceId, recipeId, runId, action=retry, stepId, planId, confirmed)`.
6. On completion use `studio_run(workspaceId, recipeId, runId, action=export, format)` with gif. Report a Library save only when resultId is present. If viewRequired is returned, open the saved run in Create and download the file there.

## Review

Play the loop through its seam. Check feet for sliding and the face for changes. Use `studio_run(workspaceId, recipeId, runId, action=attach, stepId, imageId)` for an approved replacement before export. WebM downloads require the saved run in Create.
