/*
@title        InDesign to Illustrator
@version      0.10.0
@author       La Gia Huy
@since        2026-09-29
@updated      2026-11-05
@engine       ExtendScript (ECMA-262 3rd ed)
@target       Illustrator + InDesign (via BridgeTalk)
@about        Converts an .indd (or a PDF) file to .ai: one artboard per page,
              InDesign layer stack kept, linked files (.psd, .ai, .tif, ...) kept
              as linked PlacedItems in a clip group. Saves one .ai with all
              artboards and/or one .ai per page. Run from Illustrator
              (File > Scripts > Other Script...); InDesign is launched if needed
              (not for a PDF).
@changelog    Pre-release: versions are 0.N (0.1-0.9 were numbered 1.0.0-9.0.0).
              0.1.0  Everything via PDF, links embedded.
              0.2.0  Linked files kept as links; artboards in one row.
              0.3.0  Artboards in a grid so multi-page files fit on the canvas.
              0.4.0  Copied artwork re-positioned after duplicate(), so pages of a
                     different size/orientation than page 1 are no longer offset.
              0.5.0  Page selection: convert all pages or a list/range such as
                     "1, 2, 4, 5", "1-5" or "1 to 5" (absolute page positions).
              0.6.0  Stacking order fixed: InDesign's pageItems lists items grouped
                     by type (ovals, rectangles, ..., groups), not front -> back, so
                     backgrounds could land on top of text. Items are now read in
                     z-order from allPageItems. Paths are sent to InDesign
                     URI-encoded (plain ASCII) so user names with non-ASCII
                     characters survive BridgeTalk.
              0.7.0  Page-size clipping masks released: clip groups whose mask is
                     an artboard-size rectangle that hides nothing (Illustrator wraps
                     every opened PDF page in one) are unwrapped. Masks that crop
                     something are kept.
              0.8.0  Layers left empty (no artwork on the converted pages) are
                     removed from the .ai.
              0.9.0  Linked .ai/.pdf files are cropped like in InDesign (logos
                     came out too small and squashed). Linked images with a
                     clipping path or hidden PSD layers (Object Layer Options)
                     are rendered by InDesign instead of placed as links (a
                     cut-out photo showed its background). Missing links are
                     listed: InDesign exports their low-res previews.
              0.10.0 A PDF can be converted too (one artboard per page, one
                     layer: Illustrator ignores PDF layers). Its pages are
                     placed on their artboards and embedded rather than copied
                     and moved, so fades and soft-edged logos keep their masks.
                     Output choice: one .ai with all artboards and/or one .ai
                     per page (in a <name>_pages folder).
*/
#target illustrator

(function () {
    var GAP = 50;              // pt between artboards
    var TIMEOUT_SEC = 1800;    // max wait for the InDesign export

    var src = File.openDialog("Select an InDesign or PDF file", "InDesign or PDF:*.indd;*.indt;*.pdf");
    if (!src) return;
    var isPdf = /\.pdf$/i.test(src.name);
    var pdfPages = isPdf ? pdfPageCount(src) : 0;

    // { pages: null (all) or sorted 1-based page numbers, combined, separate }
    var choice = askOptions(src);
    if (!choice) return;
    var pageList = choice.pages;
    if (isPdf) {
        // Illustrator silently opens another page when the number is too high
        if (!pageList) {
            if (!pdfPages) { alert("Could not read the number of pages in this PDF.\nRun again and enter the pages, e.g. 1-5."); return; }
        } else if (pdfPages && pageList[pageList.length - 1] > pdfPages) {
            alert("Page " + pageList[pageList.length - 1] + " does not exist - the PDF has " + pdfPages + " page(s).");
            return;
        }
    }

    var stamp = new Date().getTime();
    var tmpBase = Folder.temp.fsName + "/indd2ai_" + stamp;
    var info = new File(tmpBase + ".manifest.txt");
    var done = new File(tmpBase + ".done");

    // ---------- Step 1: InDesign export (runs inside InDesign) ----------
    // Illustrator ignores PDF layers on open, so every page/layer is exported on its own.
    // Within a layer the content is split into z-order "segments": runs of ordinary
    // items become a one-page PDF, each linked graphic frame becomes a "link" entry
    // (file + frame/image bounds) that Illustrator places as a real link.
    // NOTE: this function is sent as source text via BridgeTalk, where escape
    // sequences in string literals arrive double-escaped - so no backslashes in here.
    function inDesignPart(inddUri, pdfBase, infoUri, doneUri, pageList) {
        var result = "OK";
        var doc = null;
        // Paths arrive URI-encoded so the message body stays plain ASCII
        inddUri = decodeURI(inddUri);
        pdfBase = decodeURI(pdfBase);
        infoUri = decodeURI(infoUri);
        doneUri = decodeURI(doneUri);
        try {
            app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
            doc = app.open(new File(inddUri), false);

            var vp = doc.viewPreferences;
            vp.horizontalMeasurementUnits = MeasurementUnits.POINTS;
            vp.verticalMeasurementUnits = MeasurementUnits.POINTS;
            vp.rulerOrigin = RulerOrigin.SPREAD_ORIGIN;
            doc.zeroPoint = [0, 0];

            var manifest = { layers: [], pages: [], missingLinks: [] };

            // Links InDesign cannot find (e.g. a Mac server path; InDesign itself
            // already looks next to the document and in its Links folder) are
            // exported as their low-res previews - report them.
            var lks = doc.links.length ? doc.links.everyItem().getElements() : [], seenName = {};
            for (var k = 0; k < lks.length; k++) {
                try {
                    if (lks[k].status === LinkStatus.LINK_MISSING && !seenName[lks[k].name]) {
                        seenName[lks[k].name] = true;
                        manifest.missingLinks.push(lks[k].name);
                    }
                } catch (e) {}
            }

            var layers = doc.layers.everyItem().getElements();
            for (var i = 0; i < layers.length; i++) {
                var l = layers[i];
                manifest.layers.push({ name: l.name, visible: l.visible, locked: l.locked });
                l.locked = false;
                l.printable = true;  // non-printing layers are left out of PDFs
                l.visible = false;
            }

            var p = app.pdfExportPreferences;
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

            var origVis = {};
            var fileNo = 0;

            function elements(col) { return col.length ? col.everyItem().getElements() : []; }

            // Direct children of a spread or group, front -> back. pageItems is NOT in
            // stacking order (it lists all ovals, then rectangles, ..., then groups);
            // allPageItems is, but also holds nested items, so keep the direct children.
            function kids(c) {
                var all = c.allPageItems, r = [], cName = c.constructor.name, cId = c.id;
                for (var a = 0; a < all.length; a++) {
                    try {
                        var pa = all[a].parent;
                        if (pa.id === cId && pa.constructor.name === cName) r.push(all[a]);
                    } catch (e) {}
                }
                return r;
            }

            // Sort top-level items (e.g. master items) front -> back within their spread
            function zSort(items) {
                var rank = {}, spreadNo = {}, nSpreads = 0, a, b;
                for (a = 0; a < items.length; a++) {
                    var sp = items[a].parent, key = sp.constructor.name + sp.id;
                    if (spreadNo[key] !== undefined) continue;
                    spreadNo[key] = nSpreads++;
                    var all = sp.allPageItems;
                    for (b = 0; b < all.length; b++) rank[all[b].id] = spreadNo[key] * 1000000 + b;
                }
                return items.sort(function (x, y) { return rank[x.id] - rank[y.id]; });
            }

            // Flatten groups into their leaf items, keeping z-order (index 0 = front)
            function leaves(items, out) {
                for (var a = 0; a < items.length; a++) {
                    var it = items[a];
                    if (it.constructor.name === "Group") leaves(kids(it), out);
                    else out.push(it);
                }
                return out;
            }

            function onLayer(items, layer) {
                var r = [];
                for (var a = 0; a < items.length; a++) {
                    try { if (items[a].itemLayer.id === layer.id) r.push(items[a]); } catch (e) {}
                }
                return r;
            }

            function intersects(b, pb) {
                return b[0] < pb[2] && b[2] > pb[0] && b[1] < pb[3] && b[3] > pb[1];
            }

            function wasVisible(it) {
                if (origVis[it.id] === undefined) origVis[it.id] = it.visible;
                return origVis[it.id];
            }

            function setVis(it, v) {
                try { it.locked = false; } catch (e) {}
                try { if (it.visible !== v) it.visible = v; } catch (e) {}
            }

            // Plain rectangular, unrotated frame holding a linked (not embedded) file
            function isLinkedFrame(it) {
                try {
                    if (it.constructor.name !== "Rectangle" || it.graphics.length === 0) return false;
                    var g = it.graphics[0], lk = g.itemLink;
                    if (!lk || !lk.isValid) return false;
                    if (lk.status !== LinkStatus.NORMAL && lk.status !== LinkStatus.LINK_OUT_OF_DATE) return false;
                    if (it.absoluteRotationAngle !== 0 || it.absoluteShearAngle !== 0) return false;
                    if (g.absoluteRotationAngle !== 0 || g.absoluteShearAngle !== 0) return false;
                    if (g.absoluteFlip !== Flip.NONE) return false;
                    if (it.paths.length !== 1 || it.paths[0].pathPoints.length !== 4) return false;
                    // InDesign-only image settings Illustrator cannot reproduce on a
                    // link: a clipping path, or layers of the PSD/AI switched off in
                    // Object Layer Options. Such frames go through the PDF instead.
                    try { if (g.clippingPath.clippingType !== ClippingPathType.NONE) return false; } catch (e) {}
                    try { if (hasHiddenLayer(g.graphicLayerOptions.graphicLayers)) return false; } catch (e) {}
                    return true;
                } catch (e) { return false; }
            }

            function hasHiddenLayer(gl) {
                for (var a = 0; a < gl.length; a++) {
                    if (!gl[a].currentVisibility) return true;
                    try { if (hasHiddenLayer(gl[a].graphicLayers)) return true; } catch (e) {}
                }
                return false;
            }

            // How InDesign crops a placed PDF/AI, so Illustrator can place it the same way
            function cropOf(g) {
                try {
                    var c = g.pdfAttributes.pdfCrop;
                    if (c === PDFCrop.CROP_ART) return "art";
                    if (c === PDFCrop.CROP_PDF) return "crop";
                    if (c === PDFCrop.CROP_TRIM) return "trim";
                    if (c === PDFCrop.CROP_BLEED) return "bleed";
                    if (c === PDFCrop.CROP_MEDIA) return "media";
                    return "content";
                } catch (e) { return ""; }
            }

            function rel(b, pb) { return [b[0] - pb[0], b[1] - pb[1], b[2] - pb[0], b[3] - pb[1]]; }

            var pages = elements(doc.pages);
            if (pageList) {
                var picked = [];
                for (var n = 0; n < pageList.length; n++) {
                    if (pageList[n] > pages.length) {
                        throw new Error("Page " + pageList[n] + " does not exist - the document has " +
                            pages.length + " page(s).");
                    }
                    picked.push(pages[pageList[n] - 1]);
                }
                pages = picked;
            }
            for (var pi = 0; pi < pages.length; pi++) {
                var page = pages[pi];
                var pb = page.bounds; // [top, left, bottom, right] in spread coordinates
                var pInfo = { number: page.documentOffset + 1, width: pb[3] - pb[1], height: pb[2] - pb[0], layers: [] };
                var spreadItems = kids(page.parent);
                var masterItems = [];
                try { masterItems = zSort(page.masterPageItems); } catch (e) {}
                p.pageRange = "+" + (page.documentOffset + 1);

                for (var li = 0; li < layers.length; li++) {
                    var layer = layers[li];
                    var all = leaves(onLayer(spreadItems, layer), []);
                    var masters = [], mine = [], a;
                    var m0 = leaves(onLayer(masterItems, layer), []);
                    for (a = 0; a < m0.length; a++) if (wasVisible(m0[a])) masters.push(m0[a]);
                    for (a = 0; a < all.length; a++) {
                        if (wasVisible(all[a]) && intersects(all[a].visibleBounds, pb)) mine.push(all[a]);
                    }

                    // Segments, bottom -> top. Master items render below page items.
                    var segs = [], cur = null;
                    if (masters.length) { cur = { type: "pdf", masters: true, ids: {} }; segs.push(cur); }
                    for (a = mine.length - 1; a >= 0; a--) {
                        var it = mine[a];
                        if (isLinkedFrame(it)) {
                            var g = it.graphics[0];
                            segs.push({
                                type: "link",
                                file: g.itemLink.filePath,
                                name: it.name || g.itemLink.name,
                                frame: rel(it.geometricBounds, pb),
                                image: rel(g.geometricBounds, pb),
                                opacity: it.transparencySettings.blendingSettings.opacity,
                                crop: cropOf(g)
                            });
                            cur = null;
                        } else {
                            if (!cur) { cur = { type: "pdf", masters: false, ids: {} }; segs.push(cur); }
                            cur.ids[it.id] = true;
                        }
                    }

                    if (segs.length) {
                        layer.visible = true;
                        for (var s = 0; s < segs.length; s++) {
                            var seg = segs[s];
                            if (seg.type !== "pdf") continue;
                            for (a = 0; a < all.length; a++) setVis(all[a], origVis[all[a].id] && seg.ids[all[a].id] === true);
                            for (a = 0; a < masters.length; a++) setVis(masters[a], seg.masters);
                            seg.file = pdfBase + "_" + (fileNo++) + ".pdf";
                            doc.exportFile(ExportFormat.PDF_TYPE, new File(seg.file), false);
                            delete seg.ids;
                        }
                        for (a = 0; a < all.length; a++) setVis(all[a], origVis[all[a].id]);
                        for (a = 0; a < masters.length; a++) setVis(masters[a], true);
                        layer.visible = false;
                    }
                    pInfo.layers.push(segs);
                }
                manifest.pages.push(pInfo);
            }

            var f = new File(infoUri);
            f.encoding = "UTF-8";
            f.open("w"); f.write(manifest.toSource()); f.close();
        } catch (e) {
            result = "ERR: " + e + (e.line ? " (line " + e.line + ")" : "");
        }
        try { if (doc) doc.close(SaveOptions.NO); } catch (e2) {}
        var d = new File(doneUri);
        d.open("w"); d.write(result); d.close();
    }

    // URI-encoded: no backslashes, quotes or non-ASCII characters in the message
    // body (BridgeTalk can mangle those); inDesignPart() decodes them again.
    function quote(s) {
        return '"' + encodeURI(s) + '"';
    }

    var layerInfo, pageInfo;
    var previewLinks = []; // InDesign links exported as their low-res previews

    if (isPdf) {
        // A PDF needs no InDesign: each page is one segment on one layer. Page
        // sizes are read when the pages are opened (step 2).
        layerInfo = [{ name: "Layer 1", visible: true, locked: false }];
        pageInfo = [];
        var nPages = pageList ? pageList.length : pdfPages;
        for (var q0 = 0; q0 < nPages; q0++) {
            var pn = pageList ? pageList[q0] : q0 + 1;
            pageInfo.push({ number: pn, layers: [[{ type: "pdf", file: src.fsName, page: pn }]] });
        }
    } else {
        if (!BridgeTalk.isRunning("indesign")) BridgeTalk.launch("indesign");

        var bt = new BridgeTalk();
        bt.target = "indesign";
        bt.body = "(" + inDesignPart.toString() + ")(" +
            // Full paths, not "~/..." URIs: "~" may resolve differently in InDesign
            quote(src.fsName) + "," + quote(tmpBase) + "," +
            quote(info.fsName) + "," + quote(done.fsName) + "," +
            (pageList ? "[" + pageList.join(",") + "]" : "null") + ");";
        bt.onError = function (m) { try { done.open("w"); done.write("ERR: " + m.body); done.close(); } catch (e) {} };
        bt.send();

        var waited = 0;
        while (!done.exists && waited < TIMEOUT_SEC) {
            BridgeTalk.pump();
            $.sleep(500);
            waited += 0.5;
        }
        if (!done.exists) { cleanup(); alert("Timed out waiting for InDesign."); return; }
        $.sleep(500);
        done.encoding = "UTF-8";
        done.open("r"); var status = done.read(); done.close();
        if (status !== "OK") { cleanup(); alert("InDesign export failed:\n" + status); return; }

        info.encoding = "UTF-8";
        info.open("r");
        var manifest = eval(info.read());
        info.close();
        layerInfo = manifest.layers;
        pageInfo = manifest.pages;
        previewLinks = manifest.missingLinks || [];
    }

    // ---------- Step 2: build the .ai ----------

    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    // Artwork duplicated between documents keeps its position relative to the
    // document origin, not the artboard. The default artboard coordinate system
    // made pages whose size differs from page 1 land offset, so use document
    // coordinates everywhere.
    var oldCoords = app.coordinateSystem;
    app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
    var target = null;
    var step = "setup";
    var missing = [];
    var linkCount = 0;
    var masksReleased = 0;
    var emptyLayers = [];
    var pageRecs = [];    // per page: the top-level items made for it (for one-file-per-page)
    var curRec = null;    // the list being filled, and the layer index it is for
    var curLayer = 0;
    var saved = [];       // what was written, for the summary
    // A partial conversion gets its own name so it never overwrites a full one
    var baseName = src.fsName.replace(/\.[^.\\\/]+$/, "");
    var suffix = pageList ? "_p" + rangesText(pageList, "-", "_") : "";
    var out = new File(baseName + suffix + ".ai");
    var outFolder = new Folder(baseName + suffix + "_pages");
    // Illustrator has no PDFFileOptions constructor; options live in app.preferences
    var opts = app.preferences.PDFFileOptions;
    var oldPageToOpen = opts.pageToOpen;

    try {
        if (!pageInfo.length || !layerInfo.length) throw new Error("No pages or layers to convert.");
        opts.pDFCropToBox = PDFBoxType.PDFCROPBOX;
        if (isPdf) {
            for (var q1 = 0; q1 < pageInfo.length; q1++) {
                step = "page " + pageInfo[q1].number + ", reading its size";
                pdfPageSize(pageInfo[q1]);
            }
        }

        target = app.documents.add(DocumentColorSpace.RGB, pageInfo[0].width, pageInfo[0].height, 1);
        // Recreate InDesign layer stack (listed top -> bottom), bottom-first
        var dstLayers = [];
        target.layers[0].name = layerInfo[layerInfo.length - 1].name;
        dstLayers[layerInfo.length - 1] = target.layers[0];
        for (var k = layerInfo.length - 2; k >= 0; k--) {
            dstLayers[k] = target.layers.add();
            dstLayers[k].name = layerInfo[k].name;
        }

        // Lay artboards out in a grid centred on the canvas. A single row runs off
        // Illustrator's canvas (~16383 pt wide) after a few pages ('AOoC' error).
        var CANVAS = 16383, MARGIN = 100;
        var cellW = 0, cellH = 0;
        for (var q = 0; q < pageInfo.length; q++) {
            cellW = Math.max(cellW, pageInfo[q].width);
            cellH = Math.max(cellH, pageInfo[q].height);
        }
        cellW += GAP; cellH += GAP;
        var cols = Math.ceil(Math.sqrt(pageInfo.length * cellH / cellW)); // roughly square overall
        cols = Math.max(1, Math.min(cols, pageInfo.length));
        var rows = Math.ceil(pageInfo.length / cols);
        if (cols * cellW > CANVAS - 2 * MARGIN || rows * cellH > CANVAS - 2 * MARGIN) {
            throw new Error(pageInfo.length + " pages of this size do not fit on Illustrator's canvas (" +
                Math.round(cols * cellW) + " x " + Math.round(rows * cellH) + " pt needed).");
        }
        // A new document's canvas is centred on its first artboard
        var r0 = target.artboards[0].artboardRect;
        var cx = (r0[0] + r0[2]) / 2, cy = (r0[1] + r0[3]) / 2;
        var left0 = cx - (cols * cellW - GAP) / 2;
        var top0 = cy + (rows * cellH - GAP) / 2;

        for (var pg = 0; pg < pageInfo.length; pg++) {
            var pInfo = pageInfo[pg];
            var w = pInfo.width, h = pInfo.height;
            var x = left0 + (pg % cols) * cellW;
            var y = top0 - Math.floor(pg / cols) * cellH;
            step = "page " + pInfo.number + ", artboard";
            var ab = pg === 0 ? target.artboards[0] : target.artboards.add([x, y, x + w, y - h]);
            ab.artboardRect = [x, y, x + w, y - h];
            ab.name = "Page " + pInfo.number;
            pInfo.ab = [x, y, x + w, y - h];
            curRec = pageRecs[pg] = [];

            for (var li = 0; li < layerInfo.length; li++) {
                var segs = pInfo.layers[li];
                curLayer = li;
                step = "page " + pInfo.number + ", layer \"" + layerInfo[li].name + "\"";
                for (var s = 0; s < segs.length; s++) { // bottom -> top
                    if (segs[s].type === "link") placeLink(dstLayers[li], segs[s], x, y);
                    else if (isPdf) placePdfPage(dstLayers[li], new File(segs[s].file), segs[s].page, x, y, w, h);
                    else copyPdf(dstLayers[li], new File(segs[s].file), segs[s].page || 1, x, y);
                }
            }
        }

        // One file per page, made before the layers are locked or hidden again
        if (choice.separate) {
            if (!outFolder.exists && !outFolder.create()) throw new Error("Cannot create folder " + outFolder.fsName);
            for (var sp = 0; sp < pageInfo.length; sp++) {
                step = "saving page " + pageInfo[sp].number + " as its own file";
                savePage(pageInfo[sp], pageRecs[sp]);
            }
            saved.push(outFolder.fsName + "  (" + pageInfo.length + " file(s))");
            target.activate();
        }

        for (var m = 0; m < layerInfo.length; m++) {
            // Drop layers with no artwork on the converted pages (a document
            // needs at least one layer, so the last one always stays)
            if (dstLayers[m].pageItems.length === 0 && dstLayers[m].layers.length === 0 &&
                    target.layers.length > 1) {
                emptyLayers.push(layerInfo[m].name);
                dstLayers[m].remove();
                continue;
            }
            dstLayers[m].visible = layerInfo[m].visible;
            dstLayers[m].locked = layerInfo[m].locked;
        }

        // Make sure the document mode is RGB; artwork copied in from a CMYK PDF is
        // converted when it lands in an RGB document, this is a safety net
        target.activate();
        if (target.documentColorSpace !== DocumentColorSpace.RGB) app.executeMenuCommand("doc-color-rgb");
        if (choice.combined) {
            step = "saving " + out.fsName;
            var saveOpts = new IllustratorSaveOptions();
            saveOpts.pdfCompatible = true;
            target.saveAs(out, saveOpts);
            saved.unshift(out.fsName);
        } else {
            target.close(SaveOptions.DONOTSAVECHANGES);
            target = null;
        }
        alert("Converted " + pageInfo.length + " page(s) (" +
            (pageList ? "pages " + rangesText(pageList, "-", ", ") : "all pages") + "), " +
            linkCount + " linked file(s), " + masksReleased + " page-size clipping mask(s) released.\n\nSaved:\n" +
            saved.join("\n") +
            (emptyLayers.length ? "\n\nEmpty layers removed: " + emptyLayers.join(", ") : "") +
            (previewLinks.length ? "\n\nLINKS MISSING - InDesign used its low-res previews for these, so they may " +
                "look wrong (e.g. a logo on a white box):\n" + previewLinks.join("\n") +
                "\nPut these files (or the package's Links folder) next to the .indd and run again." : "") +
            (isPdf ? "\n\nFrom a PDF: one layer, and linked images are embedded (use the .indd to keep layers and links)." : "") +
            (missing.length ? "\n\nLinked files not found (left out):\n" + missing.join("\n") : ""));
    } catch (err) {
        alert("Failed at " + step + ":\n" + err + (err.line ? "\nLine: " + err.line : ""));
    } finally {
        opts.pageToOpen = oldPageToOpen;
        app.userInteractionLevel = oldUI;
        app.coordinateSystem = oldCoords;
        cleanup();
    }

    // Ask which pages to convert and what to save. Returns { pages: null (all
    // pages) or a sorted list of 1-based page numbers, combined, separate }, or
    // false when cancelled.
    function askOptions(file) {
        var text = "", useAll = true, wantCombined = true, wantSeparate = false;
        while (true) {
            var dlg = new Window("dialog", "InDesign to Illustrator");
            dlg.alignChildren = "fill";
            dlg.add("statictext", undefined, file.displayName + (pdfPages ? "  (" + pdfPages + " pages)" : ""));
            var pnl = dlg.add("panel", undefined, "Pages");
            pnl.alignChildren = "left";
            pnl.margins = 15;
            // Radio buttons only exclude each other when they share a container,
            // and "Pages:" sits in a sub-group - so switch the other one off by hand.
            var rAll = pnl.add("radiobutton", undefined, "All pages");
            var grp = pnl.add("group");
            var rSome = grp.add("radiobutton", undefined, "Pages:");
            var txt = grp.add("edittext", undefined, text);
            txt.characters = 22;
            pnl.add("statictext", undefined, "e.g.  1, 2, 4, 5   or   1-5   or   1 to 5, 8");
            rAll.value = useAll;
            rSome.value = !useAll;
            rAll.onClick = function () { rAll.value = true; rSome.value = false; };
            rSome.onClick = function () { rSome.value = true; rAll.value = false; txt.active = true; };
            // Typing in the field selects "Pages:" automatically
            txt.onChanging = function () { if (txt.text !== "") { rSome.value = true; rAll.value = false; } };

            var outPnl = dlg.add("panel", undefined, "Save as");
            outPnl.alignChildren = "left";
            outPnl.margins = 15;
            var cCombined = outPnl.add("checkbox", undefined, "One .ai with all pages as artboards");
            var cSeparate = outPnl.add("checkbox", undefined, "One .ai per page (in a \"_pages\" folder)");
            cCombined.value = wantCombined;
            cSeparate.value = wantSeparate;

            var btns = dlg.add("group");
            btns.alignment = "right";
            btns.add("button", undefined, "Cancel", { name: "cancel" });
            btns.add("button", undefined, "OK", { name: "ok" });
            if (!useAll) txt.active = true;

            // Read the choice after the dialog closes: Enter closes it without
            // running an OK button handler.
            if (dlg.show() !== 1) return false;
            text = txt.text;
            useAll = rAll.value && !rSome.value;
            wantCombined = cCombined.value;
            wantSeparate = cSeparate.value;
            if (!wantCombined && !wantSeparate) { alert("Choose at least one way to save."); continue; }
            try {
                return { pages: useAll ? null : parsePages(text), combined: wantCombined, separate: wantSeparate };
            } catch (e) { alert(e.message); }
        }
    }

    // "1, 2, 4-5", "1 to 5", "3;7 9" -> [1, 2, 3, ...] sorted, no duplicates
    function parsePages(s) {
        s = s.replace(/[–—]/g, "-").replace(/\s+to\s+/gi, "-").replace(/\s*-\s*/g, "-");
        var parts = s.split(/[\s,;]+/), seen = {}, list = [];
        for (var i = 0; i < parts.length; i++) {
            if (parts[i] === "") continue;
            var m = /^(\d+)(?:-(\d+))?$/.exec(parts[i]);
            if (!m) throw new Error("Cannot read \"" + parts[i] + "\".\nUse page numbers and ranges, e.g. 1, 2, 4-5.");
            var a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
            if (a > b) { var t = a; a = b; b = t; }
            if (a < 1) throw new Error("Page numbers start at 1.");
            for (var n = a; n <= b; n++) if (!seen[n]) { seen[n] = true; list.push(n); }
        }
        if (!list.length) throw new Error("Enter at least one page number.");
        list.sort(function (x, y) { return x - y; });
        return list;
    }

    // [1, 2, 3, 5] -> "1-3_5" (with dash "-" and sep "_")
    function rangesText(list, dash, sep) {
        var out = [], start = list[0];
        for (var i = 1; i <= list.length; i++) {
            if (i < list.length && list[i] === list[i - 1] + 1) continue;
            out.push(start === list[i - 1] ? String(start) : start + dash + list[i - 1]);
            start = list[i];
        }
        return out.join(sep);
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

    // Open page pageNo of a PDF and copy its artwork onto dstLayer (on top).
    function copyPdf(dstLayer, pdfFile, pageNo, x, y) {
        // app.open() can return null for PDFs and may not activate the new
        // document, so find it by file path rather than using activeDocument
        opts.pageToOpen = pageNo;
        app.open(pdfFile, DocumentColorSpace.RGB);
        var src = findDoc(pdfFile);
        if (!src) throw new Error("Could not open " + pdfFile.fsName);
        var r = src.artboards[0].artboardRect; // [left, top, right, bottom]
        copyAll(src, dstLayer, x - r[0], y - r[1], r);
        src.close(SaveOptions.DONOTSAVECHANGES);
        target.activate();
    }

    // Place the original file as a link, clipped to the InDesign frame (on top of dstLayer).
    // Bounds are [top, left, bottom, right] in points relative to the page's top-left.
    function placeLink(dstLayer, seg, x, y) {
        var f = new File(seg.file);
        if (!f.exists) { missing.push(seg.file); return; }
        var fb = seg.frame, ib = seg.image;
        var g = dstLayer.groupItems.add();
        g.name = seg.name;
        var p = g.placedItems.add();
        // Crop a placed PDF/AI the way InDesign does (logos are usually cropped
        // to their content, not to their artboard), or the size is off
        var opts = app.preferences.PDFFileOptions;
        var boxes = { content: PDFBoxType.PDFBOUNDINGBOX, art: PDFBoxType.PDFARTBOX, crop: PDFBoxType.PDFCROPBOX,
            trim: PDFBoxType.PDFTRIMBOX, bleed: PDFBoxType.PDFBLEEDBOX, media: PDFBoxType.PDFMEDIABOX };
        if (seg.crop && boxes[seg.crop]) opts.pDFCropToBox = boxes[seg.crop];
        try { p.file = f; } finally { opts.pDFCropToBox = PDFBoxType.PDFCROPBOX; }
        p.width = ib[3] - ib[1];
        p.height = ib[2] - ib[0];
        p.position = [x + ib[1], y - ib[0]];
        var clip = g.pathItems.rectangle(y - fb[0], x + fb[1], fb[3] - fb[1], fb[2] - fb[0]);
        clip.clipping = true;
        g.clipped = true;
        if (seg.opacity !== undefined && seg.opacity < 100) g.opacity = seg.opacity;
        if (curRec) curRec.push({ item: g, layer: curLayer });
        linkCount++;
    }

    // PDF input: place the page on its artboard and embed it. Nothing is moved
    // afterwards: PDF opacity masks (fades, soft-edged logos) are not linked to
    // their art and would be left behind by a move. Page-size clipping masks
    // that hide nothing are released in place, and the page's contents are
    // taken out of the embed group onto the layer.
    function placePdfPage(dstLayer, pdfFile, pageNo, x, y, w, h) {
        var p, g, b, k, ab = [x, y, x + w, y - h];
        opts.pageToOpen = pageNo;
        p = dstLayer.placedItems.add();
        p.file = pdfFile;
        b = p.geometricBounds;
        p.translate(x - b[0], y - b[1]);
        p.embed();
        g = dstLayer.pageItems[0];
        if (g.typename !== "GroupItem") { if (curRec) curRec.push({ item: g, layer: curLayer }); return; }
        releaseClips(g, ab);
        if (g.clipped) { if (curRec) curRec.push({ item: g, layer: curLayer }); return; }
        // back-most child first, each placed right behind g: the order is kept
        for (k = g.pageItems.length - 1; k >= 0; k--) {
            var c = g.pageItems[k];
            c.move(g, ElementPlacement.PLACEAFTER);
            if (curRec) curRec.push({ item: c, layer: curLayer });
        }
        g.remove();
    }

    // Release page-size clipping masks that hide nothing (see pageClipIndex),
    // in place, inside group g and the groups they unwrap
    function releaseClips(g, ab) {
        var idx = pageClipIndex(g, ab), k;
        if (idx >= 0) {
            var cp = g.pageItems[idx];
            if (g.pageItems.length > 1) g.clipped = false;
            cp.remove();
            masksReleased++;
        }
        if (idx >= 0 || !g.clipped) {
            for (k = g.pageItems.length - 1; k >= 0; k--) {
                if (g.pageItems[k].typename === "GroupItem") releaseClips(g.pageItems[k], ab);
            }
        }
    }

    // Width and height of a PDF page (read by opening it)
    function pdfPageSize(pInfo) {
        opts.pageToOpen = pInfo.number;
        app.open(src, DocumentColorSpace.RGB);
        var d = findDoc(src);
        if (!d) throw new Error("Could not open " + src.fsName);
        var r = d.artboards[0].artboardRect;
        pInfo.width = r[2] - r[0];
        pInfo.height = r[1] - r[3];
        d.close(SaveOptions.DONOTSAVECHANGES);
    }

    // One document for one page: its items are duplicated without being moved
    // (moving can break opacity masks from the PDF), and the artboard is put
    // where they land.
    function savePage(pInfo, recs) {
        var doc = app.documents.add(DocumentColorSpace.RGB, pInfo.width, pInfo.height, 1);
        var lyr = [], n, dx = null, dy = null;
        doc.layers[0].name = layerInfo[layerInfo.length - 1].name;
        lyr[layerInfo.length - 1] = doc.layers[0];
        for (n = layerInfo.length - 2; n >= 0; n--) {
            lyr[n] = doc.layers.add();
            lyr[n].name = layerInfo[n].name;
        }
        for (n = 0; n < recs.length; n++) { // bottom -> top
            var it = recs[n].item;
            var dup = it.duplicate(lyr[recs[n].layer], ElementPlacement.PLACEATBEGINNING);
            if (dx === null) {
                var a = it.position, b = dup.position;
                dx = b[0] - a[0]; dy = b[1] - a[1];
            }
        }
        var r = pInfo.ab;
        if (dx !== null) doc.artboards[0].artboardRect = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
        doc.artboards[0].name = "Page " + pInfo.number;
        for (n = 0; n < lyr.length; n++) {
            if (lyr[n].pageItems.length === 0 && doc.layers.length > 1) { lyr[n].remove(); continue; }
            lyr[n].visible = layerInfo[n].visible;
            lyr[n].locked = layerInfo[n].locked;
        }
        var o = new IllustratorSaveOptions();
        o.pdfCompatible = true;
        var name = src.name.replace(/\.[^.]+$/, "");
        doc.saveAs(new File(outFolder.fsName + "/" + decodeURI(name) + "_p" + (pInfo.number < 10 ? "0" : "") + pInfo.number + ".ai"), o);
        doc.close(SaveOptions.DONOTSAVECHANGES);
    }

    // Number of pages from the PDF's page tree (0 if it cannot be read)
    function pdfPageCount(file) {
        var s, re = /\/Type\s*\/Pages\b/g, m, c, max = 0;
        file.encoding = "BINARY";
        if (!file.open("r")) return 0;
        s = file.read();
        file.close();
        while ((m = re.exec(s)) !== null) {
            var win = s.substring(Math.max(0, m.index - 400), m.index + 400);
            var re2 = /\/Count\s+(\d+)/g;
            while ((c = re2.exec(win)) !== null) max = Math.max(max, parseInt(c[1], 10));
        }
        return max;
    }

    // Copy everything on the opened PDF page into dstLayer, keeping stacking order.
    // dx/dy = shift from the source page's artboard to the target artboard,
    // ab = the source page's artboardRect.
    function copyAll(srcDoc, dstLayer, dx, dy, ab) {
        for (var i = srcDoc.layers.length - 1; i >= 0; i--) copyLayer(srcDoc.layers[i], dstLayer, dx, dy, ab);
    }

    function copyLayer(srcLayer, dstLayer, dx, dy, ab) {
        srcLayer.locked = false;
        srcLayer.visible = true;
        for (var s = srcLayer.layers.length - 1; s >= 0; s--) copyLayer(srcLayer.layers[s], dstLayer, dx, dy, ab);
        for (var j = srcLayer.pageItems.length - 1; j >= 0; j--) copyItem(srcLayer.pageItems[j], dstLayer, dx, dy, ab);
    }

    // Copy one item onto dstLayer (on top). A clip group that only masks to the
    // page is not copied itself - its contents are, one by one, so they come out
    // unmasked.
    function copyItem(it, dstLayer, dx, dy, ab) {
        try { it.locked = false; it.hidden = false; } catch (e) {}
        var clip = pageClipIndex(it, ab);
        if (clip >= 0) {
            for (var k = it.pageItems.length - 1; k >= 0; k--) {
                if (k !== clip) copyItem(it.pageItems[k], dstLayer, dx, dy, ab);
            }
            masksReleased++;
            return;
        }
        // duplicate() keeps the item's absolute canvas position, and each document's
        // canvas is centred on its own first artboard - so a page whose size differs
        // from page 1 lands offset. Measure where the copy actually is and move it
        // to where it should be, instead of predicting it.
        var from = it.position;
        var dup = it.duplicate(dstLayer, ElementPlacement.PLACEATBEGINNING);
        var at = dup.position;
        dup.translate(from[0] + dx - at[0], from[1] + dy - at[1]);
        if (curRec) curRec.push({ item: dup, layer: curLayer });
    }

    // Index of the clipping path if g is a clip group whose mask does nothing:
    // the mask is a rectangle the size of the page artboard ab ([left, top, right,
    // bottom]), everything else in the group lies inside it, and the group has no
    // opacity or blend mode of its own. Otherwise -1 (the mask is kept).
    function pageClipIndex(g, ab) {
        var TOL = 1, k, b, idx = -1;
        try {
            if (g.typename !== "GroupItem" || !g.clipped) return -1;
            if (g.opacity < 100 || g.blendingMode !== BlendModes.NORMAL) return -1;
            for (k = 0; k < g.pageItems.length; k++) {
                var p = g.pageItems[k];
                if (p.typename === "PathItem" && p.clipping) { idx = k; break; }
            }
            if (idx < 0) return -1;
            var cp = g.pageItems[idx];
            var w = ab[2] - ab[0], h = ab[1] - ab[3];
            b = cp.geometricBounds; // [left, top, right, bottom]
            if (cp.pathPoints.length !== 4) return -1;
            for (k = 0; k < 4; k++) if (Math.abs(b[k] - ab[k]) > TOL) return -1;
            if (Math.abs(Math.abs(cp.area) - w * h) > 0.01 * w * h) return -1; // a true rectangle
            for (k = 0; k < g.pageItems.length; k++) {
                if (k === idx) continue;
                b = g.pageItems[k].visibleBounds;
                if (b[0] < ab[0] - TOL || b[1] > ab[1] + TOL || b[2] > ab[2] + TOL || b[3] < ab[3] - TOL) return -1;
            }
            return idx;
        } catch (e) { return -1; }
    }
})();
