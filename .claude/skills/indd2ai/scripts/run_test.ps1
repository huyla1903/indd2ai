# @title        indd2ai test harness
# @version      0.1.0
# @author       La Gia Huy
# @since        2026-11-10
# @updated      2026-11-10
# @engine       Windows PowerShell 5.1
# @target       Windows; Illustrator + InDesign (COM)
# @about        Runs indd2ai.jsx end-to-end in Illustrator without dialogs and exports the artboards as PNG.
#
# Run the current converter end-to-end in Illustrator without dialogs.
# Builds a harness copy of the script (fixed input file, page list, output path,
# alert() -> log file), runs it via COM, then exports every artboard as PNG and
# logs the layers and remaining clip groups of the result.
#
#   .\run_test.ps1 -Indd "C:\path\file.indd" -OutDir "C:\scratch"
#   .\run_test.ps1 -Indd ... -OutDir ... -Pages "[1,3]"   # absolute 1-based pages
#   -Indd can also be a PDF. -Separate "false" skips the one-file-per-page output.
#   Works with indd2ai 0.10.0 and later (0.9 and older had a different dialog).
#
# Never writes next to the .indd, so the user's own .ai is not overwritten.
param(
    [Parameter(Mandatory = $true)][string]$Indd,
    [Parameter(Mandatory = $true)][string]$OutDir,
    [string]$Script,
    [string]$Pages = "null",
    [string]$Combined = "true",
    [string]$Separate = "true"   # also write one .ai per page into OutDir\<name>_pages
)
$ErrorActionPreference = "Stop"
$repo = Resolve-Path "$PSScriptRoot\..\..\..\.."
if (-not $Script) {
    $Script = Join-Path $repo "indd2ai.jsx"
}
New-Item -ItemType Directory -Force $OutDir | Out-Null
$od = (Resolve-Path $OutDir).Path.Replace('\', '/')
$in = (Resolve-Path $Indd).Path.Replace('\', '/')
$base = [IO.Path]::GetFileNameWithoutExtension($Indd)
$log = "$od/harness_log.txt"
Remove-Item $log -ErrorAction SilentlyContinue

$h = Get-Content -Raw -Encoding UTF8 $Script
$h = $h.Replace('File.openDialog("Select an InDesign or PDF file", "InDesign or PDF:*.indd;*.indt;*.pdf")', "new File(`"$in`")")
$h = $h.Replace('var choice = askOptions(src);', "var choice = { pages: $Pages, combined: $Combined, separate: $Separate };")
$h = $h.Replace("    try {`n        if (!pageInfo.length", "    out = new File(`"$od/${base}_test.ai`");`n    outFolder = new Folder(`"$od/${base}_pages`");`n    try {`n        if (!pageInfo.length")
$h = $h.Replace("            target.saveAs(out, saveOpts);", @"
            target.saveAs(out, saveOpts);
        var ln = [];
        for (var c = 0; c < target.layers.length; c++) ln.push(target.layers[c].name + " (" + target.layers[c].pageItems.length + " items)");
        alert("TEST layers: " + ln.join("; "));
        var gi = target.groupItems, nClip = 0, sizes = {};
        for (var c2 = 0; c2 < gi.length; c2++) if (gi[c2].clipped) {
            nClip++; var gb = gi[c2].geometricBounds;
            var sz = Math.round(gb[2] - gb[0]) + "x" + Math.round(gb[1] - gb[3]); sizes[sz] = (sizes[sz] || 0) + 1;
        }
        var sl = []; for (var z in sizes) sl.push(z + ":" + sizes[z]);
        alert("TEST clip groups left: " + nClip + "  sizes " + sl.join(", "));
        for (var e = 0; e < target.artboards.length; e++) {
            target.artboards.setActiveArtboardIndex(e);
            var po = new ExportOptionsPNG24(); po.artBoardClipping = true; po.horizontalScale = 50; po.verticalScale = 50;
            target.exportFile(new File("$od/page" + (e + 1) + ".png"), ExportType.PNG24, po);
        }
"@)
$h = "var alert = function (m) { var f = new File(`"$log`"); f.encoding = 'UTF-8'; f.open('a'); f.writeln(m); f.close(); };`n" + $h
if ($h -match 'openDialog' -or $h -match 'askOptions\(src\);' -or $h -notmatch '_pages"\);' -or $h -notmatch '_test\.ai' -or $h -notmatch 'TEST layers') {
    throw "Harness replacements failed - the script's structure changed; update run_test.ps1."
}
$harness = "$od/harness.jsx"
[IO.File]::WriteAllText($harness, $h, (New-Object Text.UTF8Encoding $true))

$ai = New-Object -ComObject Illustrator.Application
$ai.DoJavaScriptFile($harness.Replace('/', '\')) | Out-Null
"Script: $Script"
if (Test-Path $log) { Get-Content $log -Encoding UTF8 } else { "No log written - the script failed before its first alert." }
Get-ChildItem "$od/page*.png" | Select-Object -ExpandProperty FullName
