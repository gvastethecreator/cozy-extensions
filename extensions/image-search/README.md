# Image Search

Use a description when filenames are unknown or an example for visual similarity. Known tags work in ordinary Library search without a download.

Review several matches for subject and color. If verification failed, retry the download. File the confirmed matches in a collection.

[Agent instructions](SKILL.md)

Enable the extension in Settings → Extensions, then open **Search by similarity** in the Library. Review the download there. Describe an image or select one output and use it as an example. Searches stay on this computer. Pause indexing to keep searching the images already indexed. Turn it off to keep the index for later.

Requires Extension API 1.39.0. The CPU runtime supports x64 and arm64 on Windows and Linux, and Apple silicon. The extension verifies and reuses previous downloads. A new Windows x64 installation downloads about 528 MB. Allow 597 MB for verified files and the extracted runtime, plus space for the index. After a failed verification, retry the download. If installed files still fail verification, remove the model in extension settings and download it again.

## Downloads and licenses

- [SigLIP 2 Base Patch16 224](https://huggingface.co/google/siglip2-base-patch16-224), Google, [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). Image Search uses the [ONNX Community INT8 export and configuration](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX/tree/dedd1e35000301332db9d8d769b3c0f9d5af72ad).
- [Hugging Face tokenizers 0.2.0](https://www.npmjs.com/package/@huggingface/tokenizers/v/0.2.0), Apache License 2.0. The download retains the license in `node_modules/@huggingface/tokenizers/LICENSE` under the installed runtime.
- [ONNX Runtime 1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1), `onnxruntime-node` and `onnxruntime-common`, MIT. See the upstream [third-party notices](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt) for included components. Image Search extracts the CPU runtime for the current platform, including the Windows package's DirectML and DXCompiler libraries on Windows.
