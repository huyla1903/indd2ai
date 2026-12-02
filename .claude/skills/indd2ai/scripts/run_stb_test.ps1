# @title        stb2ai test harness
# @version      0.1.0
# @author       La Gia Huy
# @since        2026-11-10
# @updated      2026-11-10
# @engine       Windows PowerShell 5.1
# @target       Windows; Illustrator + InDesign (COM)
# @about        Runs stb2ai.jsx end-to-end in Illustrator without dialogs and exports the frames as PNG.
#
# Run the current stb2ai script end-to-end in Illustrator without dialogs.
# Builds a harness copy (fixed input file and pages, output into OutDir, alert()
# -> log file), runs it via COM, then exports every artboard of the combined
# file as frame<N>.png.
#
#   & .\run_stb_test.ps1 -Source "C:\path\board.pdf" -OutDir "C:\scratch" -Pages "[3,4]"
#   (-Source can also be an .indd; -Pages "null" = all pages; -Separate "false" skips the per-frame files)
#   Works with stb2ai 0.4.0 and later.
#
# Never writes next to the source, so the user's own output is not overwritten.
param(
    [Parameter(Mandatory = $true)][string]$Source,
    [Parameter(Mandatory = $true)][string]$OutDir,
    [string]$Script,
    [string]$Pages = "null",
    [string]$Combined = "true",
    [string]$Separate = "true"
)
$ErrorActionPreference = "Stop"
$repo = Resolve-Path "$PSScriptRoot\..\..\..\.."
if (-not $Script) {
    $Script = Join-Path $repo "stb2ai.jsx"
}
New-Item -ItemType Directory -Force $OutDir | Out-Null
$od = (Resolve-Path $OutDir).Path.Replace('\', '/')
$in = (Resolve-Path $Source).Path.Replace('\', '/')
$base = [IO.Path]::GetFileNameWithoutExtension($Source)
$log = "$od/harness_log.txt"
Remove-Item $log -ErrorAction SilentlyContinue
Get-ChildItem "$od/frame*.png" -ErrorAction SilentlyContinue | Remove-Item

$h = (Get-Content -Raw -Encoding UTF8 $Script).Replace("`r`n", "`n")   # git checks out CRLF
$h = $h.Replace('File.openDialog("Select a storyboard (PDF or InDesign file)", "Storyboard:*.pdf;*.indd;*.indt")', "new File(`"$in`")")
$h = $h.Replace('var choice = askOptions(src);', "var choice = { pages: $Pages, combined: $Combined, separate: $Separate };")
$h = $h.Replace('var baseName = src.fsName.replace(/\.[^.\\\/]+$/, "");', "var baseName = `"$od/$base`";")
$h = $h.Replace("            combined.activate();`n", @"
            combined.activate();
        for (var e = 0; e < combined.artboards.length; e++) {
            combined.artboards.setActiveArtboardIndex(e);
            var po = new ExportOptionsPNG24(); po.artBoardClipping = true; po.horizontalScale = 50; po.verticalScale = 50;
            combined.exportFile(new File("$od/frame" + (e + 1) + ".png"), ExportType.PNG24, po);
        }

"@)
$h = "var alert = function (m) { var f = new File(`"$log`"); f.encoding = 'UTF-8'; f.open('a'); f.writeln(m); f.close(); };`n" + $h
if ($h -match 'openDialog' -or $h -match 'askOptions\(src\);' -or $h -notmatch [regex]::Escape("`"$od/$base`"") -or $h -notmatch 'frame" \+ \(e \+ 1\)') {
    throw "Harness replacements failed - the script's structure changed; update run_stb_test.ps1."
}
$harness = "$od/harness.jsx"
[IO.File]::WriteAllText($harness, $h, (New-Object Text.UTF8Encoding $true))

$ai = New-Object -ComObject Illustrator.Application
$ai.DoJavaScriptFile($harness.Replace('/', '\')) | Out-Null
"Script: $Script"
if (Test-Path $log) { Get-Content $log -Encoding UTF8 } else { "No log written - the script failed before its first alert." }
Get-ChildItem "$od" -Recurse -Include *.ai, frame*.png | Select-Object -ExpandProperty FullName
