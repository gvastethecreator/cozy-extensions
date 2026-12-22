# Cutout

Cutout adds a view, and **Remove background** on Library images, to Studio (Extension API 1.32). It needs `catalog.read`, `runtime` and `library.save`: `runtime` lets Studio download and keep the background model for this extension, and `library.save` lets the view offer **Save to Library**. Local files and model bytes stay in the browser. The extension never changes your Library by itself: **Save to Library** opens Studio's own dialog with a preview, the workspace and the source image, and only your click there adds one new image. The original is never changed, moved or replaced; the new entry links back to it.

## Remove a background

1. Choose **Remove background** on a Library image or a selection. In the view you can also drop files, open them, or pick a recent image of the workspace. Files are PNG, JPEG or WebP, up to 32 MiB, 16,777,216 pixels and 8192 pixels per side.
2. The view cuts the open image right away, then the others in the strip. **Cancel** stops the row at once. The first cut opens the model; the next ones take a fraction of that time, and the view shows an estimate from the last cut on this computer.
3. Compare **Original** and **Cutout** on black, white or a checkerboard, and look for a thin line of background color around fine edges. **Save to Library** moves on to the next image.

The view keeps one result for each image and mode until you reload Studio. Saved images leave the strip when you open new ones.

**Automatic** is the start. It requires hardware WebGPU with `shader-f16`; without it the view starts in Flat color and says why. One synthetic test used about 4 GiB of additional GPU memory. Actual usage varies. The first time, choose **Download**: Studio downloads the BiRefNet Lite 1024 mixed-precision file (114,836,806 bytes, 109.5 MiB) from this repository's releases, checks its size and SHA-256 `e160611566665fc2b6c60026d1a284aea5435afab938a4459eca117f7c1eed5f`, and keeps it on your computer. Nothing downloads before that click. The view shows progress and has **Cancel** and **Resume**. Studio owns the file and the folder; change the folder or remove the file in Settings → Extensions → Cutout. Before it creates a session, the view reads the file from Studio and checks the SHA-256 again. Nothing is uploaded: the model runs in the browser.

**Flat color** works without a GPU and suits logos and illustrations. The first color comes from the top left corner. Change it with the color control, or with **Take a color**: click the image, or move with the arrows and press Enter (Shift moves one pixel). Tolerance removes pixels anywhere in the image whose largest RGB channel difference from the color falls within the selected range. The next 12 levels soften the edge. Matching colors inside the subject can disappear too.

Cutout uses the native WebGPU provider with Asyncify in a browser worker. The worker keeps the model open between images and ends 30 seconds after the last cut, which frees the GPU memory. The tested package assigned convolutions and matrix products to the GPU and auxiliary integer indexing to the CPU. Device support can vary. The worker checks the adapter before it creates a session and the actual device before it runs. There is no CPU-only model mode.

## Save files

The **Download** menu saves one file at a time. Keep the PNG name in sync with both JSON files.

- `cutout.png` keeps the original canvas dimensions and combines source transparency with the mask.
- `cutout.studio.json` is Cutout’s version 1 sidecar. It includes the PNG name, original dimensions, nonzero-alpha bounds in pixels from the top left (`x, y, w, h`) and the options used. For the local model it includes the model SHA-256. This file does not insert a result into Studio.
- `cutout.aseprite.json` describes the same PNG as one untrimmed frame in Aseprite’s JSON array layout.

## Agent requests

Call `cutout_status({})` to check for an open, visible view. With Organize access, call `cutout_enqueue` for one Library image. Use one of these argument shapes.

```json
{ "imageId": "example.image", "mode": "color", "color": "#ffffff", "tolerance": 18 }
```

```json
{ "imageId": "example.image", "mode": "model" }
```

Model requests need an open view, the downloaded model and a compatible GPU. The queue prefers the focused eligible tab. Each request stays with its assigned view and appears in its strip. The view cuts a request when the user opens it; when nothing else is open, the first one opens by itself. A cut is only a preview. The user chooses **Save to Library**, **Download** or **Dismiss**.

Pass the returned `jobId` to `cutout_status`. States are `queued`, `running`, `preview`, `saved`, `failed`, `dismissed` and `closed`. A preview means the view produced a result that the user has not saved. The server holds up to four pending requests and the last 20 outcomes in memory. A view expires after 45 seconds without contact. Unknown or forgotten jobs return `unknown`.

## Build

Run `bun install --frozen-lockfile` and `bun run build cutout` in this repository. Cutout copies three hash-checked files from its pinned build dependency `onnxruntime-web` 1.31.1 into its build output. The build replaces the upstream build directory in WASM diagnostics with a relative prefix of equal length and checks the resulting hash. Studio serves the WebGPU module and Asyncify loader as local assets. Cutout streams the binary as `application/wasm`. The build also bundles the worker that runs the engine, with one thread. Run `bun test extensions/cutout` for the focused tests.

The build includes the [ONNX Runtime MIT license](assets/ONNXRUNTIME-LICENSE.txt). Before distributing a build, check upstream third-party notices for the compiled runtime. Model weights stay outside the package. Studio downloads them from the release `cutout-birefnet-lite-1024-mix-1` of this repository, which also holds `LICENSE-BiRefNet.txt` and `NOTICE.md`.

## Model license and notice

The model is BiRefNet Lite, from the BiRefNet project by Peng Zheng et al., licensed under MIT (Copyright (c) 2024 ZhengPeng). The file passed through an ONNX export and a graph patch for WebGPU, and we wrapped three reduction operators in 32-bit casts; the weights are unchanged. The release `NOTICE.md` lists each step and its source, and the note that the model was trained on DIS5K, whose dataset terms allow non-commercial research and education use. Check those terms before you use the model commercially. Please cite: Zheng et al., "Bilateral Reference for High-Resolution Dichotomous Image Segmentation", CAAI Artificial Intelligence Research 3 (2024), 9150038.
