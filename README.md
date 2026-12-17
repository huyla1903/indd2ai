# indd2ai

Two Illustrator ExtendScripts that turn InDesign files (or PDFs) into Illustrator files: `indd2ai` makes one artboard per page, `stb2ai` makes one full-size canvas per storyboard frame.

## 💡 Motivation

Illustrator can't open an `.indd`, and opening a PDF export instead flattens everything onto one layer and embeds the images. For motion work you usually want the InDesign layers and the linked `.psd`/`.ai` files to survive, so you can keep editing them.

`indd2ai` does the round trip through InDesign for you: it keeps the layer stack and the linked files, and puts every page on its own artboard. `stb2ai` handles the storyboard case, where a single page holds 10-12 small frames: it cuts each frame out onto its own full-size canvas (scaled up to a 1080 short edge when needed) and drops the timings, captions and page furniture around it.

## 🚀 Quick Start

1. Install Adobe Illustrator. For `.indd` input, Adobe InDesign must be installed too (the script launches it if needed). PDF input works without InDesign.
2. Download `indd2ai.jsx` (or `stb2ai.jsx`) from this repo.
3. In Illustrator, choose **File > Scripts > Other Script...** and pick the script.
4. Choose the InDesign file or PDF, the pages, and how to save.

The result is saved next to the source file.

## 📖 Usage

| Script | What it does |
|---|---|
| `indd2ai.jsx` | Converts an InDesign file (or a PDF) to Illustrator: one artboard per page. |
| `stb2ai.jsx` | Splits storyboard pages (many small frames per page) into one full-size canvas per frame for motion work. |

Both are run from **File > Scripts > Other Script...** and ask for the file, the pages, and how to save:

- **One .ai with all artboards**, and/or
- **One .ai per page** (indd2ai, in a `<name>_pages` folder) or **per frame** (stb2ai, in a `<name>_frames` folder).

Output goes next to the source file. A partial run gets the page range in its name (`_p3-4`), so it never overwrites a full one.

### indd2ai: InDesign to Illustrator

- one artboard per page, laid out in a grid so multi-page files fit on the canvas
- the InDesign layer stack is kept
- linked files (`.psd`, `.ai`, `.tif`, ...) stay as linked `PlacedItem`s inside a clip group, not embedded
- convert all pages, or a list/range such as `1, 2, 4, 5`, `1-5` or `1 to 5`
- a **PDF** works too, without InDesign: one artboard per page, but one layer (Illustrator ignores PDF layers) and images embedded. Use the `.indd` to keep layers and links.

Steps:

1. Open Illustrator. For an `.indd`, InDesign must be installed; the script launches it if needed.
2. **File > Scripts > Other Script...** and choose `indd2ai.jsx`.
3. Pick the InDesign file or PDF, the pages, and how to save.

#### How it works

1. For an `.indd`, Illustrator sends a function to InDesign through **BridgeTalk**. InDesign exports each page/layer separately: runs of ordinary items become one-page PDFs, and each linked graphic frame is recorded as a link entry (file + frame/image bounds) in a manifest in the temp folder.
2. Illustrator waits for a `.done` file (up to 30 minutes), then rebuilds each page: it opens the PDF segments, copies their artwork onto the matching layer, and places the links as real linked files clipped to their frames. A PDF source is placed on its artboards and embedded instead.
3. Per-page files are copies of each artboard's artwork. Temporary files are cleaned up and a summary is shown.

#### Known issue

With `.indd` input, some InDesign fades (gradient feathers) can come out solid, because their opacity masks are left behind when the copied art is moved into place (e.g. the 14-15 sec bubble on the test sample). PDF input and stb2ai are not affected.

### stb2ai: storyboard frames

Turns a storyboard page made of many small frames (e.g. 10-12 frames on one 1920×1080 page) into one full-size canvas per frame for motion work.

- Input: a **PDF** or an **InDesign file** (`.indd` input keeps the InDesign layers and linked files, using the same export as indd2ai).
- Frames are found automatically: the largest rectangles of one repeated size on the chosen pages.
- Frames smaller than 1080 on the short edge are scaled up to **1080** (the long edge follows the frame ratio, max 1920, the same for every frame): 4:5 frames → 1080 × 1350. Frames that are already 1080 or larger keep their size.
- Everything outside the frames is left out (timings above, captions below, page header and logo). Objects that stick out of a frame are kept whole, as in indd2ai.
- Output, next to the source file (either or both):
  - `<name>_frames_p3-4.ai`: all frames, laid out like the storyboard, one artboard per frame named after its timing label (`01 0-3 sec`, ...)
  - `<name>_frames_p3-4/`: one `.ai` per frame (`01_0-3 sec.ai`, ...)

Steps: **File > Scripts > Other Script...**, choose `stb2ai.jsx`, pick the PDF or `.indd`, enter the storyboard pages (e.g. `3-4`) and how to save.

Raster images keep the resolution they have in the source. A PDF export often has low-resolution photos, and these get soft when they are scaled up about 4×. Use the `.indd` for sharp linked images.

### Linked files (both scripts, `.indd` input)

The linked files must be reachable: at their original path, next to the `.indd`, or in a `Links` folder next to it (as in an InDesign package). InDesign exports a missing link as its low-res preview, so a logo can come out as a white box. Both scripts list any missing links at the end. stb2ai (0.8+) also looks in any folder under the `.indd` (up to 3 levels, e.g. `link/`), by file name or by the same name with another extension (a logo linked as `.svg` but delivered as `.ai`), relinks what it finds and lists those files at the end so you can check them.

### Versions

Both scripts are pre-release, so versions are 0.x.y. The current version is in the script header (`@version`), not the filename. Older versions exist only in git history (the `archived/` folder was removed on 2026-12-02); they were first numbered N.0.0 (`_vN.jsx`), so older file names differ.

#### indd2ai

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
| 0.9 | *(git history: `archived/indd2ai_v0.9.0.jsx`)* | Linked .ai/.pdf cropped like in InDesign (logo size); images with hidden PSD layers or a clipping path rendered by InDesign; missing links listed. |
| 0.10 | `indd2ai.jsx` | PDF input; save one .ai with all artboards and/or one .ai per page. **Current.** |

#### stb2ai

| Version | File | Change |
|---|---|---|
| 0.1 | *(git history: `archived/stb2ai_v0.1.0.jsx`)* | First version (named storyboard2ai until 0.3). |
| 0.2 | *(git history: `archived/stb2ai_v0.2.0.jsx`)* | Missing InDesign links are reported; frames are only scaled up, never down. |
| 0.3 | *(git history: `archived/stb2ai_v0.3.0.jsx`)* | Linked .ai/.pdf cropped like in InDesign (logo size); images with hidden PSD layers or a clipping path rendered by InDesign; no image downsampling. |
| 0.4 | *(git history: `archived/stb2ai_v0.4.0.jsx`)* | Renamed to stb2ai; save one .ai with all frames and/or one .ai per frame. |
| 0.5 | *(git history: `stb2ai.jsx` before 0.6)* | Frames found per page (pages with a different frame size are no longer dropped); short edge always exactly 1080, long edge may pass 1920. |
| 0.6 | *(git history: `stb2ai.jsx` before 0.7)* | Every repeated frame size on a page is kept, each at its own scale (e.g. banners and squares); overlapping photo masks are no longer taken for frames; very flat frames (web banners) no longer fail with "do not fit on Illustrator's canvas" (scale capped, short edge below 1080). |
| 0.7 | *(git history: `stb2ai.jsx` before 0.8)* | A linked file Illustrator cannot place (e.g. a OneDrive online-only file still syncing) no longer stops the script: it is downloaded and placed again, or left out and listed at the end. |
| 0.8 | *(git history: `stb2ai.jsx` before 0.9)* | Missing InDesign links are looked up in the `.indd`'s folder and its subfolders (any folder name, by file name or the same name with another extension, e.g. `.svg` -> `.ai`) and relinked, so logos are kept as links instead of loose clip groups. |
| 0.9 | `stb2ai.jsx` | Clip groups are measured by their mask, not by the hidden art: photos masked into a frame (e.g. logo-shaped masks) were unclipped and shown whole. A compound-path mask no longer stops the script ("The top item in the group must be a path item to create a mask"). A caption under a frame is no longer used as the name of the frame below it. **Current.** |

See [CLAUDE.md](CLAUDE.md) for implementation notes and coding rules.

## 🤝 Contributing

### Clone the repo

```bash
git clone https://github.com/huyla1903/indd2ai.git
cd indd2ai
```

### Run it locally

There is no build step. Edit the `.jsx` file and run it in Illustrator with **File > Scripts > Other Script...**. Keep to ES3 ExtendScript (no `let`/`const`, arrow functions, template literals or ES5 array methods), and keep `inDesignPart()` self-contained with no backslashes in string literals, because it is sent to InDesign through BridgeTalk. `stb2ai` has a copy of indd2ai's `inDesignPart()`, so a fix in one may be needed in the other.

When behavior changes, edit `indd2ai.jsx` / `stb2ai.jsx` in place (no archive copy; git history keeps old versions), update the header (`@version`, `@updated`, `@changelog`) and the version tables above.

### Test your changes

There is no automated test suite. Test by hand in Illustrator with InDesign installed:

1. Use a multi-page `.indd` with mixed page sizes/orientations, several layers, and linked `.psd`/`.ai` images.
2. Run the script on all pages, then again on a page range (e.g. `2-3`), with both save options on.
3. In the result, check that:
   - there is one artboard per page in a grid, with no offset on pages of a different size,
   - the **Layers** panel matches the InDesign layer stack and stacking order, with no empty layers,
   - the **Links** panel shows the images as linked (not embedded) and cropped like in InDesign,
   - the partial run is named `_p2-3` and did not overwrite the full run, and the `<name>_pages` folder has one `.ai` per page,
   - the summary lists any missing links.
4. Run the same file as a PDF to check PDF input.
5. For stb2ai, run a storyboard page and check that each frame is its own artboard, scaled to a 1080 short edge, named after its timing label, with nothing from outside the frame.

### Submit a pull request

If you'd like to contribute, please fork the repository and open a pull request to the `main` branch.
