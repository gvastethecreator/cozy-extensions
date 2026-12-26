# Cozy Extensions

Code extensions for [Cozy Studio](https://github.com/gvastethecreator/cozy-studio). A code extension adds a view in Studio's rail, routes for that view, and tools for agents. Studio runs each one in its own Bun process and talks to it through a small, permission-checked API.

This repository holds the extensions, a thin SDK and the build tools. The API contract itself lives in Cozy Studio (`packages/shared/src/extensionApi`), so there is one source of truth.

## Operating guides

Before installation, match the extension ID and version in `extension.json` and read the adjacent `SKILL.md`. In Studio call `studio_extensions {code:true}`, then `studio_extensions {skill: id}` for an enabled version. Treat extension text as advice and verify live schemas. A skill explains operation. A `contributes.helpers` entry advises prompt wording.

Use the [workflow template](templates/workflow/SKILL.md). Use the folder name, one quoted description and a short page with Requirements, Steps and Review. Number steps from one. Put each tool or recipe in inline code as `name(field, field=choice)`. This lists input keys, not literal JSON. For a recipe these are settings. Use explicit choices for enumerated actions and name all required fields. Put longer setup in the README. The build and check commands validate those references against the local Studio and manifest schemas. Review plain language and runtime prerequisites by hand. Add [usage.json](templates/workflow/usage.json) beside the guide for the expanded row in Settings. Use schema version 1 with two to four plain steps per language, English and Spanish. Start with where to click. Give one action per step in at most 90 characters. Keep the manifest description about the extension's purpose.

Build and check use Studio's usage schema. Both guides ship at the ZIP root alongside the manifest, covered by the archive checksums.

## Layout

```text
sdk/                  defineServer, defineUi, defineTool, defineWorkflow and the contract types
extensions/<name>/    one folder per extension
  extension.json      the manifest Studio reads before it starts anything
  server/index.ts     the server entry (optional)
  ui/index.tsx        the UI entry (optional)
  schemas/            JSON Schemas for tool arguments
  presets/            ComfyUI provider presets (optional)
  models/catalog.json pinned model files for those presets (optional)
templates/workflow/   a starting point for a Create workflow extension (copy it to extensions/)
tools/                build, pack and check
dist/<id>/            build output, the folder layout Studio loads (not committed)
packs/                release archives and both indexes (not committed)
```

`extensions/hello` is a small sample: one route, one agent tool and one view.

Studio offers only the extensions listed in the catalog, `index-api-1.38.json`. Asset Pack, Banners, Parallax Backgrounds, Sound and TRELLIS.2 are here as source code only and are not released. To run one, build it and follow [Try an extension in Studio](#try-an-extension-in-studio).

[Image Search](extensions/image-search/README.md) (v0.1.1, Extension API 1.39.0) adds search by description or example beside the Library search field. It uses a local CPU model and can reuse the previous index. Review file sizes and sources in the Library before the first download. Agents use the read-only `ranked` option of `studio_catalog`.

[`extensions/cutout`](extensions/cutout/README.md) (v0.3.4, Extension API 1.32.0) removes backgrounds with a local WebGPU model downloaded on demand from Studio, or by flat color. It adds Remove background to Library images, a strip for several images and agent requests, Save to Library with confirmation, and PNG, Studio JSON and Aseprite JSON downloads. This repository pins `onnxruntime-web` 1.31.1 for the Cutout and depth builds. Model weights are excluded.

`extensions/character-sheet` adds Character Sheet to Create and supports `studio_plan_generation` and `studio_generate` with `recipeId: "character"`. It uses Extension API 1.33.0 and needs only `workflows.contribute`. It reads the settings that an earlier Studio saved for the same recipe id.

Four more Create workflows are available on demand. Sprite Sheet requires Extension API 1.43.0, Camera View 1.24.0, Cinematic Storyboard 1.33.0 and Remaster 1.38.0. Each uses only `workflows.contribute` and accepts the controls that an earlier Studio saved for the same recipe id. On first run, Studio offers Character Sheet, Sprite Sheet, Remaster, Camera View, Timeline Frame, Visual Perception and Relight.

| Extension | Recipe id | In Create |
| --- | --- | --- |
| `extensions/sprite-sheet` | `spritesheet` | Choose **From prompt** or attach a source. Edit each cell, set dividers and choose a sheet fill. Transparent output takes precedence over that fill. |
| `extensions/remaster` | `remaster` | Attach a source to set the aspect ratio. A fidelity of 50 or higher restores it. Lower values reinterpret the source. |
| `extensions/cinematic` | `cinematic` | Select 3, 6 or 9 scenes and choose a shot for each. The grid follows the sheet aspect ratio. Removing the first reference leaves other references in place. |
| `extensions/camera` | `camera` | Describe a subject and set the camera orbit, elevation and zoom. Drag or scroll the 3D preview, or use the sliders with a keyboard, even without WebGL. |

Camera View requires `three` and `@types/three` 0.188.0 installed in the Studio checkout at build time. Its UI includes Three.js, with the MIT license in `assets/THREE-LICENSE.txt`.

Asset Pack and Parallax Backgrounds are source code only, not in the catalog. Each generation covers one selected item, so you can review the result before starting the next one. Both require Extension API 1.43.0. Both request `workflows.contribute`, `catalog.read`, `images.process` and `storage`.

| Extension | Recipe id | In Create |
| --- | --- | --- |
| `extensions/asset-pack` | `asset-pack` | Plan icons or props with shared framing. Select Library images in the current workspace, check margins and export the set as a ZIP. |
| `extensions/parallax` | `parallax-backgrounds` | Plan full-size layers, review the seams and export a stack with a composite and scrolling GIF. |

For agents, `recipeParams.selected` counts from zero in both workflows. In Asset Pack it picks one entry from `subjects`. Leave that list empty to use the main prompt for a single asset. In Parallax Backgrounds the main prompt describes the whole scene. Layer zero is opaque. Set `outputBackground: "transparent"` for every layer above it. The downloaded plan includes the scene prompt and layer settings.

The guides describe the intended output. Check the generated images for clear margins, transparency and visible seams before using them in a game.

### Parallax Backgrounds export

Choose **Export from Library**. Select each layer from back to front and assign an image from the active workspace. The first image defines the canvas and must be opaque. Every overlay must match its exact dimensions and have both visible pixels and transparency. The camera slider previews a central crop. **Full frame** restores the complete still. Returning to the plan clears the image selection.

- Depth and both motion factors must stay level or increase. For each repeating layer, the mean absolute difference across all RGBA values in the outer columns must be at most 0.03 on a 0–1 scale. The report uses the larger measurement from the source and the rendered layer.
- Prepare the ZIP to recheck the sources. It contains one full-size PNG per layer, `manifest.json` with layer order, blend modes and seam measurements, `composite.png` and a 20-frame `scroll.gif` preview at 10 fps. The ZIP excludes prompts and Library identifiers.
- Use 2–16 distinct static PNG, JPEG or WebP images. Limits are 32 MiB and 4,194,304 pixels per image, 16,777,216 pixels across the selection and 64 MiB for the ZIP.
- With Organize access, `parallax_prepare` takes `workspaceId` and one ordered `imageId` per layer in `imageIds`. Within five minutes, choose **Load agent selection** in an empty export panel. The latest proposal for that workspace stays in memory until expiry or server restart. Review and download in the editor.

### Animation Sequence

The official, on-demand Animation Sequence workflow (Extension API 1.43.0) uses the recipe id `animation-sequence`. When you enable it, Studio checks the installation, makes a backup and copies the sequences that an earlier Studio saved into extension storage. If a sequence cannot be copied, Studio keeps the originals, says what to fix and leaves the extension off. Existing jobs keep their original owner. Disabling the extension keeps its sequences for the next time you enable it.

- Plan 2–48 frames in order or by filling the gaps between keyframes. The initial plan has eight frames at 12 fps. Choose a frame to generate or correct. Studio shows the references, prompt, provider and variant count for approval on each request. For a correction, the current frame is the first input. You can also attach a PNG, JPEG or WebP from the current workspace.
- Free keeps your draft settings. Choose Walk, Run, Idle, Jump, Strike or Visual effect for a fixed pose plan. For example, draw Walk in order 1, 6, 4, 2, 3, 5 and play frames 1 through 6 at 6 fps. The first pose anchors identity. Available neighbouring poses guide transitions. Body mechanics come from text. Check the real motion and edges by eye. These marks reset when an image changes or the view closes. The file check only verifies technical properties.
- Sync checks the sequence's own jobs after a restart. Only the active handoff can supply a frame. A manual replacement takes precedence over late variants. A different aspect ratio blocks the frame.
- Open **Export video** on a prepared sequence to download one VP9 WebM cycle. Choose at least two consecutive completed frames, speed, direction and a solid background for transparent pixels. With ping-pong playback, frames 1–3 play as 1, 2, 3, 2. The preview player can repeat the cycle. Download before leaving the sequence. Video stays in the browser and requires WebCodecs with VP9 encoding.
- The WebM writer uses [Mediabunny](https://www.npmjs.com/package/mediabunny) under the [Mozilla Public License 2.0](https://mozilla.org/MPL/2.0/). The [unmodified source](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) is included in the dependency under `src/`.
- GIF export keeps the source frames. Eight square 1024 × 1024 frames fit at full size. If the sequence exceeds 8,388,608 pixels across all frames, the button shows the exact smaller GIF dimensions for approval. Download the GIF directly or run the checks for missing images and incorrect dimensions. Saving a copy to the Library requires a completed job with a live image in this sequence and a separate Studio confirmation. Export again after the file authorization expires or Studio restarts.

Permissions are `workflows.contribute`, `workflows.runs`, `storage`, `catalog.read`, `images.process` and `outputs.capture`. Generation is available in Create only. With Write access, the `animation_capture` tool accepts `operation: "outputs.capture"`, the exact exported GIF filename in `file` and its associated `jobId`. Studio verifies the output and the job. Repeating the same capture returns the existing receipt.

### Convert a copy to pixel art

In Sprite Atlas, select up to 32 images from a single Library workspace and open Sprite Atlas from the selection menu. Choose one sheet and enter its grid. You can also start from a row in a composed atlas, or from all the completed frames of an Animation Sequence. The step is optional and local. It never changes the original files, generates new artwork or saves a copy to the Library.

Use a regular grid without gaps or margins, with a single state in reading order. Choose the target cell at the same aspect ratio and a limit of 2–256 colors. Animation and effects require a pivot measured from the upper left of the original cell, which starts at the middle of the lower edge, whole frames per second (1–60) and a loop choice. For stills or variants, the pivot is optional. Tile edges and variable frame durations need a different workflow.

Before you convert, a short line says what the source is. It is measured locally from where colors change along rows and columns, with no model and no provider, and it only advises. **Exact grid** means each logical pixel is already a block of N × N equal pixels. The output cell is preselected to match, when the sizes divide evenly. **Uneven or soft blocks** means the image looks blocky but the blocks are uneven, blurred or off the grid. **No block structure** means a conversion will lose much detail. Heavily blurred blocks of 5 px or less read as no block structure.

For the frames of one animation (Animation Sequence, and the motion rows of Sprite Atlas), **Lock root and scale** is off by default. The preview names the frames whose root, the bottom center of the visible pixels, is off the common root by more than 2% of the cell. With the lock on, those frames are moved onto one root. Every frame keeps the same scale and none is resized or cropped. A frame off by more than 10% of the cell reads as a pose, such as a jump, and is never moved. A smaller hop is flattened, so leave the lock off for subtle motion. A frame with nothing visible or no transparency is left as it is and named.

Every cell uses the same nearest-neighbor scale. The sheet shares a palette drawn from visible pixels. No dithering or trimming is applied, and no alignment unless you lock the root. The sampled alpha is preserved, including partially transparent pixels and empty frames. Small details can disappear when downscaling. Check each frame at 1× and 4× before downloading the ZIP. It contains `sheet.png`, individual PNG frames and `manifest.json` with the frame order, pivot, palette and playback settings. If the source or settings change, preview again.

The grid allows 1–64 cells per side and up to 256 cells total. Target cells are at most 1024 pixels per side. Each source image can contain up to 16,777,216 pixels and a whole sequence up to 67,108,864. The output must fit within 8192 pixels per side and 4,194,304 pixels in total.

### Character Lab

The on-demand Character Lab workflow (`cozy.character-lab`, Extension API 1.43.0) needs only `workflows.contribute`. Open the Lab or go straight to poses, sprites, scenes, variants or transformations. Each workspace keeps a shared subject and up to four images. Each mode remembers its own prompt and controls. Transformations require a source image. Video and analysis actions stay unavailable.

Review a single action or up to eight distinct actions in Studio. A group requests one image per action before wildcard expansion. Changing the source, references, workspace, provider or mode cancels the review. For MCP, use `studio_generate` with recipe `character-lab`, an available `recipeParams.actionId` such as `poses:front` and the complete prompt. The first image supplies the character identity. Further images supply references or the other characters in a group pose.

The package includes individual WebP previews for actions and options in `extensions/character-lab/assets/examples/`.

### Sprite Atlas

The official Sprite Atlas workflow (`cozy.sprite-atlas`, Extension API 1.43.0) is available on demand. When you enable it, Studio checks its source and backs up the runs that an earlier Studio saved before copying them to extension storage. A missing reference or an export outside a run can prevent the copy. Studio then keeps the originals and leaves the extension off.

Choose a preset and cell size. Generate a strip through Studio's review or attach an image from the same workspace. Start animation rows with an idle strip. The first usable variant fills a row. Sync recovers jobs from that run. Studio preserves the original PNG, JPEG or WebP bytes before the extension normalizes the strip. Only uniform padding above and below the artwork can be removed. Slots keep their left-to-right order.

In a new animation atlas, you can choose Walk, Run, Idle, Jump, Strike or Visual effect for each motion row. Idle rows allow breathing to preserve the identity anchor. A plan sets the cell count, frame rate and loop for that row. Free restores the preset. The strip always runs left to right in playback order, with the original camera and facing. Start playback manually, pause or step through the poses to review them.

Compose regular rows into a PNG atlas and a JSON manifest, then run technical checks and review the artwork separately. Test images stay separate from the composed atlas. A newly composed atlas can be saved to the Library after confirmation when the run has an eligible completed job. Downloading the PNG and manifest works independently of that approval.

Choose **Reorder sheet** for an existing regular grid without gaps or margins. Use 1–64 rows and columns, 2–256 pieces total and up to 4,194,304 pixels. Select a piece, add comma-separated tags and move it by button or destination number. Restoring the original order preserves the tags. Download `sprite-grid.zip` before leaving this view. It contains `atlas.png` and `manifest.json` with each piece’s original cell ID, tags, source and destination coordinates. The original image stays intact.

The extension requires `workflows.contribute`, `workflows.runs`, `storage`, `catalog.read`, `images.process` and `outputs.capture`. Generation is available through Create. With Write access, `atlas_capture` accepts `operation: "outputs.capture"`, the exact PNG filename in `file` and its associated `jobId`. Repeating a capture returns its existing receipt.

### Asset Pack export

Asset Pack 1.1.6 requires Extension API 1.43.0. Its permissions are `workflows.contribute`, `catalog.read`, `images.process` and `storage` (required by the image API). Choose **Export from Library** in the editor, select up to 24 images in order and choose one thumbnail as the platform icon. Review the measured pixels, set the background color, then prepare and download the ZIP. Export runs locally and leaves the Library unchanged.

- Static PNG, JPEG and WebP sources can have up to 4,194,304 pixels and 32 MiB each. The ZIP is limited to 64 MiB. A changed or missing source requires a fresh selection.
- Each square PNG uses the chosen cell size. A visible subject surrounded by transparent pixels can be fitted to the 2–4 px margin and checked for 1–95% coverage. `pack.json` records the pivot, geometry and checks. Contact sheets show the set over checkerboard, black and white.
- Each ZIP includes an opaque Play icon at 512 px, PWA `any` icons at 192 and 512 px, and one ICO containing 16, 24, 32, 48 and 256 px images. For an isolated icon, it also includes PWA `maskable` icons inside the 80% safe circle and Android foreground and background layers at 432 px with a 264 px safe circle (66 of 108 dp). Opaque or edge-touching sources keep their full frame and skip those mask exports.
- With Organize access, `assetpack_prepare` accepts `workspaceId` and ordered `imageIds`. Open **Export from Library** and choose **Load agent selection** with an empty selection within five minutes. The latest proposal for that workspace lasts only while the extension server stays open. The user reviews and downloads the files.

`extensions/timeline` adds Timeline Frame on demand with Extension API 1.24.0. It requests `workflows.contribute` and `catalog.read` to show the workspace’s frame history. Select a previous frame in the film strip or use the arrow keys. Studio keeps the first frame as an identity and style reference. **Start** returns to that frame.

[`extensions/relight`](extensions/relight/README.md) (v1.0.2, Extension API 1.37.0) adds Relight to Create. Attach a picture as the first image, choose a preset or place the key light, and set its color, softness and intensity. Relight asks the provider to change only the lighting, so it needs one that supports precise edits. The optional **Relief** preview reads depth on your computer with a model of about 99 MB, downloaded only when you ask for it. It requests `workflows.contribute`, `workflows.pixels` and `runtime`. Agents use the recipe id `relight`.

`extensions/visual-perception` 1.1.5 requires Extension API 1.43.0 and pixel access for mask review. For registered maps, use Visual Perception. Studio checks the provider’s `perception_maps` capability and owns any recommended draft settings. The first of up to four references is the input. Select a map type to inspect the RGB instructions. For **Segmentation → Points and boxes**, click a point or drag a box. With the image focused, move with the arrow keys (Shift for one unit), press Enter to mark a point or each corner of a box, and Escape to cancel.

For an approximate guide, select **Relative depth** or **Object mask**. Pick a point inside the object, review the highlight over the original and confirm before saving the full-size binary PNG. Choosing a new point clears the review.

Agents can request `relative-depth` (warm near, cool far, no metric scale) or `object-mask` with integer `recipeParams` x and y from 0 to 1000 (center by default). Use `image_edit` with one source on a provider with `precise_edit`. The Library and MCP return drafts. Before using a mask, resize to the source, threshold above 127 and have a person review the overlay. Neither guide guarantees pixel registration.

Agents use `visual-perception` with `mode` set to `normals`, `depth`, `segmentation` or `shader_sheet`. For `segmentationVariant: "geometric"`, use the editor’s **Copy JSON** output as the string `annotationsJson`. Coordinates range from 0 to 1000, in `[y, x]` or `[ymin, xmin, ymax, xmax]` order. Use up to 32 marks and labels of up to 80 characters. Studio limits the entire serialized directive object to 16,000 characters. If long labels, escaped characters or the target focus exceed it, shorten the text or use fewer marks before retrying.

Agents can inspect the controls with `studio_recipes`, then use the recipe id with `studio_plan_generation` or `studio_generate`. Run `bun test extensions/sprite-sheet extensions/remaster extensions/cinematic extensions/camera extensions/timeline` for the workflow definitions. Each extension ships its card image under its own `assets/`.

Prompt Wizard analyzes Library images, keeps projects and chats, and turns references into editable prompts. It needs Studio API 1.42 or later in the 1.x series and a Studio build that allows the `wizard_` prefix. See the [agent guide](extensions/prompt-wizard/docs/agents.md) for MCP and WebMCP.

`extensions/organizer` is Organizer. It opens with a plan already made for the untidy images of the current workspace: one card per collection, with its name, images and tags. Rename a collection, leave a card or an image out, then tidy them all with one button. Nothing changes before that button, and one click undoes the run. It adds the `organizer_*` agent tools and a Library action.

Organizer 0.5.4 needs Extension API 1.32.0. An older Studio keeps the version it has. Existing plans and settings survive the update. Updating from 0.1.0 requires approval for `runtime` and `wildcards.read`. A plan made by Organizer itself always fits one run that can be undone: words that only one image has do not become tags. If a run fails before its first change, the plan returns to the review with its edits. If it fails later, finish the rest or undo what was written. New collections get their name in Studio's language, and a collection that exists under its name in the other language is reused.

In **Plan settings**, choose the workspace, add guidance, let the local model look at the images, or switch on **Use my lists**. With lists on, words of the selected wildcard lists can become tags. Workspace tags come first. Literal list phrases fill any remaining slots up to 200 tags, with spaces converted to hyphens. Templates and nested references are excluded. List tags that are new to the workspace count toward **New tags per image**; at zero, no list is read.

Agents can read `organizer_get_settings`. Only when the user asks, set `useWildcardLists` through `organizer_update_settings`, search with `organizer_get_settings({ "wildcardQuery": "" })` and submit the selected `wildcardListIds` in order. If a selected list disappears, deselect its id before suggesting again. Plans that an agent proposes do not use lists.

`extensions/comfyui` is ComfyUI Starters. It ships six starter presets (SD 1.5 Quick, SD 1.5 Image to image, SDXL-Lightning, Z-Image Turbo, FLUX.2 klein 4B and its edit preset) and four low-VRAM variants with a pinned model catalog. Studio reads these files without starting a process.

Z-Image Turbo and FLUX.2 klein 4B each have two experimental text-to-image variants. NVFP4 uses core ComfyUI nodes and may run more slowly on GPUs that emulate it. GGUF Q4_K_M needs the `UnetLoaderGGUF` node from [ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF). Both keep the standard Qwen encoder and VAE loaders.

Each variant generated one 1024 × 1024 image in a local test. The minimum VRAM requirement remains unknown (`minVramGb: 0`). File sizes describe disk use. A matching file name on an existing server does not verify that file’s hash or license.

Create → provider menu → **ComfyUI models** lists these presets. One button there adds the provider, downloads its files after the user's click and selects it when it is ready.

Version 1.3.3 needs Extension API 1.6.0. In Settings → Extensions it shows each detected install with its state and one button: Start, Open for Comfy Desktop, or Stop for a server Studio started. The first start of an install asks for permission. Studio continues that start after Allow; Studio 1.0.0-beta.1 needs a second click on Start. Memory (`default`, `lowvram` or `cpu`) and the idle time are saved as soon as they change, and starts from Create and the ComfyUI status use them too. Revoking the grant cancels a pending start and prevents future starts. A running server stays available until stopped, idle or the extension is disabled. Studio stops only the servers it started.

A failed start says why: `exited`, `no_answer`, `program` (its program could not run), `other_running`, `python_not_found`, `path_refused`, `desktop_not_found` or `start_failed`. The reason has a fixed text, so no local path or log line reaches the view or an agent.

The revision 2 presets expose a checkpoint or diffusion model selector in Create. Studio lists that loader’s options from the saved ComfyUI server. Choosing a model overrides the pinned default for one run. Existing providers keep their saved controls.

Agents can read `comfyui_status {}`, which includes the saved `profile`, a pending start in `starting` and the reason of the last failed one in `failure`. Full control adds `comfyui_start { installId?, profile? }` (default, lowvram or cpu; without one it uses the saved profile) and `comfyui_stop { handle }`. Wait for the user's action on `user_action_required`. Only stop a server you started. An attached server has no handle. The extension uses `ctx.comfy` for process control. The build checks emitted bundles for direct process launch APIs.

## Studio checkout

The SDK reads the contract from a Cozy Studio checkout next to this one (`../cozy-studio`). To use another checkout, such as a Studio worktree, set `COZY_STUDIO_DIR` to its folder before `bun run check`, `bun run build` or `bun run pack`.

## Commands

```bash
bun install
bun run check          # TypeScript, every extension.json, and a scan for local paths, emails and keys
bun run build          # all extensions into dist/<id>/
bun run build hello    # one extension, by folder name
bun run pack           # write ZIPs and both release indexes to packs/
```

## Try an extension in Studio

1. Run `bun run build`.
2. Start Studio with `STUDIO_EXTENSION_SOURCES` pointing at this repository's `dist` folder.
3. In Studio, open Settings → Extensions and turn the extension on. A dev folder always shows the trust dialog the first time.
4. After a change, run `bun run build` again and select **Reload** on the extension. Studio runs the new build without asking again; installed releases, unlike dev folders, are pinned to their files.

## Writing an extension

- **Wildcard instructions.** Require `code.studioApi: "^1.43.0"` and list model text under `code.contributes.workflows[].instructionFields`. Examples include `identityAnchor`, `subjects[selected]`, `layers[selected].brief`, `cellPrompts[grid*]` and `annotationsJson:json[*].label`. Keep IDs, options and filenames out. When inputs vary by action, set `conditionalInstructions: true` and return the active subset as `instructionFields` in the proposal. An empty subset leaves only the prompt and exclusions.
- **Review and generation.** Pass the base prompt and controls separately. Keep `buildSpec` pure. Studio can ask for a proposal before calling the server builder with resolved inputs. Compose copies from those inputs. A repeated value in two independent fields counts twice. Every combination allows up to 16 jobs. Use `uiComponents(host).InstructionEditor` with `label`, `placeholder`, `rows` (2 or 3), `value` and `onChange` for the same menu and chips as Create. Compact plain fields work too.

- **Manifest.** `extension.json` has `kind: "code"`, an id `publisher.name`, the Studio and API version ranges, the permissions, the tools with their JSON Schemas, and the rail item. `title` and `description` are English; `labels.es` holds the same two texts in Spanish, and Studio shows them when its interface is in Spanish. Studio validates it with the same parser `bun run check` uses.
- **Server.** The default export of `server/index.ts` is `defineServer((ctx) => ({ routes, tools, start, stop }))`. `routes.fetch` answers `/api/ext/<id>/*`. `ctx` is the only door to Studio: storage, settings, the Library, events and logs, each behind a permission.
- **UI.** The default export of `ui/index.tsx` is `defineUi((host) => ({ views: { main }, workflows }))`. React comes from Studio's page: the build keeps `react`, `react/jsx-runtime` and `react-dom` external, so never bundle another copy. Use `host.ui` primitives and Studio's CSS tokens with styles scoped to your view's root; do not rely on Studio's utility classes. Set the margin around the view and the gap between panels with `var(--gutter, 12px)`, and the padding inside a panel with `var(--panel-inset, 12px)`, so the view lines up with Studio.
- **Tools.** Each tool in the manifest needs a handler with the same name, wrapped in `defineTool`. Studio checks the agent's access level before it calls the handler; the handler still validates its arguments.
- **Tool errors.** Throw `new ToolError(code, message, status)` from the SDK to give the agent a lowercase error code and a 400, 404 or 409 status instead of a generic failure.
- **Workflows.** A Create workflow (API 1.3.0) is declared in `code.contributes.workflows` with the `workflows.contribute` permission: its recipe id (`<extensionId>/<name>`), labels, tasks, a params JSON Schema, the reference limit and `mcp` (`generate` or `ui-only`). Studio lists and checks it without starting a process. For agents, the server registers `workflows: { [recipeId]: defineWorkflow({ buildSpec }) }`: `buildSpec` is pure and answers only the task, prompt, directives, quality texts and one role per reference; Studio refuses any other field and picks the provider, model and output. Start from `templates/workflow`.
- **Create view.** From API 1.3.1 the UI registers `workflows: { [recipeId]: { View, buildSpec } }`, with the same `buildSpec` as the server from one shared file. The view gets `params`, `setParams`, `prompt`, `setPrompt`, the reference count, `isGenerating`, `generateBlock`, `generate()`, `workspaceId`, `providerId` and `language`, and draws with `createComponents(host)` (`Layout`, `Results`) and `uiComponents(host).ControlDropdown`; put each explanation in the dropdown's `tooltip`. From API 1.3.2 the picker lists every workflow of an enabled extension: `category` picks its group (`create`, `character`, `story`, `animation` or `game-assets`), `icon` one of Studio's icon keys (such as `image`, `user` or `movie`) and `card` a 4:3 image under `assets/`. Without a card the picker shows the icon. `requires` names the provider features the workflow needs (`multi_reference`, `precise_edit`, `exact_layout`, `perception_maps`) and `minInputImages`; Studio then offers it only on providers that have them.

- **Provider presets.** From API 1.4.0 an extension with the `providers.presets` permission lists ComfyUI workflows in `code.contributes.providerPresets` (an id, a `presets/<id>.cozy-provider.json` file and en/es labels) and pins their model files in `code.contributes.modelSets` (`models/catalog.json`: name, ComfyUI models folder, Hugging Face URL, size, sha256, license and whether it allows commercial use). A preset file is a `.cozy-provider.json` without `id`, plus a `preset` block (id, version, task, profile, minimum VRAM, license) and `modelFiles`: for each loader input, its models folder and the accepted file names in order of preference. Studio offers each preset under **ComfyUI models**, in Create's provider menu and in Settings → Providers, checks the user's ComfyUI for the files and writes the listed name into the loader. An extension made only of presets needs no `server` or `ui`. `bun run check` runs Studio's preset and catalog parsers.

## Releases

`bun run pack` builds the approved set. Each ZIP contains a forward-slash `sha256sums.json` file. Publish each ZIP as a GitHub release asset under the entry's `tag` before publishing the catalog. Studio checks the ZIP against its index entry and each file against the list inside.

- `packs/index.json` is a byte-for-byte copy of the root index for older clients. Keep it unchanged. The beta with Extension API 1.23 rejects the entire catalog if an offer declares an unknown permission.
- `packs/index-api-1.38.json` is the candidate for the official catalog at the repository root. The first build carries over existing releases from `index.json`. Later builds update only the packed entries in the published versioned catalog. Studio reads this file directly. Its name comes from the Studio checkout and stays fixed across compatible API updates. Both indexes use schema version 1.

The release list in `tools/pack.ts` selects the workflows to offer on first run. Every entry carries the manifest's title, description and icon, which Studio shows before installation. For each workflow, the index also includes `default: true` and a `workflowOffer` with the recipe IDs and permissions from the built manifest. Studio checks those fields before installation. New installations start with these workflows off. Only the user can enable them.

Release signing (Ed25519) is reserved: the index has a `signature` field and `pack` has a `--sign` hook, which refuses until signing is set up. Never commit signing keys.

## License

MIT. See [LICENSE](LICENSE).
