# id2ai

InDesign → Illustrator converter, run from Illustrator. `indd2ai_v8.jsx` is current; `archived/` holds earlier versions for reference only (don't edit them).

## Rules

- **ES3 ExtendScript.** No `let`/`const`, arrow functions, template literals, or ES5 array methods. Declare `var`s at the top.
- `inDesignPart()` is serialized with `.toString()` and sent to InDesign via BridgeTalk. It must be self-contained (no closures over outer variables, all inputs passed as arguments) and must **not contain backslashes** in string literals, because escapes arrive double-escaped.
- Communication with InDesign goes through files in `Folder.temp` (`indd2ai_<stamp>.manifest.txt`, `.done`, PDF segments). Always clean them up, including on failure paths.
- Units are points; InDesign's ruler origin is set to the spread origin and bounds are `[top, left, bottom, right]`, while Illustrator uses `[left, top, right, bottom]` with Y up. Watch the conversion.
- InDesign's `pageItems` (spread, group, `[i]` or `everyItem()`) is **not** in stacking order — it lists items grouped by type. Use `allPageItems` (front → back) filtered to direct children (`kids()` in the script).
- Page numbers from the user are absolute 1-based page positions.
- When behavior changes, bump `@version`, `@updated`, add a `@changelog` line, and save as a new `indd2ai_vN.jsx`, moving the previous file to `archived/`.

## Testing

No automated tests. Run it in Illustrator with InDesign installed, against a multi-page file with mixed page sizes, several layers, and linked `.psd`/`.ai` images. Say so when a change has not been run.
