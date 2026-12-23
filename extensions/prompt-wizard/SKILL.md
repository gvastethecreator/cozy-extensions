---
name: prompt-wizard
description: "Use Prompt Wizard to improve a prompt or manage analysis reports. Use wildcard previews for simple variety."
---

# Prompt Wizard

## Requirements

A saved prompt search spends nothing. Enhancement needs a configured enhancer and Full control. Check the selected provider. For a local model read `studio_extension_runtime(extensionId, folders)` and explain any download before the user confirms.

## Steps

1. Call `wizard_status()` and use the returned libraryId with `wizard_prompts(libraryId, query)` to find reusable wording.
2. For image context use `wizard_variation_context(libraryId, catalogImageIds)` with one to eight Library IDs. Use `wizard_projects(libraryId, action=list)` for analysis projects.
3. For an analysis use `wizard_attach_image(libraryId, workspaceId, sessionId, catalogImageId)` only with permission to replace the session image. Compose without spending via `wizard_compose_request(libraryId, workspaceId, sessionId, providerId)`. Confirm before sending content or spending usage. Save a requested result using `wizard_save_report(libraryId, workspaceId, sessionId, sessionVersion, imageSha256, providerId, options, report)`. Recompose if the session changed.
4. Only on explicit request and after explaining provider usage, call `wizard_enhance_prompt(prompt, hasStyles, hasReference)` with the original prompt and accurate flags. Skip the Library steps for enhancement alone. Do not retry automatically or switch providers on failure. Show the text for approval. It does not change Create.

## Review

Compare the subject and constraints with the original. If the enhancer is unavailable, check the connection before trying again. Offer to save the accepted wording or plan an image separately.
