---
name: comfyui
description: "Use ComfyUI Starters for detected local installs and model presets. Reuse a working connection when available."
---

# ComfyUI Starters

## Requirements

ComfyUI must already be installed for launch. Launch and stop require Full control. Read `studio_comfy()` for server, launcher, installs and missing files. Status and launch use no image credits.

## Steps

1. Inspect `comfyui_status()`. If no server is running and launch is requested, use `comfyui_start(installId)` with a detected id. Leave the saved memory profile unchanged.
2. On an approval request wait for the user, then recheck status. Approval can already have started the server.
3. For a requested preset, explain file sizes and licenses. Use `studio_request_comfy_setup(extensionId, presetId)`. The user approves the download in Settings. Check `studio_comfy()` for readiness.
4. Only after agreement and when idle use `comfyui_stop(handle)` for a server you started. Leave existing servers alone.

## Review

Check the provider is ready. For missing nodes inspect setup requirements, for a failed start read the last failure before trying again. Offer a free generation plan.
