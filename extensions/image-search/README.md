# Image Search

Find Library pictures by description or by visual similarity.

![Image Search in Studio. Similarity search before the local model download](../../docs/images/image-search.webp)

## Use it

1. In the Library, choose **Search by similarity**. Review the download size and sources before starting the local model.
2. Enter a description or select one example. Check the matches before filing them.

## Settings

Pause indexing to search only indexed pictures. Turning search off keeps the index. For a known tag, ordinary Library search needs no download.

## Permissions

- `catalog.read` — Read pictures and metadata from the Library.
- `runtime` — Manage the optional local model files.
- `storage` — Keep the local similarity index.

## Limits

CPU support covers Windows and Linux on x64 and arm64, plus Apple silicon. Allow 528 MB to download and about 597 MB total on Windows x64, plus the index.

## Version

Optional · [cozy.image-search 0.1.3](extension.json) · Studio `>=1.0.0-beta.2` · Extension API `^1.39.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

## If a download fails

Retry the download. If the installed files still fail verification, remove the model in extension settings and download it again. Check the [pinned files](runtime/catalog.json) before you start.

## Downloads and licenses

- [SigLIP 2 Base Patch16 224](https://huggingface.co/google/siglip2-base-patch16-224), Google, [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). Image Search uses the [ONNX Community INT8 export and configuration](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/dedd1e35000301332db9d8d769b3c0f9d5af72ad).
- [Hugging Face tokenizers 0.2.0](https://registry.npmjs.org/@huggingface/tokenizers/0.2.0), Apache License 2.0. The download retains the license in `node_modules/@huggingface/tokenizers/LICENSE` under the installed runtime.
- [ONNX Runtime 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1), `onnxruntime-node` and `onnxruntime-common`, MIT. See the upstream [third-party notices](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt) for included components. Image Search extracts the CPU runtime for the current platform, including the Windows package's DirectML and DXCompiler libraries on Windows.
