# ADR 0020 · Wizard Chat and saved prompts

Accepted

## Why

A question, a new prompt and a variation need less context than a full report. A conversation must survive reopening Studio and changing agents. The user must control which actions run.

## Decision

Keep chats and saved prompts in the extension library. A chat can belong to a project or stand alone. Persist turns, structured cards and image IDs. The shelf holds text, format, tags, styles, source and usage dates. Saving adds a prompt and preserves earlier ones.

Build each turn with the same instruction builder, validation and queue as analysis. Use `question` for an image, `compose` for writing and `variations` for a source image. Quote the user's text, recent history and source prompt as data. Limit the history and reconstruct context for every turn. Wait for an active analysis to finish.

A turn without an image uses the chat model. A turn with an image uses the analysis model and effort. Claude Code defaults to Sonnet and allows separate overrides. Studio handles authentication and usage checks. ChatGPT is available only in chat. Stop on an exhausted or blocked account. When a turn needs credit approval or usage is unknown, ask for that turn and pass its confirmation to Studio. Never switch agents silently.

Replies contain text and validated cards. Only the interface supplies buttons. Opening a chat fills context and waits for the user. Saving, opening Create, drafting a style and generating each take an explicit action. Image jobs always go through Studio's intake.

## Consequences

Agents can compose the same requests, read conversation history and add prompts with the [declared tools](../agents.md). There is no background agent session. Replies cannot invoke tools. The shared queue can delay a chat while an image is being analyzed.
