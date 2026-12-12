# Cutout

Cutout adds a view and a Library action to Studio (Extension API 1.7). It needs only `catalog.read`. The view can open a local image or use a selection from the Library. Local files and model bytes stay in the browser. Closing the view discards its preview. The extension never changes your Library.

## Remove a background

1. Open a PNG, JPEG or WebP file up to 32 MiB, 16,777,216 pixels and 8192 pixels per side. For a Library selection, use the arrows to review one image at a time.
2. Choose **Flat color** or **Local model**. Press **Remove background** to create a preview.
3. Compare **Original** and **Cutout**. Check for a thin line of background color around fine edges. Save the files you need before changing parameters or moving to another image.

**Flat color** works without a GPU. The initial sample comes from the top left corner. Click the original or use the color control to change it. Tolerance removes pixels anywhere in the image whose largest RGB channel difference from the sample falls within the selected range. The next 12 levels soften the edge. Matching colors inside the subject can disappear too.

**Local model** requires hardware WebGPU with `shader-f16`. One synthetic test used about 4 GiB of additional GPU memory. Actual usage varies. Select your local BiRefNet Lite 1024 mixed-precision file. Cutout checks for 114,836,806 bytes and SHA-256 `e160611566665fc2b6c60026d1a284aea5435afab938a4459eca117f7c1eed5f` before use. **Unload model** releases the view’s reference to those bytes. The extension has no model downloader.

Cutout uses the native WebGPU provider with Asyncify. The tested package assigned convolutions and matrix products to the GPU and auxiliary integer indexing to the CPU. Device support can vary. The view checks the adapter before loading weights and the actual device before running. It has no CPU-only model mode. If WebGPU fails, choose Flat color manually.

## Save files

Each link saves one file. Keep the PNG name in sync with both JSON files.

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

Model requests need a view with a verified file and compatible GPU. The queue prefers the focused eligible tab. Each request stays with its assigned view. The user chooses **Process** or **Dismiss**. Only **Process** reads the image and starts the cutout. The user saves the output.

Pass the returned `jobId` to `cutout_status`. States are `queued`, `running`, `preview`, `failed`, `dismissed` and `closed`. A preview means the view produced a result. Export remains a separate manual action. The server holds up to four pending requests and the last 20 outcomes in memory. A view expires after 45 seconds without contact. Unknown or forgotten jobs return `unknown`.

## Build

Run `bun run build cutout` with Studio’s dependencies present. Cutout copies three hash-checked files from Studio’s `onnxruntime-web` 1.23.2 package into its build output. Studio serves the WebGPU module and Asyncify loader as local assets. Cutout streams the binary as `application/wasm`. The engine uses one thread with the proxy worker disabled. Run `bun test extensions/cutout` for the focused tests.

The build includes the [ONNX Runtime MIT license](assets/ONNXRUNTIME-LICENSE.txt). Before distributing a build, check upstream third-party notices for the compiled runtime. Model weights stay outside the package. Publishing those weights requires a separate license review and approval.
