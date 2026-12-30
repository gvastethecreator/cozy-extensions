# Sprite Atlas

Assemble strips into a game atlas with a PNG and a JSON manifest.

![Sprite Atlas in Studio. The fox example playing the eight frames of its run cycle](../../docs/images/sprite-atlas.webp)

## Use it

1. In **Create → Sprite Atlas**, choose **Platformer character**. With no prompt or references, select **Try example** and **Play** to see the fox run.
2. For your own atlas, start with the idle row. Attach a strip from this workspace or review a request to generate one.
3. Play each row. Check the feet and cell edges. Compose the atlas and download the PNG and JSON separately.

## Settings

Match columns and cell size to your game. Set a motion for each animation row. **Free** restores the preset. **Sync** checks jobs from the same run.

## Permissions

- `workflows.contribute` — Add the workflow to Create.
- `workflows.runs` — Track the jobs in a saved run.
- `wildcards.read` — Read wildcard lists for text choices.
- `storage` — Keep extension data on this computer.
- `catalog.read` — Read pictures and metadata from the Library.
- `images.process` — Ask Studio to process images locally.
- `outputs.capture` — Send an eligible export to Studio for a confirmed Library save.

## Limits

Generation needs exact layout support. A square picture cannot replace a wide strip. A Library save needs a new composition, an eligible completed job and confirmation.

## Version

Optional · [cozy.sprite-atlas 1.6.9](extension.json) · Studio `>=0.3.0` · Extension API `^1.43.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)

[Saved runs and upgrades](../../docs/runs.md)

## Existing sheets

Choose **Reorder sheet** for a regular grid without margins or gaps. Use 1–64 columns and rows, 2–256 pieces in total and up to 4,194,304 pixels. Select a piece and give it comma-separated tags. Move it by button or destination number. Restoring the order preserves tags.

Download `sprite-grid.zip` before leaving. It contains `atlas.png` and `manifest.json` with cell IDs, tags and coordinates before and after the move. You can also [convert a copy to pixel art](../../docs/pixel-art.md).
