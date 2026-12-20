# Prompt Wizard

Prompt Wizard helps artists turn a reference into a prompt they can edit, reuse and compare with a result. It also lets someone start with words, ask a question about an image or ask for variations.

## Start

Enable Prompt Wizard in Studio's Extensions settings. Review its permissions there. Open it from the rail, select a Library image, or drop or paste a reference. Studio asks before adding a file to the Library. A session stores its catalog ID. If the image goes missing, keep the report available and let the user choose another image.

The first launch creates an empty extension library. Previous installations' files stay where they are. The extension never searches for them or imports them. It keeps projects, sessions, reports, trash, chats and prompts across restarts. Settings can export this library and restore an extension backup after confirmation. Export before replacing data. Images, accounts and settings are separate from this backup.

## Analyze

- Choose a default agent under Settings and override it for a session. The initial choice is Claude Code. Studio checks Claude Code, Codex, OpenCode and Ollama. The user can also install the optional local engine and model in Extensions, or export a manual request and bring the answer back to the same session.
- Show what will be sent. Require a user action before Studio authorizes a remote or CLI request. Never switch agents after a failure. Show progress and let the user cancel or retry.
- Measure colors and edges locally. Distinguish measurements from the agent's estimates of composition, light, materials and camera. Validate the report against the requested schema and the current image. Keep the last valid report when a retry fails.
- Let users inspect overlays, edit prompts and pieces, compare results and send selected tags to the Library. A style draft goes to Studio's editor for review. Return to the same project and session.

## Write and generate

[Wizard Chat](adr/0020-prompt-wizard-chat.md) opens beside Studio or in a project. A prompt can go to the shelf or to Create. Write still prompts for a single frame and video prompts for motion. Keep user-facing explanations in English or Spanish, and generation prompts in English.

Choose a provider, size, aspect ratio, reference and quantity for a batch. Show a plan before generation. Store the host request for each item before submission. Studio reviews and queues the jobs. Use the same receipt to check an uncertain submission before retrying. Link the results to their source prompts or pieces. Never submit from an agent reply.

## Integration

The extension needs Studio API 1.32 with the Wizard tool prefix available. It uses Studio's React, theme and language. The [agent guide](agents.md) describes the tools and access levels. Disabling the extension removes its actions and tools. Studio owns credentials, runtime downloads, image files, job intake and provider charges.
