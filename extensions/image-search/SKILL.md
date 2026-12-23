---
name: image-search
description: "Use Image Search to find visually similar Library images. Use catalog filters for known tags or filenames."
---

# Image Search

## Requirements

The user enables Image Search and approves a platform-specific CPU runtime and model download. A fresh Windows x64 install needs about 528 MB of downloads. Indexing and search run locally without provider usage.

## Steps

1. Identify the workspace with `studio_workspaces()`. Use `studio_catalog(workspace_id, ranked)` with ranked set to "status". Review downloadBytes, phase and indexed count. Only the user activates indexing or downloads in Library → Search by similarity.
2. With indexed outputs, use `studio_catalog(workspace_id, ranked, limit, offset)` with ranked set to {"text":"a yellow boat"} or {"imageId":"example-id"}. The example must match all filters and is excluded. Omit sort and literal search terms.
3. Review the closest live outputs, up to 100. Check indexing progress before judging missing results. Paused indexing covers only previously indexed images.

## Review

Review several matches for subject and color. If verification failed, the user can retry the download. Offer to file confirmed matches in one collection.
