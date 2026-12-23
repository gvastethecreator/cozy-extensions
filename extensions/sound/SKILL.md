---
name: sound
description: "Use Sound for short effects and loops. For an existing waveform use the panel editor."
---

# Sound

## Requirements

Open Sound. Preset synthesis runs locally without a provider, model or source image. A picture is optional.

## Steps

1. Read `sound_status()`. If a suggestion is pending, let the user review it first.
2. Offer a short pickup effect with `sound_enqueue(preset=coin)`. The user decides whether to load the preset.
3. Ask the user to preview and play it, then export WAV before closing. There is no automatic Library save.

## Review

Listen at a comfortable volume and check the loop seam. If the view closed, reopen it before another suggestion. Offer a shorter tail for a repeated game action.
