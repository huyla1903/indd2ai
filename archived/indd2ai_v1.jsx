// Convert an InDesign file to Illustrator: one artboard per page, layer stack kept.
// Run ONLY from Illustrator (File > Scripts > Other Script...). InDesign is driven
// automatically via BridgeTalk (it is launched if not already running).
#target illustrator

(function () {
    var GAP = 50;              // pt between artboards
    var TIMEOUT_SEC = 600;     // max wait for the InDesign export

    var indd = File.openDialog("Select an InDesign file", "InDesign:*.indd;*.indt");
    if (!indd) return;

    var stamp = new Date().getTime();
    var tmpBase = Folder.temp.fsName + "/indd2ai_" + stamp;
    var info = new File(tmpBase + ".layers.txt");
    var done = new File(tmpBase + ".done");
    function layerPdf(i) { return new File(tmpBase + "_L" + i + ".pdf"); }

    // ---------- Step 1: InDesign export (runs inside InDesign) ----------
    // Illustrator ignores PDF layers on open, so export one PDF per InDesign layer
    // (only that layer visible) and reassemble the stack in Illustrator.
    function inDesignPart(inddUri, pdfBaseUri, infoUri, doneUri) {
        var result = "OK";
        var doc = null;
        try {
            app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
            doc = app.open(new File(inddUri), false);

            // No "\t"/"\n" literals here: this function is sent as source text via
            // BridgeTalk and escape sequences arrive double-escaped
            var TAB = String.fromCharCode(9), LF = String.fromCharCode(10);
            var layers = doc.layers.everyItem().getElements();
            var lines = [String(doc.pages.length)];
            for (var i = 0; i < layers.length; i++) {
                var l = layers[i];
                lines.push([l.name, l.visible ? 1 : 0, l.locked ? 1 : 0].join(TAB));
                l.locked = false;
                l.printable = true;  // non-printing layers are left out of PDFs
            }
            var f = new File(infoUri);
            f.encoding = "UTF-8";
            f.lineFeed = "Unix";
            f.open("w"); f.write(lines.join(LF)); f.close();

            var p = app.pdfExportPreferences;
            p.pageRange = PageRange.ALL_PAGES;
            p.exportReaderSpreads = false;
            p.acrobatCompatibility = AcrobatCompatibility.ACROBAT_8;
            p.exportLayers = false;
            p.exportWhichLayers = ExportLayerOptions.EXPORT_VISIBLE_PRINTABLE_LAYERS;
            p.useDocumentBleedWithPDF = false;
            p.viewPDF = false;
            p.cropMarks = false;
            p.bleedMarks = false;
            p.registrationMarks = false;
            p.colorBars = false;
            p.pageInformationMarks = false;
            p.optimizePDF = false;
            p.includeSlugWithPDF = false;
            for (var n = 0; n < layers.length; n++) {
                for (var v = 0; v < layers.length; v++) layers[v].visible = (v === n);
                doc.exportFile(ExportFormat.PDF_TYPE, new File(pdfBaseUri + "_L" + n + ".pdf"), false);
            }
        } catch (e) {
            result = "ERR: " + e;
        }
        try { if (doc) doc.close(SaveOptions.NO); } catch (e2) {}
        var d = new File(doneUri);
        d.open("w"); d.write(result); d.close();
    }

    function quote(s) {
        return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
    }

    if (!BridgeTalk.isRunning("indesign")) BridgeTalk.launch("indesign");

    var bt = new BridgeTalk();
    bt.target = "indesign";
    bt.body = "(" + inDesignPart.toString() + ")(" +
        // Full paths, not "~/..." URIs: "~" may resolve differently in InDesign
        quote(indd.fsName) + "," + quote(tmpBase) + "," +
        quote(info.fsName) + "," + quote(done.fsName) + ");";
    bt.onError = function (m) { try { done.open("w"); done.write("ERR: " + m.body); done.close(); } catch (e) {} };
    bt.send();

    var waited = 0;
    while (!done.exists && waited < TIMEOUT_SEC) {
        BridgeTalk.pump();
        $.sleep(500);
        waited += 0.5;
    }
    if (!done.exists) { alert("Timed out waiting for InDesign."); return; }
    $.sleep(500);
    done.encoding = "UTF-8";
    done.open("r"); var status = done.read(); done.close();
    if (status !== "OK") { cleanup(); alert("InDesign export failed:\n" + status); return; }

    // ---------- Step 2: build the .ai ----------
    info.encoding = "UTF-8";
    info.open("r");
    var infoText = info.read();
    info.close();
    // Tolerate CR/LF/CRLF and literal "\n" / "\t" text, in case escapes got doubled
    var lines = infoText.split(/[\r\n]+|\\n/);
    var pageCount = parseInt(lines[0], 10);
    var layerInfo = [];
    for (var i = 1; i < lines.length; i++) {
        if (!lines[i]) continue;
        var parts = lines[i].split(/\t|\\t/);
        layerInfo.push({ name: parts[0], visible: parts[1] == "1", locked: parts[2] == "1" });
    }

    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var target = null;
    var xCursor = 0;
    var step = "setup";
    var out = new File(indd.fsName.replace(/\.[^.\\\/]+$/, "") + ".ai");

    try {
        // Illustrator has no PDFFileOptions constructor; options live in app.preferences
        var opts = app.preferences.PDFFileOptions;
        opts.pDFCropToBox = PDFBoxType.PDFCROPBOX;
        var dstLayers = []; // same index as layerInfo (top -> bottom)

        for (var pg = 1; pg <= pageCount; pg++) {
            var ab = null, w, h;
            for (var li = 0; li < layerInfo.length; li++) {
                opts.pageToOpen = pg;
                step = "page " + pg + ", layer \"" + layerInfo[li].name + "\"";
                // app.open() can return null for PDFs and may not activate the new
                // document, so find it by file path rather than using activeDocument
                app.open(layerPdf(li), DocumentColorSpace.RGB);
                var src = findDoc(layerPdf(li));
                if (!src) throw new Error("Could not open " + layerPdf(li).fsName);
                var r = src.artboards[0].artboardRect; // [left, top, right, bottom]

                if (target === null) {
                    w = r[2] - r[0]; h = r[1] - r[3];
                    target = app.documents.add(DocumentColorSpace.RGB, w, h, 1);
                    // Recreate InDesign layer stack (listed top -> bottom), bottom-first
                    target.layers[0].name = layerInfo[layerInfo.length - 1].name;
                    dstLayers[layerInfo.length - 1] = target.layers[0];
                    for (var k = layerInfo.length - 2; k >= 0; k--) {
                        dstLayers[k] = target.layers.add();
                        dstLayers[k].name = layerInfo[k].name;
                    }
                    ab = target.artboards[0];
                    ab.artboardRect = [xCursor, 0, xCursor + w, -h];
                    ab.name = "Page " + pg;
                } else if (ab === null) {
                    w = r[2] - r[0]; h = r[1] - r[3];
                    ab = target.artboards.add([xCursor, 0, xCursor + w, -h]);
                    ab.name = "Page " + pg;
                }

                copyAll(src, dstLayers[li], xCursor - r[0], 0 - r[1]);
                src.close(SaveOptions.DONOTSAVECHANGES);
                target.activate();
            }
            xCursor += w + GAP;
        }

        for (var m = 0; m < layerInfo.length; m++) {
            dstLayers[m].visible = layerInfo[m].visible;
            dstLayers[m].locked = layerInfo[m].locked;
        }

        if (!target) throw new Error("No pages were converted (pages: " + pageCount + ", layers: " + layerInfo.length +
            ")\nLayer info from InDesign: " + infoText.replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t"));
        step = "saving " + out.fsName;
        var saveOpts = new IllustratorSaveOptions();
        saveOpts.pdfCompatible = true;
        // Make sure the document mode is RGB; artwork copied in from a CMYK PDF is
        // converted when it lands in an RGB document, this is a safety net
        target.activate();
        if (target.documentColorSpace !== DocumentColorSpace.RGB) app.executeMenuCommand("doc-color-rgb");
        target.saveAs(out, saveOpts);
        alert("Saved " + pageCount + " artboard(s) to:\n" + out.fsName);
    } catch (err) {
        alert("Failed at " + step + ":\n" + err + (err.line ? "\nLine: " + err.line : ""));
    } finally {
        app.userInteractionLevel = oldUI;
        cleanup();
    }

    function cleanup() {
        var tmp = Folder.temp.getFiles("indd2ai_" + stamp + "*");
        for (var i = 0; i < tmp.length; i++) try { tmp[i].remove(); } catch (e) {}
    }

    function findDoc(file) {
        var want = file.fsName.toLowerCase();
        for (var i = 0; i < app.documents.length; i++) {
            var d = app.documents[i];
            if (d === target) continue;
            try { if (d.fullName.fsName.toLowerCase() === want) return d; } catch (e) {}
        }
        return null;
    }

    // Copy everything on the opened PDF page into dstLayer, keeping stacking order.
    function copyAll(srcDoc, dstLayer, dx, dy) {
        for (var i = srcDoc.layers.length - 1; i >= 0; i--) copyLayer(srcDoc.layers[i], dstLayer, dx, dy);
    }

    function copyLayer(srcLayer, dstLayer, dx, dy) {
        srcLayer.locked = false;
        srcLayer.visible = true;
        for (var s = srcLayer.layers.length - 1; s >= 0; s--) copyLayer(srcLayer.layers[s], dstLayer, dx, dy);
        for (var j = srcLayer.pageItems.length - 1; j >= 0; j--) {
            var it = srcLayer.pageItems[j];
            try { it.locked = false; it.hidden = false; } catch (e) {}
            it.duplicate(dstLayer, ElementPlacement.PLACEATBEGINNING).translate(dx, dy);
        }
    }
})();
