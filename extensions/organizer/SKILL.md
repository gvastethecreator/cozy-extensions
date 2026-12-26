---
name: organizer
description: "Use Organizer to preview groups of loose images. Use Studio filing directly for a small agreed edit."
---

# Organizer

## Requirements

Work one workspace at a time. Prompt grouping uses no provider. For optional visual analysis read `studio_extension_runtime(extensionId, folders)` with folders true. Explain size, license and space. With agreement offer `studio_request_extension_runtime(extensionId, action=download, modelId)` and wait for the user to confirm in Settings. Preview needs Organize access or higher.

## Steps

1. Read `studio_workspaces()` and page through `studio_catalog(workspace_id, sort=asc)`. Inspect thumbnails. Check `organizer_get_settings()` before suggesting vocabulary.
2. Use `organizer_suggest_plan(workspaceIds, lookAtImages)` with one workspace ID and false for prompt grouping. For selected images pass mode selection and up to 500 imageIds. Guidance matches whole words, including simple plurals. For hand-picked groups use `organizer_propose_plan(groups, workspaceIds)` instead.
3. Check `organizer_get_plan(planId)`. Show the proposed memberships and wait for confirmation in Studio. If the user already applied the plan, skip the next step.
4. Only for a confirmed pending change use `organizer_apply_plan(planId)`. Verify the plan and catalog. On request `organizer_undo_run(planId)` reverses the applied run.

## Review

Check outliers and existing tags. If analysis is busy, inspect the current plan before starting another. Offer to review ungrouped pictures. Keep originals in place.
