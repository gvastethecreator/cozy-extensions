# Animation Sequence

Build a loop one pose at a time and download a GIF or WebM.

![Animation Sequence in Studio. The flight example playing in the eight-frame timeline](../../docs/images/animation-sequence.webp)

## Use it

1. Open **Create → Animation Sequence**. In a new sequence with no references, select **Try example** and **Play** to watch the flight without generating anything.
2. For your own walk cycle, choose **Walk** for six frames at 6 fps. Keep the first pose as the identity reference.
3. Attach pictures from the workspace or review each generation. Play across the loop seam. Correct any sliding feet before export.

## Settings

Choose **Free** for 2–48 frames at 1–30 fps. Plan in order or fill gaps between keyframes. Use **New choices** to change wildcard picks.

## Permissions

- `workflows.contribute` — Add the workflow to Create.
- `workflows.runs` — Track the jobs in a saved run.
- `wildcards.read` — Read wildcard lists for text choices.
- `storage` — Keep extension data on this computer.
- `catalog.read` — Read pictures and metadata from the Library.
- `images.process` — Ask Studio to process images locally.
- `outputs.capture` — Send an eligible export to Studio for a confirmed Library save.

## Limits

Use a multi-reference provider for generation. Match the frame aspect ratio. Saving a GIF to the Library requires a completed job with a live image in the sequence and separate confirmation.

## Version

Optional · [cozy.animation-sequence 1.5.10](extension.json) · Studio `>=0.3.0` · Extension API `^1.43.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

[Saved runs and upgrades](../../docs/runs.md)

## Playback and export

Walk draws frames in the order 1, 6, 4, 2, 3, 5. It plays them in order from 1 to 6. **Sync** checks this sequence's jobs after a restart. A manual replacement takes priority over a late result.

- **Export video** needs at least two consecutive completed frames and WebCodecs with VP9 encoding. Set speed, direction and a solid background for transparency. Ping-pong plays three frames as 1, 2, 3, 2. Download the single WebM cycle before leaving.
- **GIF** keeps the source files intact. Above 8,388,608 total pixels, review the smaller output dimensions before you export. Export again if the file authorization expires or Studio restarts.
- For a limited palette, [convert a copy to pixel art](../../docs/pixel-art.md).

The WebM writer uses [Mediabunny](https://registry.npmjs.org/mediabunny/1.66.8) under the [Mozilla Public License 2.0](https://mozilla.org/MPL/2.0/). Its [source archive](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) includes `src/`.
