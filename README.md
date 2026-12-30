# Cozy Extensions

Add tools to [Cozy Studio](https://github.com/gvastethecreator/cozy-studio/releases/tag/v1.0.0-beta.2) to plan scenes, edit pictures, build game art and organize your Library.

[![Animation Sequence in Studio playing the eight frames of a pilot flying over mountains](docs/images/animation-sequence.webp)](extensions/animation-sequence)

[Browse the gallery](https://cozystudio.dev/extensions/) · [Install and update](#install-and-update) · [What you need](#what-you-need) · [Build your own](#build-your-own)

## Choose an extension

The [Studio catalog](index-api-1.38.json) lists the available versions. **Starter** means Studio downloads it on a fresh online setup and leaves it off. **Optional** means you install it when you need it. Open a guide for the controls, permissions and limits.

### Plan a character or scene

<p><a href="extensions/character-sheet"><img src="extensions/character-sheet/assets/character.webp" alt="Character Sheet workflow artwork" width="136" align="left"></a><strong><a href="extensions/character-sheet">Character Sheet</a></strong> · Starter · 1.0.5<br>Draw the same character from several angles on one page.</p>
<br clear="all">

<p><a href="extensions/character-lab"><img src="extensions/character-lab/assets/character-lab.webp" alt="Character Lab workflow artwork" width="136" align="left"></a><strong><a href="extensions/character-lab">Character Lab</a></strong> · Optional · 1.3.5<br>Try poses, scenes or variations without rewriting the character description.</p>
<br clear="all">

<p><a href="extensions/camera"><img src="extensions/camera/assets/camera.webp" alt="Camera View workflow artwork" width="136" align="left"></a><strong><a href="extensions/camera">Camera View</a></strong> · Starter · 1.0.6<br>Frame a subject from a new angle with a 3D camera preview.</p>
<br clear="all">

<p><a href="extensions/cinematic"><img src="extensions/cinematic/assets/cinematic.webp" alt="Cinematic Storyboard workflow artwork" width="136" align="left"></a><strong><a href="extensions/cinematic">Cinematic Storyboard</a></strong> · Optional · 1.1.2<br>Turn a scene description into a storyboard with a shot for each beat.</p>
<br clear="all">

<p><a href="extensions/timeline"><img src="extensions/timeline/assets/timeline.webp" alt="Timeline Frame workflow artwork" width="136" align="left"></a><strong><a href="extensions/timeline">Timeline Frame</a></strong> · Starter · 1.0.6<br>Show what happens just before or after a selected frame.</p>
<br clear="all">

### Edit a picture

<p><strong><a href="extensions/cutout">Cutout</a></strong> · Optional · 0.3.5<br>Remove a background on your computer and keep the original.</p>

<a href="extensions/cutout"><img src="docs/images/cutout.webp" alt="Cutout in Cozy Studio" width="100%"></a>

<p><a href="extensions/relight"><img src="extensions/relight/assets/relight.webp" alt="Relight workflow artwork" width="136" align="left"></a><strong><a href="extensions/relight">Relight</a></strong> · Starter · 1.0.4<br>Move the key light in a picture while keeping the subject in place.</p>
<br clear="all">

<p><a href="extensions/remaster"><img src="extensions/remaster/assets/remaster.webp" alt="Remaster workflow artwork" width="136" align="left"></a><strong><a href="extensions/remaster">Remaster</a></strong> · Starter · 1.1.1<br>Restore a worn image or reinterpret it in another style.</p>
<br clear="all">

<p><a href="extensions/visual-perception"><img src="extensions/visual-perception/assets/visual-perception.webp" alt="Visual Perception workflow artwork" width="136" align="left"></a><strong><a href="extensions/visual-perception">Visual Perception</a></strong> · Starter · 1.1.5<br>Turn a picture into a depth map, surface normals or an object mask.</p>
<br clear="all">

### Make sprites and animation

<p><a href="extensions/sprite-sheet"><img src="extensions/sprite-sheet/assets/spritesheet.webp" alt="Sprite Sheet workflow artwork" width="136" align="left"></a><strong><a href="extensions/sprite-sheet">Sprite Sheet</a></strong> · Starter · 1.0.6<br>Draw a grid of poses or animation frames in one image.</p>
<br clear="all">

<p><a href="extensions/sprite-atlas"><img src="extensions/sprite-atlas/assets/sprite-atlas.webp" alt="Sprite Atlas workflow artwork" width="136" align="left"></a><strong><a href="extensions/sprite-atlas">Sprite Atlas</a></strong> · Optional · 1.6.9<br>Assemble strips into a game atlas with a PNG and a JSON manifest.</p>
<br clear="all">

<p><a href="extensions/animation-sequence"><img src="extensions/animation-sequence/assets/animation-sequence.webp" alt="Animation Sequence workflow artwork" width="136" align="left"></a><strong><a href="extensions/animation-sequence">Animation Sequence</a></strong> · Optional · 1.5.10<br>Build a loop one pose at a time and download a GIF or WebM.</p>
<br clear="all">

### Find and organize pictures

<p><strong><a href="extensions/image-search">Image Search</a></strong> · Optional · 0.1.3<br>Find Library pictures by description or by visual similarity.</p>

<a href="extensions/image-search"><img src="docs/images/image-search.webp" alt="Image Search in Cozy Studio" width="100%"></a>

<p><strong><a href="extensions/organizer">Organizer</a></strong> · Optional · 0.5.8<br>Review proposed collections and tags before changing the Library.</p>

<a href="extensions/organizer"><img src="docs/images/organizer.webp" alt="Organizer in Cozy Studio" width="100%"></a>

### Work with prompts and models

<p><strong><a href="extensions/prompt-wizard">Prompt Wizard</a></strong> · Optional · 0.2.8<br>Save prompts, discuss a reference or improve wording in Create.</p>

<a href="extensions/prompt-wizard"><img src="docs/images/prompt-wizard.webp" alt="Prompt Wizard in Cozy Studio" width="100%"></a>

<p><strong><a href="extensions/comfyui">ComfyUI Starters</a></strong> · Optional · 1.3.4<br>Connect Studio to a local ComfyUI server and choose a model preset.</p>

<a href="extensions/comfyui"><img src="docs/images/comfyui.webp" alt="ComfyUI Starters in Cozy Studio" width="100%"></a>

## Install and update

1. Open **Studio Settings → Extensions**. Find the name under **Workflows**, **Tools** or **Providers**. Expand the arrow beside the name to see the source and version.
2. If the row shows **Install**, select it. Wait for the switch to appear. A new installation starts off.
3. Read what the extension can do. Turn on the switch and review any permission request. Open the extension where its guide says to look.
4. When **Update** appears, check the new version and select it. If Studio asks for new permissions, review them before you turn the extension back on.

If the catalog fails to load, check your connection. If GitHub reports a rate limit, wait for it to reset before you try again.

A permission tells you which Studio operations the code can request. Reading pictures, changing tags and saving a copy are separate operations. Pixel access lets a workflow read the selected image. Install code only from a source you trust. See [security and reporting](SECURITY.md).

## What you need

Cozy Studio 1.0.0-beta.2 includes Extension API 1.44.0. Each guide lists the Studio and API versions it needs. Check the platform and hardware requirements before you download a model.

- **Create** needs a compatible provider to generate images. Check usage and credits before each request or retry. You can plan frames or assemble existing strips without generating new pictures.
- **Local tools** can work without provider credits. Organizer can use prompts and tags. Cutout can remove a flat color. Image Search needs a separate CPU model and an index.
- **Disk space** depends mostly on models. On Windows x64, Image Search needs about 597 MB plus its index. Optional downloads include 99 MB for Relight and 109.5 MiB for Cutout. Check each guide before downloading larger models.
- **ComfyUI** is only necessary for its own presets. Install the server, nodes and models separately. Check each model's license and hardware requirements.

## Build your own

[Build a working poster extension](docs/quick-start.md) from an empty folder.

[SDK and manifest](docs/sdk.md) · [Contribute and test](CONTRIBUTING.md) · [Releases and catalog](docs/releases.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
