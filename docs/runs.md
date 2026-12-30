# Continue a saved run

[Sprite Atlas](../extensions/sprite-atlas) saves rows. [Animation Sequence](../extensions/animation-sequence) saves frames. Reopen the same run to keep its wildcard choices. Review the current step and provider cost before a generation or retry. Attaching an existing picture does not generate one.

## Upgrade an older Library

When you enable a verified copy, Studio backs up the old runs before copying them to extension storage. If the copy fails, Studio leaves the extension off and keeps the originals. Check for missing references and exports outside the run. Finish active work before trying again.

## Work with an agent

1. Read the workflow's `runOperations` in `studio_recipes`. Use `studio_plan_run` to inspect a saved run or plan a new one.
2. Starting an approved plan with `studio_run` saves it without generating images. Review each step before continuing. After a timeout, check the run before you retry.
3. Use `attach` to replace a row or frame with an approved picture. Check the file dimensions, then inspect the art and playback. A valid file can still have a seam or sliding feet.
4. If export returns `viewRequired`, use Create. Only report a Library save when Studio returns a result ID.

With Write access, `atlas_capture` takes a PNG and `animation_capture` takes a GIF. Use `outputs.capture`, the exact exported filename and its associated job ID. Studio checks both. Repeating a capture returns the same receipt.
