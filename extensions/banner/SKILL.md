---
name: banner
description: "Use Banners to compose three pictures with text. For a single full-bleed picture choose ordinary generation."
---

# Banners

## Requirements

Work in one workspace. Existing static images and composition need no provider. Five layouts all export 1920 × 960 PNG. Check any requested sizes before offering this route.

## Steps

1. Call `banner_read(workspaceId)`. After approval edit its three cells in reading order and send `banner_save(workspaceId, draft)` with the current revision inside the draft. Keep layout boxes on the 12 by 6 grid. On a stale revision return to step 1.
2. Only if a new picture is requested, call `banner_prepare(workspaceId, revision, cell)` for cell 1–3. Reservation spends nothing. Omit the revision from the generation request. Use the returned prompt, recipe ID, count and `banner(runId, runItemId, dispatchId)` parameters unchanged.
3. For open choices or paid credits review `studio_plan_generation(workspaceId, providerId, recipeId, recipeParams, prompt, count, tags, collection)`. An exact request is consent. Use `studio_generate(workspaceId, providerId, recipeId, recipeParams, prompt, count, tags, collection, requestId)` and the reserved requestId. Generation uses provider usage. Confirm credits separately. Read `studio_batch(batchId)` and refresh the draft.
4. Keep Banners open in that workspace for `banner_export(workspaceId, revision)`. Report the returned extension storage file. It is outside the Library.

## Review

Check text edges and cell crops. If the revision changed, read again before editing. Offer a separate resize step for other dimensions.
