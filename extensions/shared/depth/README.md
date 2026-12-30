# Add a local depth preview

Follow [Relight's manifest](../../relight/extension.json). Require API 1.37.0 or later, a UI, a server entry under `server/` and the `runtime` permission. For selected input pixels, declare `workflows.pixels` and `sourcePixels` too.

1. Copy [catalog.json](catalog.json) unchanged to `runtime/depth.json`. Set `code.runtime.kind` to `files`, `catalog` to that path and `downloadsOnInstall` to false.
2. In the [server entry](../../relight/server/index.ts), pass requests to [depthEngineResponse](server.ts). A null response leaves the request for other routes.
3. In [defineUi](../../relight/ui/index.tsx), register depth messages. Use [useDepthModelStatus and DepthModelPanel](DepthModelPanel.tsx). Keep the editor available while the model is absent.
4. Once `depth.ready` is true, read the selected input with `loadRgba`. Pass the image and abort signal to `estimateLocalDepth`. Translate error keys with `host.t`. Abort and discard the field when the selection changes or the view closes.

The build compares catalogs and bundles the worker and pinned ONNX Web runtime. Studio manages the download, folder and removal for each extension. Opening the workflow must not start a download or an estimate.
