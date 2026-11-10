# @title        Dump InDesign structure
# @version      0.1.0
# @author       La Gia Huy
# @since        2026-10-27
# @updated      2026-10-27
# @engine       Windows PowerShell 5.1
# @target       Windows; InDesign (COM)
# @about        Lists an .indd's layers and items in stacking order via InDesign COM (read-only).
#
# Dump an .indd's structure via InDesign COM (read-only: opened without a
# window, closed without saving). Lists layers, then every spread's items in
# true stacking order (front -> back, from allPageItems) with type, id, layer,
# bounds [top, left, bottom, right], link name/status, text, opacity, gradient
# feather, and nested children indented. Master spreads follow.
#
#   .\dump_indd.ps1 -Indd "C:\path\file.indd" -Out "C:\scratch\dump.txt"
param(
    [Parameter(Mandatory = $true)][string]$Indd,
    [Parameter(Mandatory = $true)][string]$Out
)
$ErrorActionPreference = "Stop"
$in = (Resolve-Path $Indd).Path.Replace('\', '/')
$Out = [IO.Path]::GetFullPath($Out)
New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null   # InDesign won't create folders
$o = $Out.Replace('\', '/')
$jsx = @"
var out = [];
app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
var doc = app.open(new File("$in"), false);
function kids(c) {
    var all = c.allPageItems, r = [];
    for (var a = 0; a < all.length; a++) { try { var p = all[a].parent; if (p.id === c.id && p.constructor.name === c.constructor.name) r.push(all[a]); } catch (e) {} }
    return r;
}
function desc(it) {
    var s = it.constructor.name + " id=" + it.id;
    try { s += " layer=" + it.itemLayer.name; } catch (e) {}
    try { if (it.name) s += " name=" + it.name; } catch (e) {}
    try { if (!it.visible) s += " HIDDEN"; } catch (e) {}
    try { var b = it.visibleBounds; s += " b=[" + Math.round(b[0]) + "," + Math.round(b[1]) + "," + Math.round(b[2]) + "," + Math.round(b[3]) + "]"; } catch (e) {}
    try { if (it.graphics.length) { var lk = it.graphics[0].itemLink; s += " link=" + (lk ? lk.name + " status=" + lk.status : "embedded"); } } catch (e) {}
    try { if (it.constructor.name == "TextFrame") s += " text='" + it.contents.substr(0, 30).replace(/[\r\n]/g, " ") + "'"; } catch (e) {}
    try { var op = it.transparencySettings.blendingSettings.opacity; if (op < 100) s += " opacity=" + op; } catch (e) {}
    try { if (it.transparencySettings.gradientFeatherSettings.applied) s += " GRADIENT-FEATHER"; } catch (e) {}
    return s;
}
function walk(items, ind) {
    for (var a = 0; a < items.length; a++) {
        out.push(ind + desc(items[a]));
        try { var k = kids(items[a]); if (k.length) walk(k, ind + "    "); } catch (e) {}
    }
}
try {
    var L = doc.layers.everyItem().getElements();
    out.push("LAYERS (top -> bottom):");
    for (var i = 0; i < L.length; i++) out.push("  " + L[i].name + " visible=" + L[i].visible + " printable=" + L[i].printable + " locked=" + L[i].locked);
    var S = doc.spreads.everyItem().getElements();
    for (var s = 0; s < S.length; s++) {
        var pg = S[s].pages.everyItem().getElements();
        for (var p = 0; p < pg.length; p++) out.push("SPREAD " + s + " page " + pg[p].name + " (position " + (pg[p].documentOffset + 1) + ") bounds=" + pg[p].bounds + " master=" + (pg[p].appliedMaster ? pg[p].appliedMaster.name : "none"));
        walk(kids(S[s]), "  ");
    }
    var M = doc.masterSpreads.everyItem().getElements();
    for (var m = 0; m < M.length; m++) { out.push("MASTER " + M[m].name); walk(kids(M[m]), "  "); }
} catch (e) { out.push("ERR " + e + " line " + e.line); }
doc.close(SaveOptions.NO);
var f = new File("$o"); f.encoding = "UTF-8"; f.open("w"); f.write(out.join("\n")); f.close();
"@
$tmp = Join-Path $env:TEMP "indd2ai_dump_$PID.jsx"
[IO.File]::WriteAllText($tmp, $jsx, (New-Object Text.UTF8Encoding $true))
try {
    $id = New-Object -ComObject InDesign.Application
    $id.DoScript($tmp, 1246973031) | Out-Null   # 1246973031 = ScriptLanguage.JAVASCRIPT
} finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
"Written: $Out ($((Get-Content $Out | Measure-Object -Line).Lines) lines)"
