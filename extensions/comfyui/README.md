# ComfyUI Starters

Connect Studio to a local ComfyUI server and choose a model preset.

![Studio previews the FLUX.2 klein 4B preset before adding the provider](../../docs/images/comfyui.webp)

Studio shows the local server address and the inputs it can set. This preview uses the FLUX.2 klein 4B preset with its model catalog.

## Use it

1. Install ComfyUI separately. Reuse a running server or open **Settings → Extensions → ComfyUI Starters**. Review the first launch before allowing it.
2. In **Settings → Providers**, find ComfyUI and select **Choose models**. Pick a preset for that server. Check missing files, licenses and space. In Create, open **ComfyUI models** to see the choices.

## Settings

Choose the default, low-memory or CPU profile and idle time. Studio can stop only a server it started.

## Permissions

- `providers.presets` — List provider presets and their model files.
- `comfy.launch` — Control a local ComfyUI server with your approval.

## Limits

The ten presets exclude model weights. File sizes measure disk usage. A zero VRAM value means the minimum is unknown. GGUF presets need an extra node.

## Version

Optional · [cozy.comfyui 1.3.4](extension.json) · Studio `>=1.0.0-beta.1` · Extension API `^1.6.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

## Pick a preset

Use the model picker for these presets. Studio looks up each file name in the extension’s model catalog. Importing the preset JSON alone can produce “Each file needs a plain file name.”

The [presets](presets) cover SD 1.5, SDXL-Lightning, Z-Image Turbo and FLUX.2 klein 4B. The four experimental variants use NVFP4 or GGUF Q4_K_M. NVFP4 can be slower on hardware that emulates it. GGUF needs `UnetLoaderGGUF` from [ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF).

Check the [file catalog](models/catalog.json) before downloading. A matching name on the server cannot verify the file or its license. A model selection in Create overrides the default for that run.

## Start and stop

Beta 2 continues the first start after **Allow**. In beta 1, click **Start** again. Revoking access cancels a pending start and prevents another launch. If the server fails to start, read the reason before retrying. A server Studio started can stop on idle or when you disable the extension.
