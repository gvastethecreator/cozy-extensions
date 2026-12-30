# Timeline Frame

Show what happens just before or after a selected frame.

![Timeline Frame in Studio. Filmstrip with a starting frame and the controls for the next shot](../../docs/images/timeline.webp)

## Use it

1. Open **Create → Timeline Frame**. Select a picture in the filmstrip or use **Create from prompt** for the first frame.
2. Choose **Before** or **After**. Describe one change, generate the next picture and compare the positions.

## Settings

Set the interval and amount of movement. Use the arrow keys to select a frame. **Start** returns to the first one.

## Permissions

- `workflows.contribute` — Add the workflow to Create.
- `catalog.read` — Show the workspace frame history.

## Limits

A multi-reference provider uses the first frame to help preserve identity and style. If you remove the selected frame, choose another before generating.

## Version

Starter · [cozy.timeline 1.0.6](extension.json) · Studio `>=0.3.0` · Extension API `^1.44.0`

[Install and update](../../README.md#install-and-update) · [Agent guide](SKILL.md)
