# Cutout

Remove a background on your computer and keep the original.

![Cutout in Studio. Flat color preview on the checkerboard](../../docs/images/cutout.webp)

## Use it

1. Select a Library picture and choose **Remove background**. For a plain background, try **Flat color** and **Take a color**.
2. Check the edges against black, white and the checkerboard. Download the PNG or confirm **Save to Library** to add a linked copy.

## Settings

Flat color starts at the top left. Lower tolerance if the subject loses detail. **Automatic** processes the strip. **Cancel** stops the queue.

## Permissions

- `catalog.read` — Read pictures and metadata from the Library.
- `runtime` — Manage the optional local model files.
- `library.save` — Ask Studio to save a new copy after you confirm.

## Limits

PNG, JPEG or WebP up to 32 MiB, 8192 pixels per side and 16,777,216 pixels. Flat color needs no model. Automatic requires hardware WebGPU with `shader-f16` and a 109.5 MiB download.

## Version

Optional · [cozy.cutout 0.3.5](extension.json) · Studio `>=1.0.0-beta.2` · Extension API `^1.32.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

## Choose the method

**Flat color** samples the top left by default. Use the arrows and Enter with **Take a color**. Hold Shift for one-pixel steps. The tolerance applies to the largest RGB channel difference anywhere in the image. The next 12 levels soften the edge. The same color inside the subject can disappear.

**Automatic** uses [BiRefNet Lite](runtime/catalog.json) in the browser. Choose **Download** to start. You can cancel and resume. Studio verifies the file. Manage it under **Settings → Extensions → Cutout**. Without compatible hardware, use Flat color. Reloading clears unsaved results.

## Save files

Download one file at a time. Keep the PNG name in sync with the two JSON files.

- `cutout.png` keeps the original canvas and combines the original transparency with the mask.
- `cutout.studio.json` records the name, dimensions, nonzero-alpha bounds from the top left, options and model hash when applicable.
- `cutout.aseprite.json` describes one untrimmed frame in Aseprite's JSON array format.

## Model license and notice

The build copies three verified files from ONNX Runtime Web 1.31.1. It replaces a build path in WASM diagnostics with an equal-length relative prefix and checks the result. See the [MIT license](assets/ONNXRUNTIME-LICENSE.txt) and review upstream notices before distribution. A browser worker streams the WASM binary and releases the model after 30 idle seconds.

[Model release and notices](https://github.com/gvastethecreator/cozy-extensions/releases/tag/cutout-birefnet-lite-1024-mix-1) include the BiRefNet license and export steps. The ONNX export wraps three reduction operators in 32-bit casts for WebGPU. The weights are unchanged.

See the release’s `LICENSE-BiRefNet.txt` and `NOTICE.md` for the MIT license, credits and citation. Review the DIS5K training dataset terms before commercial use.
