# Convert a copy to pixel art

Open [Sprite Atlas](../extensions/sprite-atlas) from a Library selection of up to 32 pictures in one workspace. Pick a sheet and enter its grid. You can also start from a composed row or the completed frames of an [Animation Sequence](../extensions/animation-sequence).

Conversion runs locally and leaves the originals in place. Download the result before you leave. Studio does not save it to the Library.

## Choose a grid

Use cells without gaps or margins. Put one state in each cell in reading order. Match the target cell's aspect ratio to the source. Choose 2–256 colors.

For animation and effects, set the pivot, loop and an integer frame rate from 1 to 60 fps. The pivot starts at the lower edge's midpoint. Measure from the top left of the original cell. Stills can omit it. Use another workflow for variable frame times or tile edges.

## Read the preview

Studio measures color changes across rows and columns. The result is a suggestion.

- **Exact grid** means each logical pixel forms an equal square block. Studio selects a matching cell size when the dimensions divide evenly.
- **Uneven or soft blocks** means blocks vary in size, blur or alignment.
- **No block structure** means conversion can lose fine detail. Heavy blur on blocks of five pixels or less can produce this result.

**Lock root and scale** starts off. The root is the bottom center of visible pixels. The preview flags frames more than 2% of a cell away from the common root. The lock moves those frames without resizing or cropping. It leaves offsets above 10% alone to preserve poses such as jumps. Leave it off for smaller hops. Empty or fully opaque frames stay in place.

The sheet uses nearest-neighbor scaling and a shared palette from visible pixels. It preserves sampled transparency, including partial alpha and empty frames. It applies no trimming or dithering.

## Check the download

Inspect each frame at 1× and 4×. Preview again after changing the input or settings. The ZIP contains `sheet.png`, individual PNG frames and `manifest.json` with playback order, pivot, palette and timing.

| Item | Limit |
| --- | --- |
| Grid | 1–64 cells per side, 256 total |
| Target cell | 1024 pixels per side |
| Source | 16,777,216 pixels per image and 67,108,864 per sequence |
| Output | 8192 pixels per side and 4,194,304 pixels total |
