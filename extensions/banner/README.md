# Banners

Enable Banners in Settings → Extensions, then open Create → Banners. Choose one of five layouts, fill three cells from the current Library or use the example, and export a 1920 × 960 PNG. Drag a cell or its corner. Arrow keys move a cell and Shift with an arrow resizes it. Undo with Ctrl+Z or Command+Z in the editor.

Each image request needs a separate review. Studio checks usage and asks for credit approval according to your settings. A rejected job leaves the old image in place. Only Retry starts a new request. Stop waiting detaches the cell and leaves any accepted job in Studio.

## Agents

Read the workspace with `banner_read`. Pass its draft and revision to `banner_save`. Layout boxes are integer x, y, w and h on a 12 by 6 grid. Omit layout to use the preset. A stale save requires a fresh read.

Only for a requested new picture, call `banner_prepare` with the workspace, revision and cell number (1–3). Use the returned prompt, requestId, recipeId, recipeParams and count with `studio_generate` under the normal provider and filing rules. Omit the returned revision from the generation call. Follow the job with `studio_batch` and read the draft again. Never retry automatically. To release a pending cell without generating, choose Stop waiting in the editor.

Keep Banners open on the workspace for `banner_export`. The open editor renders that revision with the same fonts and pixels as Download. The tool returns a new PNG path in extension storage. This does not add an image to the Library.

The cover, layout previews and three sample pictures ship with the extension. Choosing the example keeps your grid and does not start a generation. The bundled grid geometry retains its MIT notice in `assets/LICENSE.txt`.
