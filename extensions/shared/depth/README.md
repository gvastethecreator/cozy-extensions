# Local depth in a workflow

Use Extension API `^1.37.0`, the `runtime` permission and a UI entry. Copy `catalog.json` unchanged to the workflow's `runtime/depth.json`. Declare the following in `code`.

```json
"runtime": { "kind": "files", "catalog": "runtime/depth.json", "downloadsOnInstall": false }
```

The build checks that catalog and packages the browser worker and the pinned ONNX Web runtime. In the extension's `server/index.ts`, return `depthEngineResponse(request)` from `./server` in this directory for matching requests. A null response leaves other routes to the workflow. Studio owns the model, folder choice and removal for each extension.

Call `registerDepthMessages(host)` inside `defineUi`. In the editor, use `const depth = useDepthModelStatus(host)` and render `<DepthModelPanel depth={depth} busy={busy} />`. Only the local estimate needs `depth.ready`. Keep the rest of the editor available.

Read the selected input with `loadRgba(sourcePixels.input, signal)`. Pass the resulting image to `estimateLocalDepth(host, image, signal)` for a field of the same size. Translate depth error keys with `host.t`. Abort on selection change or unmount and discard the old field. No estimation or download runs on recipe load.
