---
name: workflow
description: "Use the example poster workflow for a mood study. Use the default workflow for a plain picture."
---

# Workflow Template

## Requirements

Choose a ready image provider. An image is optional.

## Steps

1. Check `studio_recipes(id)` for example.workflow-template/poster and use `example.workflow-template/poster()` defaults.
2. For open choices or paid credits review `studio_plan_generation(workspaceId, recipeId, prompt, tags, collection)`. Confirm open choices and any paid credits first.
3. An exact request is consent. Use `studio_generate(workspaceId, recipeId, prompt, tags, collection, requestId)` with a new batch- ID. Check `studio_batch(batchId)`.

## Review

Compare the mood with the prompt. If disabled, ask the user to check Extensions. Offer another variation after review.
