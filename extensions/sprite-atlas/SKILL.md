---
name: sprite-atlas
description: "Use Sprite Atlas for aligned strips with exact cells. Choose Sprite Sheet for a quick single grid."
---

# Sprite Atlas

## Requirements

Use a workspace, motion description and optional identity reference. Check `studio_providers()` and read the saved workflow run procedure in Studio’s workflows-and-recipes guide.

The run saves its wildcard choices for the prompt and custom style. Resume by run ID to keep them. To draw again, plan and start a new run from the original templates.

## Steps

1. Read `studio_recipes(id)` for sprite-atlas and check runOperations. List existing work with `studio_plan_run(workspaceId, recipeId)`. Reuse the requested run.
2. For a new plan use `sprite-atlas(presetId, columns, cellWidth, cellHeight)` as settings. Choose the platformer character preset. Match cell size and columns to the game. The preset defines the rows, one per action. Set presetId to platformer-character. Preview `studio_plan_run(workspaceId, recipeId, prompt, settings, selection)` with providerId, model, referenceIds, tags and collection in selection.
3. Start only the approved plan with `studio_run(workspaceId, recipeId, action=start, prompt, settings, selection, planId)`. This saves a run without spending.
4. Read `studio_plan_run(workspaceId, recipeId, runId)`. Review the current step, dependencies, usage and cost. A direct request for this exact step or retry is consent. With approval use `studio_run(workspaceId, recipeId, runId, action=continue, stepId, planId, confirmed)` with confirmed true. Get separate credit approval. Each dispatch uses the provider.
5. Repeat step 4 after completion or timeout. Never duplicate a running step. For a failed step fix the cause and review again before an approved `studio_run(workspaceId, recipeId, runId, action=retry, stepId, planId, confirmed)`.
6. On completion use `studio_run(workspaceId, recipeId, runId, action=export, format)` with png. Report a Library save only when resultId is present. If viewRequired is returned, open the saved run in Create and download the file there.

## Review

Check cell boundaries, feet and empty margins. A square image cannot stand in for a wide strip. Replace the affected row with `studio_run(workspaceId, recipeId, runId, action=attach, stepId, imageId)` after approval and inspect again. Download the JSON manifest separately in Create.
