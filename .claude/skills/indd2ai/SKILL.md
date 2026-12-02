---
name: indd2ai
description: Work on the indd2ai InDesign/PDF -> Illustrator converter (indd2ai.jsx) and its sibling stb2ai.jsx (storyboard frames -> one 1080 canvas per frame). Use when converting an .indd or PDF to .ai, when splitting a storyboard into frames, when a converted .ai looks wrong (stacking order, missing/hidden items, offsets, clipping masks, layers, links), when adding a feature to the script, or when the script fails on someone's machine. Covers how the pipeline works, how to inspect an .indd and test the script end-to-end without dialogs via COM, and the known pitfalls.
---

# indd2ai: InDesign -> Illustrator converter

The current script is `indd2ai.jsx` in the repo root (version in its `@version` header). Read
`CLAUDE.md` first: it has the coding rules (ES3, a self-contained `inDesignPart()`
with no backslashes, coordinate conventions, temp-file cleanup, how to version).
This skill covers how the script works, how to test it, and what has gone wrong
before.

## How the pipeline works

1. **Illustrator** asks for the file, the pages and the output (`askOptions()`: one .ai with all
   artboards and/or one .ai per page). A PDF skips InDesign: each page is placed on
   its artboard and embedded. For an .indd it sends `inDesignPart()` as
   source text to InDesign over BridgeTalk. Paths go URI-encoded, so the message
   is plain ASCII.
2. **InDesign** loops over each page and layer. It splits the items into z-order
   segments: a run of ordinary items becomes a one-page PDF (everything else
   hidden), and each plain rectangular linked frame becomes a `link` entry (file +
   frame/image bounds). It writes `indd2ai_<stamp>.manifest.txt` and then `.done`
   to `Folder.temp`.
3. **Illustrator** waits for `.done`, creates one artboard per page in a grid, and
   recreates the layers. For each segment, bottom to top, it either opens the PDF
   and duplicates its items, or places the link in a clip group. While copying
   PDFs it releases page-size clip groups that hide nothing. Afterwards it removes
   empty layers, saves the `.ai` next to the `.indd` (`_p1-3` suffix for a partial
   run) and/or one `.ai` per page in `<name>_pages/` (duplicates without moving, artboard
   moved to the art), and cleans up the temp files.

## Testing (do this for every behaviour change)

InDesign 2026 and Illustrator 2026 are installed on the user's machine, and both
can be driven over COM from PowerShell. Put output in the scratchpad, never next
to the user's files.

```powershell
# Structure of an .indd: layers, items front -> back, links, text, opacity
& .\.claude\skills\indd2ai\scripts\dump_indd.ps1 -Indd .\file.indd -Out <scratch>\dump.txt

# Full conversion with no dialogs: indd2ai.jsx, all pages (or -Pages "[2]"),
# logs layers and remaining clip-group sizes, exports page<N>.png per artboard.
# -Indd can be a PDF; -Combined/-Separate "false" switch the outputs off
& .\.claude\skills\indd2ai\scripts\run_test.ps1 -Indd .\file.indd -OutDir <scratch>\test
```

- stb2ai: `& .\.claude\skills\indd2ai\scripts\run_stb_test.ps1 -Source <pdf or indd> -OutDir <scratch>\sb -Pages "[3,4]"`
  writes the combined `.ai`, the per-frame folder and `frame<N>.png` per artboard into OutDir. Use a new
  OutDir per run. The PDF sample in `sample/` (pages 3-4, 21 frames) runs in 20-90 s. The harnesses leave the`n  combined document open: close the scratchpad ones afterwards (not the user's).
- Call the scripts with `&`. `powershell -ExecutionPolicy Bypass` is blocked here.
- `run_test.ps1` builds a harness by string-replacing exact lines in the script:
  the `openDialog` call, `askOptions(src)`, the start of the main `try`, and
  `target.saveAs(out, saveOpts)`. It throws if a replacement misses. If you
  reword those lines, update the harness too.
- To check the result, Read the exported `page<N>.png` files and compare them
  with a PDF the user exported from InDesign (or ask for one). Check the stacking
  order, the text inside shapes, linked logos and images, gradient feathers, and
  anything that crosses a page edge.
- Ad-hoc InDesign scripts: write a `.jsx` and run it with
  `(New-Object -ComObject InDesign.Application).DoScript(path, 1246973031)`.
  For Illustrator, use `(New-Object -ComObject Illustrator.Application).DoJavaScriptFile(path)`.
  Always open documents without a window and close them with `SaveOptions.NO`.
- Remember the CLAUDE.md test file profile (mixed page sizes, several layers,
  linked `.psd`/`.ai`). Tell the user which parts you could not test.

## Known pitfalls (learned the hard way)

- **InDesign `pageItems` is not in stacking order.** For a spread or a group,
  `everyItem().getElements()` and `pageItems[i]` both list items grouped by type
  (ovals, rectangles, polygons, text frames, groups), and `item.index` is the
  index within its type. `allPageItems` is in true front -> back order but also
  includes nested items, so use `kids(container)` (direct children filtered by
  `parent`) and `zSort()` for master items. This bug put dark backgrounds over
  speech bubbles, and bubble rectangles over their own text (0.6).
- **Illustrator wraps every opened PDF page in an artboard-size clip group.**
  `pageClipIndex()` unwraps a clip group only when the mask is a 4-point
  rectangle matching the page (within 1 pt, area within 1%), every other child
  lies inside it, and the group has opacity 100 and blend mode Normal. Opacity
  masks cannot be detected from script, so keep the conditions this strict.
  Masks that crop something (avatars, link frames, overhanging art) must stay
  (0.7).
- **`duplicate()` keeps the absolute canvas position**, and each document's
  canvas is centred on its own first artboard. Measure where the copy landed and
  translate it, and work in `DOCUMENTCOORDINATESYSTEM` (0.4).
- **Illustrator ignores PDF layers**, which is why each page and layer is
  exported separately and links are placed by script.
- **BridgeTalk double-escapes string escapes** in the sent source. Keep
  `inDesignPart()` free of backslashes and pass the arguments URI-encoded.
- **Opacity masks from PDFs are unlinked.** InDesign transparency (gradient feathers, fades)
  arrives as an opacity mask that does not follow its art: after `translate()` or `resize()`
  the fade disappears or turns into a solid block. This happens both with `app.open()` and with
  `placedItems.add()` + `embed()`. `duplicate()` into another document without moving keeps it intact.
  stb2ai (and indd2ai's PDF input) therefore place each page pre-scaled at its final position, embeds it and only deletes
  items. Per-frame files are duplicates with the artboard moved to the art (found 2026-11-05).
  indd2ai's `.indd` path (0.8 and later) translates its copies and loses some fades: on the test sample, the 14-15 sec bubble fade is missing (open issue).
- **Missing InDesign links export as low-res previews.** A link status of `1819109747` (`'lmis'`)
  means missing. The previews have no transparency, so a negative logo comes out as a white box
  (2026-11-05, the sample `.indd` links to `/Volumes/<share>/...` on a Mac server). InDesign
  itself finds links placed next to the `.indd` or in its `Links` folder when it opens the file
  (they become `LINK_OUT_OF_DATE`, which the scripts accept), but nothing else: not a folder named
  `link`, not the same logo delivered with another extension. Missing links never reach the
  link path, and a missing placed .ai comes out as loose clip groups (2026-12-02, case-film
  storyboard: `temp/link/`, and a logo `.svg` delivered as `.ai`). stb2ai 0.8+
  indexes the `.indd`'s folder (3 levels deep) and `link.relink()`s by name, then by base name
  with a preferred extension; relinking keeps the frame and image bounds. indd2ai does not do
  this yet. Both scripts list links that are still missing in their summary.
- **A link frame can need InDesign-only settings** (found 2026-11-05, test sample):
  - Placed .ai/.pdf files have a crop (`graphic.pdfAttributes.pdfCrop`, usually
    `CROP_CONTENT_VISIBLE_LAYERS`). Illustrator places them by its own `pDFCropToBox`
    (artboard), and forcing InDesign's size onto that shrinks or squashes the logo. Set the
    matching `PDFBoxType` (content -> `PDFBOUNDINGBOX`) before `placedItem.file = ...`.
  - A PSD with layers hidden in Object Layer Options (`graphicLayerOptions.graphicLayers[i].currentVisibility`)
    or with a clipping path cannot be reproduced on an Illustrator link (a cut-out photo showed
    its background). stb2ai and indd2ai send such frames through the PDF.
  - Both fixes are in indd2ai 0.9+ and stb2ai 0.3+.
- Illustrator opens **a different page without an error** when `pageToOpen` is past the end of a
  PDF. Count the pages yourself (both scripts read `/Type/Pages ... /Count`).
- Embedded PDF pages at 4x are about 7700 pt wide. Lay the pages out so they stay inside the
  16383 pt canvas.
- InDesign file writes fail silently if the folder does not exist.
- Don't trust `app.documents` / `activeDocument` after `app.open()` of a PDF in
  Illustrator. Find the document by path (`findDoc`).

## Diagnosing "works on my machine, not on theirs"

Still open, and the user is investigating. Ask for the exact message: an
`InDesign export failed: ...` text, `Failed at <step>`, a timeout after 30 min,
or nothing at all. Then check these likely causes:
- the InDesign version is older than the one that saved the file (`app.open`
  fails)
- InDesign shows a startup or sign-in dialog that blocks BridgeTalk
- non-ASCII user or folder names (mitigated in 0.6 by URI-encoding)
- missing fonts or links (links fall back into the PDF)
- OneDrive files that are online-only

## Releasing a change

Follow CLAUDE.md:
- edit `indd2ai.jsx` in place (no archive copy; git history keeps old versions)
- bump `@version` and `@updated`, and add a `@changelog` line
- update the README versions table
