# Sound

Create a local effect without a model download or provider usage. Load a suggested preset only if it suits the scene.

Listen at a comfortable volume and check the loop seam. If the view closed, reopen it before another suggestion. Shorten the tail for repeated game actions.

[Agent instructions](SKILL.md)

Open Sound from the rail or send one image from the Library. If Studio supplies only an image ID and several workspaces exist, select the source workspace. Sound checks the image against that workspace before returning tags or a thumbnail. The optional pitch suggestion uses only the thumbnail's brightness.

Type “short bright coin” or “moneda aguda corta”, or choose a preset. Preview prepares the WAV. Press Play to listen, Loop to repeat and Export WAV to download one cycle. No autoplay. The take, source ID, settings and noise seed stay in the open panel. Download before closing. Files are never saved to the Library.

- Effects last 0.1–3 seconds. Wind and rain last 4–12 seconds. The note loop repeats an editable eight-beat phrase for two or four bars in 4/4.
- Open canonical little-endian PCM16 WAV without extra chunks, mono or stereo at 22.05, 44.1 or 48 kHz. Maximum 30 seconds and 8 MiB.
- Start is inclusive and end exclusive, in frames. Keep trims the clip. Silence mutes that region in place. A loop crossfade shortens the selection by the overlap. Normalization targets −1 dBFS across both channels and asks before boosts over 12 dB. Undo restores the previous take.

## Notices

The browser worker includes the adapted sample builder from [ZzFX 1.4.1](https://github.com/KilledByAPixel/ZzFX) with pitch randomness disabled and a supplied seed, and a reduced single-instrument renderer from [ZzFXM 2.0.3](https://github.com/keithclark/ZzFXM) with absolute beat positions and wrapped release tails. Both are MIT licensed. See [ZzFX](assets/ZzFX-LICENSE.txt) and [ZzFXM](assets/ZzFXM-LICENSE.txt) for the full notices.
