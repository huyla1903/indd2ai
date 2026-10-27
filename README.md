# id2ai

An Illustrator ExtendScript that converts an InDesign file (`.indd`/`.indt`) into an Illustrator document while keeping its structure:

- one artboard per page, laid out in a grid so multi-page files fit on the canvas
- the InDesign layer stack is kept
- linked files (`.psd`, `.ai`, `.tif`, ...) stay as linked `PlacedItem`s inside a clip group, not embedded
- convert all pages, or a list/range such as `1, 2, 4, 5`, `1-5` or `1 to 5`

## Usage

1. Open Illustrator (InDesign must be installed; the script launches it if needed).
2. **File > Scripts > Other Script...** and choose `indd2ai_v8.jsx`.
3. Pick the InDesign file and the pages to convert.

## How it works

1. Illustrator sends a function to InDesign through **BridgeTalk**. InDesign exports each page/layer separately: runs of ordinary items become one-page PDFs, and each linked graphic frame is recorded as a link entry (file + frame/image bounds) in a manifest in the temp folder.
2. Illustrator waits for a `.done` file (up to 30 minutes), then rebuilds each page: it opens the PDF segments, copies their artwork onto the matching layer, and places the links as real linked files clipped to their frames.
3. Temporary files are cleaned up and a summary is shown.

## Versions

| File | Change |
|---|---|
| `archived/indd_to_ai_v1.jsx` | Everything via PDF, links embedded. |
| `archived/indd_to_ai_v2.jsx` | Linked files kept as links; artboards in one row. |
| `archived/indd_to_ai_v3.jsx` | Artboards in a grid. |
| `archived/indd_to_ai_v4.jsx` | Pages of a different size/orientation than page 1 are no longer offset. |
| `archived/indd2ai_v5.jsx` | Page selection (all pages or a list/range). |
| `archived/indd2ai_v6.jsx` | Correct stacking order (items read front -> back from `allPageItems`); ASCII-safe paths to InDesign. |
| `archived/indd2ai_v7.jsx` | Page-size clipping masks that hide nothing are released; masks that crop something are kept. |
| `indd2ai_v8.jsx` | Empty layers are removed from the result. **Current.** |
