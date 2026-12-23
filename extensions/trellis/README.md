# Make 3D model

Enable TRELLIS.2 in Settings → Extensions. In Create, choose Make 3D model. Use exactly one isolated object image. The model ignores prompt text. Select the tested local provider with model output and the TRELLIS.2 512 preset. Review the node and model requirements below before setup. Each run uses local GPU time.

Rotate the GLB in the Library 3D view. Check the back and silhouette. Missing files can mean incorrect folder registrations. Check those and restart ComfyUI after changes. Export the model as GLB.

[Agent instructions](SKILL.md)

Use Studio with the ComfyUI model-output amendment and Extension API 1.40.0 or later. The workflow needs one Library image with a single object and a transparent background. Hidden surfaces are estimates. It saves a front preview and one textured GLB.

## Set up ComfyUI

1. Start with [ComfyUI 0.49.0](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.49.0). The tested Windows configuration uses an RTX 3090 with 24 GB, Python 3.12, PyTorch 2.8.0 with CUDA 12.8, torchvision 0.23.0, xFormers 0.0.32.post2, triton-windows 3.4.0.post21 and Transformers 4.57.6.
2. Install [ComfyUI-Trellis2 1.0.29](https://github.com/visualbruno/ComfyUI-Trellis2/tree/4f2de863cf2b71765fc30d9f050579e781dd4562) at commit `4f2de863cf2b71765fc30d9f050579e781dd4562` under `custom_nodes`. Install its requirements, trimesh and onnxruntime in the ComfyUI environment. For this configuration use its Windows Torch280 cp312 wheels for cumesh, custom_rasterizer, flex_gemm, nvdiffrast, nvdiffrec_render and o_voxel.
3. Download the following files yourself. Preserve case and subfolders under ComfyUI's `models` folder. The preset lists each required file in `requires.files`. No weights ship here.

| Source | Destination under models | Files |
| --- | --- | --- |
| [Microsoft TRELLIS.2-4B](https://huggingface.co/microsoft/TRELLIS.2-4B/tree/af44b45f2e35a493886929c6d786e563ec68364d) | `microsoft/TRELLIS.2-4B` | pipeline.json and ckpts |
| [Microsoft TRELLIS-image-large](https://huggingface.co/microsoft/TRELLIS-image-large/tree/25e0d31ffbebe4b5a97464dd851910efc3002d96/ckpts) | `microsoft/TRELLIS-image-large/ckpts` | ss_dec_conv3d_16l8_fp16.json and its .safetensors |
| [Meta DINOv3](https://huggingface.co/facebook/dinov3-vitl16-pretrain-lvd1689m/tree/ea8dc2863c51be0a264bab82070e3e8836b02d51) | `facebook/dinov3-vitl16-pretrain-lvd1689m` | config.json, preprocessor_config.json and model.safetensors |

Request access from Meta with your own Hugging Face account and wait for approval. Do not enter credentials in the graph. Set `HF_HUB_OFFLINE=1` for ComfyUI after downloading to prevent the node from fetching alternative weights. Check the separate licenses of DINOv3 and the NVIDIA components before commercial use.

4. Merge [these two folder registrations](presets/trellis-paths.yaml) into `extra_model_paths.yaml` alongside ComfyUI's main.py. Restart ComfyUI. This lets Studio check file names through the models API. If all files appear missing, check the registrations first. For missing nodes, verify the pinned wheels and check the ComfyUI startup log for import errors.

## Run

Enable the extension. In Settings → Providers, add the TRELLIS.2 512 preset with your ComfyUI address. Test the connection. In Create, select Make 3D model and this provider, pick one picture and generate. The graph uses a fixed seed, 512 resolution and 1024 textures. Open the preview in Library and select 3D to rotate or export the model.
