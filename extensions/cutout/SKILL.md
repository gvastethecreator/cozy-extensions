---
name: cutout
description: "Use Cutout to remove a background locally. Use Relight to keep the scene and change its lighting."
---

# Cutout

## Requirements

Open Cutout and use Library IDs. Flat color needs no download. Automatic needs hardware WebGPU with shader-f16 and a user-approved 109.5 MiB model. Neither mode spends provider usage.

## Steps

1. Read `cutout_status()`. For queueing use Organize access or higher. At most four requests can be pending. For a large selection offer Remove background in the Library. Preview one representative edge first.
2. For one requested preview use `cutout_enqueue(imageId, mode)` with model, or `cutout_enqueue(imageId, mode, color, tolerance)` with color, a #RRGGBB value and tolerance 0–255. For example, use {"imageId":"example.image","mode":"color","color":"#ffffff","tolerance":18}.
3. Read `cutout_status(jobId)`. A preview still needs the user to choose Save to Library. Check for saved before reporting success. Unknown can mean an expired request. Check the strip before enqueueing again.

## Review

Inspect hair and holes on light and dark backgrounds. If flat color removes part of the subject, reduce tolerance. Offer another preview before processing the rest.
