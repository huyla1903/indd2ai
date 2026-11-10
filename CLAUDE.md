# indd2ai

InDesign (or PDF) → Illustrator converter, run from Illustrator. `indd2ai.jsx` is current; `archived/` holds earlier versions for reference only (don't edit them). Both scripts are pre-release, so versions are 0.x.y. The current files have no version in their name (`@version` in the header only); archived copies are named `_v0.x.y.jsx`. (Renumbered from N.0.0 on 2026-11-06, and the version suffix was dropped from the current filenames on 2026-11-10. Git history before that uses `_vN.jsx` and `_v0.N.jsx` names.)

`stb2ai.jsx` is current for the sibling tool (named storyboard2ai before 0.4; all versions were renamed): it splits storyboard pages (PDF or `.indd`) into one artboard per frame, scaled up to a 1080 short edge when smaller. Its `inDesignPart()` is a copy of indd2ai's, so the same rules apply, and a fix to one may be needed in the other. The two scripts are kept separate (different jobs; each stays a single drop-in file), so shared code is kept in sync by hand. It follows the same versioning rule (`stb2ai.jsx`, archived as `stb2ai_v0.x.y.jsx`).

Both scripts ask for pages and output in one dialog (`askOptions()`): one .ai with all artboards and/or one .ai per page/frame. Per-page/frame files are made by `duplicate()` without moving, with the artboard moved to where the art lands.

- **Never move or scale art imported from a PDF.** InDesign transparency (gradient feathers, fades) arrives as opacity masks that are not linked to their art, so `translate()`/`resize()` leave the mask behind. `duplicate()` into another document without moving is safe. stb2ai and indd2ai's PDF input place the PDF page already scaled and positioned, `embed()` it, and then only delete items or release clips in place. indd2ai's `.indd` path still copies and moves (known fade issue).

## Rules

- **ES3 ExtendScript.** No `let`/`const`, arrow functions, template literals, or ES5 array methods. Declare `var`s at the top.
- `inDesignPart()` is serialized with `.toString()` and sent to InDesign via BridgeTalk. It must be self-contained (no closures over outer variables, all inputs passed as arguments) and must **not contain backslashes** in string literals, because escapes arrive double-escaped.
- Communication with InDesign goes through files in `Folder.temp` (`indd2ai_<stamp>.manifest.txt`, `.done`, PDF segments). Always clean them up, including on failure paths.
- Units are points; InDesign's ruler origin is set to the spread origin and bounds are `[top, left, bottom, right]`, while Illustrator uses `[left, top, right, bottom]` with Y up. Watch the conversion.
- InDesign's `pageItems` (spread, group, `[i]` or `everyItem()`) is **not** in stacking order — it lists items grouped by type. Use `allPageItems` (front → back) filtered to direct children (`kids()` in the script).
- Page numbers from the user are absolute 1-based page positions.
- When behavior changes, bump `@version` (`0.N.0`, e.g. 0.10.0 -> 0.11.0), `@updated`, add a `@changelog` line. First copy the current file to `archived/indd2ai_v0.x.y.jsx` / `archived/stb2ai_v0.x.y.jsx` (its old version), then edit `indd2ai.jsx` / `stb2ai.jsx` in place. Update the README tables and the test harnesses (`.claude/skills/indd2ai/scripts/run_test.ps1`, `run_stb_test.ps1`) if their anchor lines change.

## Testing

No automated tests. Run it in Illustrator with InDesign installed, against a multi-page file with mixed page sizes, several layers, and linked `.psd`/`.ai` images. Say so when a change has not been run.
