# id2ai

Two Illustrator ExtendScripts, run from **File > Scripts > Other Script...**:

| Script | What it does |
|---|---|
| `indd2ai_v0.10.jsx` | Converts an InDesign file (or a PDF) to Illustrator: one artboard per page. |
| `stb2ai_v0.4.jsx` | Splits storyboard pages (many small frames per page) into one full-size canvas per frame for motion work. |

Both ask for the file, the pages, and how to save:

- **One .ai with all artboards**, and/or
- **One .ai per page** (indd2ai, in a `<name>_pages` folder) or **per frame** (stb2ai, in a `<name>_frames` folder).

Output goes next to the source file. A partial run gets the page range in its name (`_p3-4`), so it never overwrites a full one.

# indd2ai: InDesign to Illustrator

- one artboard per page, laid out in a grid so multi-page files fit on the canvas
- the InDesign layer stack is kept
- linked files (`.psd`, `.ai`, `.tif`, ...) stay as linked `PlacedItem`s inside a clip group, not embedded
- convert all pages, or a list/range such as `1, 2, 4, 5`, `1-5` or `1 to 5`
- a **PDF** works too, without InDesign: one artboard per page, but one layer (Illustrator ignores PDF layers) and images embedded. Use the `.indd` to keep layers and links.

## Usage

1. Open Illustrator. For an `.indd`, InDesign must be installed; the script launches it if needed.
2. **File > Scripts > Other Script...** and choose `indd2ai_v0.10.jsx`.
3. Pick the InDesign file or PDF, the pages, and how to save.

## How it works

1. For an `.indd`, Illustrator sends a function to InDesign through **BridgeTalk**. InDesign exports each page/layer separately: runs of ordinary items become one-page PDFs, and each linked graphic frame is recorded as a link entry (file + frame/image bounds) in a manifest in the temp folder.
2. Illustrator waits for a `.done` file (up to 30 minutes), then rebuilds each page: it opens the PDF segments, copies their artwork onto the matching layer, and places the links as real linked files clipped to their frames. A PDF source is placed on its artboards and embedded instead.
3. Per-page files are copies of each artboard's artwork. Temporary files are cleaned up and a summary is shown.

## Versions

Both scripts are pre-release, so versions are 0.N (`_v0.N.jsx`). They were first numbered N.0.0 (`_vN.jsx`); 0.1-0.8 exist only in git history, under those old file names.

| Version | File | Change |
|---|---|---|
| 0.1 | *(git history: `indd2ai_v1.jsx`)* | Everything via PDF, links embedded. |
| 0.2 | *(git history: `indd2ai_v2.jsx`)* | Linked files kept as links; artboards in one row. |
| 0.3 | *(git history: `indd2ai_v3.jsx`)* | Artboards in a grid. |
| 0.4 | *(git history: `indd2ai_v4.jsx`)* | Pages of a different size/orientation than page 1 are no longer offset. |
| 0.5 | *(git history: `indd2ai_v5.jsx`)* | Page selection (all pages or a list/range). |
| 0.6 | *(git history: `indd2ai_v6.jsx`)* | Correct stacking order (items read front -> back from `allPageItems`); ASCII-safe paths to InDesign. |
| 0.7 | *(git history: `indd2ai_v7.jsx`)* | Page-size clipping masks that hide nothing are released; masks that crop something are kept. |
| 0.8 | *(git history: `indd2ai_v8.jsx`)* | Empty layers are removed from the result. |
| 0.9 | `archived/indd2ai_v0.9.jsx` | Linked .ai/.pdf cropped like in InDesign (logo size); images with hidden PSD layers or a clipping path rendered by InDesign; missing links listed. |
| 0.10 | `indd2ai_v0.10.jsx` | PDF input; save one .ai with all artboards and/or one .ai per page. **Current.** |

Known issue: with `.indd` input, some InDesign fades (gradient feathers) can come out solid, because their opacity masks are left behind when the copied art is moved into place (e.g. the 14-15 sec bubble on the test sample). PDF input and stb2ai are not affected.

# stb2ai: storyboard frames

Turns a storyboard page made of many small frames (e.g. 10-12 frames on one 1920×1080 page) into one full-size canvas per frame for motion work.

- Input: a **PDF** or an **InDesign file** (`.indd` input keeps the InDesign layers and linked files, using the same export as indd2ai).
- Frames are found automatically: the largest rectangles of one repeated size on the chosen pages.
- Frames smaller than 1080 on the short edge are scaled up to **1080** (the long edge follows the frame ratio, max 1920, the same for every frame): 4:5 frames → 1080 × 1350. Frames that are already 1080 or larger keep their size.
- Everything outside the frames is left out (timings above, captions below, page header and logo). Objects that stick out of a frame are kept whole, as in indd2ai.
- Output, next to the source file (either or both):
  - `<name>_frames_p3-4.ai`: all frames, laid out like the storyboard, one artboard per frame named after its timing label (`01 0-3 sec`, ...)
  - `<name>_frames_p3-4/`: one `.ai` per frame (`01_0-3 sec.ai`, ...)

Usage: **File > Scripts > Other Script...**, choose `stb2ai_v0.4.jsx`, pick the PDF or `.indd`, enter the storyboard pages (e.g. `3-4`) and how to save.

Raster images keep the resolution they have in the source. A PDF export often has low-resolution photos, and these get soft when they are scaled up about 4×. Use the `.indd` for sharp linked images.

## Linked files (both scripts, `.indd` input)

The linked files must be reachable: at their original path, next to the `.indd`, or in a `Links` folder next to it (as in an InDesign package). InDesign exports a missing link as its low-res preview, so a logo can come out as a white box. Both scripts list any missing links at the end.

## Versions

| Version | File | Change |
|---|---|---|
| 0.1 | `archived/stb2ai_v0.1.jsx` | First version (named storyboard2ai until 0.3). |
| 0.2 | `archived/stb2ai_v0.2.jsx` | Missing InDesign links are reported; frames are only scaled up, never down. |
| 0.3 | `archived/stb2ai_v0.3.jsx` | Linked .ai/.pdf cropped like in InDesign (logo size); images with hidden PSD layers or a clipping path rendered by InDesign; no image downsampling. |
| 0.4 | `stb2ai_v0.4.jsx` | Renamed to stb2ai; save one .ai with all frames and/or one .ai per frame. **Current.** |
