/*
@title        Storyboard frames to Illustrator
@version      0.9.0
@author       La Gia Huy
@since        2026-11-05
@updated      2026-12-17
@engine       ExtendScript (ECMA-262 3rd ed)
@target       Illustrator (+ InDesign via BridgeTalk for .indd input)
@about        Splits a storyboard into one full-size canvas per frame for motion
              work. Reads a PDF or an InDesign file, finds the storyboard frames
              (rectangles of a repeated size on each chosen page; a page can
              hold several sizes, e.g. banners and squares), and gives each
              frame its own artboard. Frames with a short edge
              below 1080 are scaled up to exactly 1080 (e.g. 4:5 frames ->
              1080 x 1350); the long edge follows the frame and may go a little
              past 1920 (trim it in production); larger frames keep their size.
              Everything outside the frames (timings, captions, page
              header) is left out; objects that stick out of a frame are kept
              whole, as in indd2ai. Saves next to the source (either or both):
                <name>_frames.ai   all frames, laid out like the storyboard
                <name>_frames/     one .ai per frame, named after its timing
              .indd input keeps the InDesign layers and linked files (same
              export as indd2ai). Keep the linked files next to the .indd
              or in a folder under it (up to 3 levels deep, any folder name):
              missing links are looked up there by name (or by the same name
              with another extension, e.g. .svg -> .ai) and relinked. Links
              still missing are exported as InDesign's low-res previews and
              listed at the end.
@changelog    Pre-release: versions are 0.N (0.1-0.3 were numbered 1.0.0-3.0.0).
              0.1.0  First version.
              0.2.0  Missing InDesign links are listed at the end: InDesign
                     exports their low-res previews (a logo came out as a white
                     box). Frames are never scaled down: a short edge of 1080 or
                     more keeps its size.
              0.3.0  Linked .ai/.pdf files are cropped like in InDesign (the
                     logo was too small and squashed). Linked images with a
                     clipping path or hidden PSD layers (Object Layer Options)
                     are rendered by InDesign instead of placed as links (a
                     cut-out photo showed its background). Images are exported
                     without downsampling.
              0.4.0  Renamed from storyboard2ai to stb2ai. Output choice: one .ai
                     with all frames as artboards and/or one .ai per frame.
              0.5.0  Frames are found per page: pages with a different frame
                     size (4:5 on one page, 9:16 on another) were left out, as
                     only the largest size across all pages was kept. Each page
                     gets its own scale and artboard size. The short edge is
                     always 1080 (no 1920 cap on the long edge any more: a frame
                     a hair taller than 9:16 gave 1079 x 1920; now 1080 x 1921,
                     to trim in production). Artboard sizes are rounded down so
                     the art always fills them.
              0.6.0  Every repeated frame size on a page is kept, each at its own
                     scale (only the largest was: the squares under a row of
                     banners were left out). Same-size rectangles that overlap
                     each other (photo masks wider than their frame) or a kept
                     frame (images inside frames) are not frames; the sizes
                     covering the most page area are kept first (2 large shadow
                     boxes hid 18 squares). Very flat
                     frames (e.g. 630 x 122 pt web banners on a 1920 pt page) no
                     longer stop the script ("do not fit on Illustrator's
                     canvas"): the scale is capped so the page fits, and the
                     summary says the short edge came out below 1080.
              0.7.0  A linked file Illustrator cannot place no longer stops the
                     script ("Unable to set placed item's file"): it is read once
                     (downloads a OneDrive online-only file) and placed again;
                     if it still fails it is left out and listed at the end.
              0.8.0  Missing InDesign links are looked for in the .indd's folder
                     and its subfolders (InDesign only checks "Links"), by name,
                     then by the same name with another extension, and relinked
                     (logos in a "link" folder, or linked as .svg but delivered
                     as .ai, came out as loose clip groups). Listed at the end.
              0.9.0  Clip groups are measured by their mask, not by the art it
                     hides: a photo masked into one frame was taken for art
                     spread over several frames, its mask removed and the photo
                     shown whole (logo-shaped photo masks were lost). A clip
                     group whose mask is a compound path no longer stops the
                     script ("The top item in the group must be a path item to
                     create a mask"). A caption under a frame is no longer
                     taken as the timing label of the frame below it (frame 12
                     was named "12 of the Carlsberg brand guide.").
*/
#target illustrator

(function () {
    var TIMEOUT_SEC = 1800;        // max wait for the InDesign export
    var SHORT_EDGE = 1080;         // smaller frames are scaled up to this short edge
    var PAGE_GAP = 400;            // pt between storyboard pages in the combined file
    var CANVAS = 16000;            // usable part of Illustrator's canvas (16383 pt)
    var MIN_FRAME = 0.08;          // a frame is at least 8% of the page width and height...
    var MAX_FRAME = 0.85;          // ...and at most 85% of it
    var SIZE_TOL = 0.03;           // frames within 3% of each other's size are the same size
    var INSIDE = 0.5;              // share of an item's area that must lie in a frame
    var EDGE_TOL = 2;              // pt, on the storyboard
    var LABEL_DIST = 40;           // pt: a timing label sits at most this far above its frame

    var src = File.openDialog("Select a storyboard (PDF or InDesign file)", "Storyboard:*.pdf;*.indd;*.indt");
    if (!src) return;
    var isPdf = /\.pdf$/i.test(src.name);
    var pdfPages = isPdf ? pdfPageCount(src) : 0;

    // { pages: null (all) or sorted 1-based page numbers, combined, separate }
    var choice = askOptions(src);
    if (!choice) return;
    var pageList = choice.pages;
    if (isPdf) {
        if (!pageList) {
            if (!pdfPages) { alert("Could not read the number of pages in this PDF.\nRun again and enter the pages, e.g. 3-4."); return; }
            pageList = [];
            for (var n0 = 1; n0 <= pdfPages; n0++) pageList.push(n0);
        } else if (pdfPages && pageList[pageList.length - 1] > pdfPages) {
            alert("Page " + pageList[pageList.length - 1] + " does not exist - the PDF has " + pdfPages + " page(s).");
            return;
        }
    }

    var stamp = new Date().getTime();
    var tmpBase = Folder.temp.fsName + "/stb2ai_" + stamp;
    var info = new File(tmpBase + ".manifest.txt");
    var done = new File(tmpBase + ".done");
    var layerInfo, pages;
    var previewLinks = [];  // InDesign links still missing (exported as low-res previews)
    var relinked = [];      // missing InDesign links found near the .indd ("name  ->  path")

    // ---------- Step 1 (.indd only): InDesign export, same as indd2ai ----------
    // Each page/layer is split into z-order segments: runs of ordinary items
    // become a one-page PDF, linked graphic frames become "link" entries.
    // NOTE: this function is sent as source text via BridgeTalk, where escape
    // sequences in string literals arrive double-escaped - so no backslashes in here.
    function inDesignPart(inddUri, pdfBase, infoUri, doneUri, pageList) {
        var result = "OK";
        var doc = null;
        inddUri = decodeURI(inddUri);
        pdfBase = decodeURI(pdfBase);
        infoUri = decodeURI(infoUri);
        doneUri = decodeURI(doneUri);
        var savedSampling = null;
        try {
            app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
            doc = app.open(new File(inddUri), false);

            var vp = doc.viewPreferences;
            vp.horizontalMeasurementUnits = MeasurementUnits.POINTS;
            vp.verticalMeasurementUnits = MeasurementUnits.POINTS;
            vp.rulerOrigin = RulerOrigin.SPREAD_ORIGIN;
            doc.zeroPoint = [0, 0];

            var manifest = { layers: [], pages: [], missingLinks: [], relinked: [] };

            // Links InDesign cannot find (e.g. a Mac server path) are exported as
            // their low-res previews: a placed .ai comes out as loose clip groups.
            // InDesign itself only looks next to the document and in its "Links"
            // folder, so look in the document's folder and its subfolders too
            // (e.g. "link"), by name, then by the same name with another
            // extension (an .svg logo delivered as .ai). Relink what is found,
            // report the rest.

            // Files under dir (depth levels of subfolders), by lowercase name and
            // by lowercase name without extension. Files before subfolders, so
            // the nearest match wins.
            function fileIndex(dir, depth, idx) {
                var list = dir.getFiles(), subs = [], a, nm, dot, base;
                for (a = 0; a < list.length && idx.count < 20000; a++) {
                    nm = decodeURI(list[a].name).toLowerCase();
                    if (nm.charAt(0) === ".") continue;
                    if (list[a] instanceof Folder) { subs.push(list[a]); continue; }
                    idx.count++;
                    if (!idx.byName[nm]) idx.byName[nm] = list[a];
                    dot = nm.lastIndexOf(".");
                    base = dot > 0 ? nm.substr(0, dot) : nm;
                    if (!idx.byBase[base]) idx.byBase[base] = [];
                    idx.byBase[base].push(list[a]);
                }
                if (depth > 0) for (a = 0; a < subs.length; a++) fileIndex(subs[a], depth - 1, idx);
            }

            function findLink(idx, name) {
                var nm = name.toLowerCase(), dot = nm.lastIndexOf("."), a, b, list, ext;
                var pref = ["ai", "pdf", "eps", "svg", "psd", "tif", "tiff", "png", "jpg", "jpeg"];
                if (idx.byName[nm]) return idx.byName[nm];
                list = idx.byBase[dot > 0 ? nm.substr(0, dot) : nm];
                if (!list) return null;
                for (a = 0; a < pref.length; a++) {
                    for (b = 0; b < list.length; b++) {
                        ext = decodeURI(list[b].name).toLowerCase();
                        if (ext.substr(ext.lastIndexOf(".") + 1) === pref[a]) return list[b];
                    }
                }
                return null;
            }

            var lks = doc.links.length ? doc.links.everyItem().getElements() : [], seenName = {}, seenRel = {};
            var index = null, hit, lname;
            for (var k = 0; k < lks.length; k++) {
                try {
                    if (lks[k].status !== LinkStatus.LINK_MISSING) continue;
                    lname = lks[k].name;
                    if (!index) {
                        index = { byName: {}, byBase: {}, count: 0 };
                        try { fileIndex(new Folder(doc.filePath), 3, index); } catch (e) {}
                    }
                    hit = findLink(index, lname);
                    if (hit) {
                        try {
                            lks[k].relink(hit);
                            if (!seenRel[lname]) { seenRel[lname] = true; manifest.relinked.push(lname + "  ->  " + hit.fsName); }
                            continue;
                        } catch (e) {}
                    }
                    if (!seenName[lname]) { seenName[lname] = true; manifest.missingLinks.push(lname); }
                } catch (e) {}
            }

            var layers = doc.layers.everyItem().getElements();
            for (var i = 0; i < layers.length; i++) {
                var l = layers[i];
                manifest.layers.push({ name: l.name, visible: l.visible, locked: l.locked });
                l.locked = false;
                l.printable = true;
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
            // Frames are scaled up about 4x, so keep images at full resolution.
            // These are InDesign's own export settings: restored at the end.
            savedSampling = [p.colorBitmapSampling, p.grayscaleBitmapSampling, p.monochromeBitmapSampling];
            p.colorBitmapSampling = Sampling.NONE;
            p.grayscaleBitmapSampling = Sampling.NONE;
            p.monochromeBitmapSampling = Sampling.NONE;

            var origVis = {};
            var fileNo = 0;

            function elements(col) { return col.length ? col.everyItem().getElements() : []; }

            // Direct children of a spread or group, front -> back (pageItems is not
            // in stacking order, allPageItems is)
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
                var pb = page.bounds;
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
        if (savedSampling) {
            try {
                var ps = app.pdfExportPreferences;
                ps.colorBitmapSampling = savedSampling[0];
                ps.grayscaleBitmapSampling = savedSampling[1];
                ps.monochromeBitmapSampling = savedSampling[2];
            } catch (e3) {}
        }
        try { if (doc) doc.close(SaveOptions.NO); } catch (e2) {}
        var d = new File(doneUri);
        d.open("w"); d.write(result); d.close();
    }

    function quote(s) { return '"' + encodeURI(s) + '"'; }

    // pages[i] = { number, w, h, layers: [segments per layer, bottom -> top] }
    // A segment is { type: "pdf", file, page } or an InDesign "link" entry.
    if (isPdf) {
        layerInfo = [{ name: "Layer 1", visible: true, locked: false }];
        pages = [];
        for (var q0 = 0; q0 < pageList.length; q0++) {
            pages.push({ number: pageList[q0], layers: [[{ type: "pdf", file: src.fsName, page: pageList[q0] }]] });
        }
    } else {
        if (!BridgeTalk.isRunning("indesign")) BridgeTalk.launch("indesign");
        var bt = new BridgeTalk();
        bt.target = "indesign";
        bt.body = "(" + inDesignPart.toString() + ")(" +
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
        pages = manifest.pages;
        previewLinks = manifest.missingLinks || [];
        relinked = manifest.relinked || [];
        for (var q1 = 0; q1 < pages.length; q1++) { pages[q1].w = pages[q1].width; pages[q1].h = pages[q1].height; }
    }

    // ---------- Step 2: find the frames, build the files ----------
    // PDF artwork from InDesign carries opacity masks (gradient feathers, fades)
    // that are not linked to their art: moving or scaling the art afterwards
    // leaves the mask behind. So nothing is transformed after import: each page
    // is placed already scaled and in its final position, embedded, and
    // everything outside the frames is deleted.
    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var oldCoords = app.coordinateSystem;
    app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
    var pdfOpts = app.preferences.PDFFileOptions;
    var oldPageToOpen = pdfOpts.pageToOpen;
    var oldCropBox = pdfOpts.pDFCropToBox;
    var combined = null;
    var outLayers;
    var step = "setup";
    var missing = [];
    var unplaced = [];  // linked files that exist but Illustrator could not place
    var linkCount = 0;
    var frames = [];
    var noFramePages = [];
    var suffix = "_frames" + (pageList ? "_p" + rangesText(pageList, "-", "_") : "");
    var baseName = src.fsName.replace(/\.[^.\\\/]+$/, "");
    var out = new File(baseName + suffix + ".ai");
    var outFolder = new Folder(baseName + suffix);
    var S, i; // S: scale of the page being worked on (each page has its own)

    try {
        if (!pages.length || !layerInfo.length) throw new Error("No pages or layers to convert.");
        pdfOpts.pDFCropToBox = PDFBoxType.PDFCROPBOX;

        // 2a. Frames: per page, the largest rectangles of one repeated size.
        // Each page gets its own scale, so pages with different frame sizes
        // (e.g. 4:5 on one page, 9:16 on another) all come out
        var sizes = findFrames();
        if (!sizes) {
            throw new Error("No storyboard frames found on the chosen pages.\n" +
                "Frames are found as same-size rectangles that appear at least twice.");
        }

        // 2b. Combined document: each cell (a page at the scale of one of its
        // frame sizes) in rows, with an artboard on every frame
        step = "laying out the combined document";
        var used = [], seenNoFrame = {};
        for (i = 0; i < pages.length; i++) {
            if (framesOnPage(i).length) used.push(i);
            else if (!seenNoFrame[pages[i].number]) { seenNoFrame[pages[i].number] = true; noFramePages.push(pages[i].number); }
        }
        // The most compact layout that fits on the canvas (at most cap cells a row)
        var lay = null;
        for (var cap = 1; cap <= used.length; cap++) {
            var l = shelf(used, cap);
            if (l && (!lay || Math.max(l.w, l.h) < Math.max(lay.w, lay.h))) lay = l;
        }
        if (!lay) {
            throw new Error(used.length + " storyboard pages / frame sizes scaled to full size do not fit together " +
                "on Illustrator's canvas:\n" + sizes.join("\n") +
                "\nRun the script for fewer pages at a time (pages with small frames one by one).");
        }
        combined = app.documents.add(DocumentColorSpace.RGB, frames[0].abW, frames[0].abH, 1);
        outLayers = makeLayers(combined);
        var r0 = combined.artboards[0].artboardRect;
        var left0 = (r0[0] + r0[2]) / 2 - lay.w / 2;
        var top0 = (r0[1] + r0[3]) / 2 + lay.h / 2;
        for (i = 0; i < used.length; i++) {
            pages[used[i]].px = left0 + lay.pos[i][0];
            pages[used[i]].py = top0 - lay.pos[i][1];
        }
        for (i = 0; i < frames.length; i++) {
            var f = frames[i], pg = pages[f.page];
            S = pg.S;
            // frame on the scaled page, and the artboard centred on it
            f.d = [pg.px + f.x * S, pg.py - f.y * S, pg.px + (f.x + f.w) * S, pg.py - (f.y + f.h) * S];
            // not rounded: a rounded position could leave a sub-pixel gap at an edge
            var ax = (f.d[0] + f.d[2] - f.abW) / 2, ay = (f.d[1] + f.d[3] + f.abH) / 2;
            f.ab = [ax, ay, ax + f.abW, ay - f.abH];
            var ab = i === 0 ? combined.artboards[0] : combined.artboards.add(f.ab);
            ab.artboardRect = f.ab;
            ab.name = f.name;
            f.items = [];
        }

        // 2c. Place, embed and trim each page, layer by layer, bottom -> top
        for (i = 0; i < used.length; i++) {
            var page = pages[used[i]], pf = framesOnPage(used[i]);
            S = page.S;
            for (var li = layerInfo.length - 1; li >= 0; li--) {
                var segs = page.layers[li];
                step = "page " + page.number + ", layer \"" + layerInfo[li].name + "\"";
                for (var s = 0; s < segs.length; s++) {
                    if (segs[s].type === "link") placeLink(outLayers[li], segs[s], page, pf, li);
                    else placePdf(outLayers[li], new File(segs[s].file), segs[s].page || 1, page, pf, li);
                }
            }
        }
        // 2d. One file per frame, made before the layers are locked or hidden again
        var saved = [];
        if (choice.separate) {
            if (!outFolder.exists && !outFolder.create()) throw new Error("Cannot create folder " + outFolder.fsName);
            for (i = 0; i < frames.length; i++) {
                step = "saving frame " + frames[i].name;
                saveFrame(frames[i]);
            }
            saved.push(outFolder.fsName + "  (" + frames.length + " files)");
        }
        finishLayers(combined, outLayers);

        // 2e. The combined file
        if (choice.combined) {
            step = "saving " + out.fsName;
            var saveOpts = new IllustratorSaveOptions();
            saveOpts.pdfCompatible = true;
            combined.saveAs(out, saveOpts);
            saved.unshift(out.fsName);
            combined.activate();
        } else {
            combined.close(SaveOptions.DONOTSAVECHANGES);
            combined = null;
        }

        alert("Found " + frames.length + " frame(s):\n" + sizes.join("\n") +
            "\n\nSaved:\n" + saved.join("\n") +
            (linkCount ? "\n\n" + linkCount + " linked file(s) kept as links." : "") +
            (relinked.length ? "\n\nMissing links found next to the .indd and used instead - check they are " +
                "the right files:\n" + relinked.join("\n") : "") +
            (previewLinks.length ? "\n\nLINKS MISSING - InDesign used its low-res previews for these, so they may " +
                "look wrong (e.g. a logo on a white box):\n" + previewLinks.join("\n") +
                "\nPut these files (or the package's Links folder) next to the .indd and run again." : "") +
            (noFramePages.length ? "\n\nNo frames on page(s): " + noFramePages.join(", ") : "") +
            (missing.length ? "\n\nLinked files not found (left out):\n" + missing.join("\n") : "") +
            (unplaced.length ? "\n\nLinked files Illustrator could not open (left out). If OneDrive is still " +
                "syncing them, wait until it is done and run again:\n" + unplaced.join("\n") : ""));
    } catch (err) {
        alert("Failed at " + step + ":\n" + err + (err.line ? "\nLine: " + err.line : ""));
    } finally {
        pdfOpts.pageToOpen = oldPageToOpen;
        pdfOpts.pDFCropToBox = oldCropBox;
        app.userInteractionLevel = oldUI;
        app.coordinateSystem = oldCoords;
        cleanup();
    }

    // ---------- frames ----------

    // Open each page's PDF artwork, collect rectangles and texts (page
    // coordinates: x right, y down, from the page's top-left), group the
    // rectangles by size and keep, per page, the largest size that occurs at
    // least twice. Fills frames[] in reading order, sets each page's scale S
    // and artboard size, and returns one summary line per page (null = none).
    function findFrames() {
        var cands = [], clusters = [], n, m, li, s, c, cl, best = null;
        for (n = 0; n < pages.length; n++) {
            pages[n].texts = [];
            for (li = 0; li < layerInfo.length; li++) {
                if (!layerInfo[li].visible) continue;
                var segs = pages[n].layers[li];
                for (s = 0; s < segs.length; s++) {
                    step = "page " + pages[n].number + ", looking for frames";
                    if (segs[s].type === "link") {
                        var fb = segs[s].frame; // [top, left, bottom, right]
                        addCand(cands, n, fb[1], fb[0], fb[3] - fb[1], fb[2] - fb[0], pages[n]);
                    } else {
                        scanPdf(new File(segs[s].file), segs[s].page || 1, n, cands);
                    }
                }
            }
        }
        cands.sort(function (a, b) { return b.w * b.h - a.w * a.h; });
        for (n = 0; n < cands.length; n++) {
            c = cands[n];
            cl = null;
            for (m = 0; m < clusters.length; m++) {
                if (Math.abs(c.w - clusters[m].w) <= SIZE_TOL * clusters[m].w &&
                    Math.abs(c.h - clusters[m].h) <= SIZE_TOL * clusters[m].h) { cl = clusters[m]; break; }
            }
            if (!cl) { cl = { w: c.w, h: c.h, members: [] }; clusters.push(cl); }
            var dup = false;
            for (m = 0; m < cl.members.length; m++) {
                var o = cl.members[m];
                if (o.page === c.page && overlap(box(c), box(o)) > 0.5 * c.w * c.h) { dup = true; break; }
            }
            if (!dup) cl.members.push(c);
        }
        // Per page, every size that occurs at least twice on that page (e.g.
        // banners and squares), unless its rectangles overlap each other (photo
        // masks wider than their frame) or a kept frame (images inside the
        // frames, a shadow box behind one column). Sizes covering the most page
        // area win (18 squares beat 2 larger boxes). A page with none: the
        // largest size repeated across the pages that it has one of.
        var ms = [], sizes = [], cells = [], row = 0, on, kept, g, cell, groups;
        for (n = 0; n < pages.length; n++) {
            kept = [];
            groups = [];
            for (m = 0; m < clusters.length; m++) {
                on = membersOn(clusters[m], n);
                if (on.length >= 2 && !clashes(on, on)) groups.push({ on: on, cover: on.length * clusters[m].w * clusters[m].h });
            }
            groups.sort(function (a, b) { return b.cover - a.cover; });
            for (m = 0; m < groups.length; m++) if (!clashesKept(groups[m].on, kept)) kept.push(groups[m].on);
            for (m = 0; m < clusters.length && !kept.length; m++) {
                on = membersOn(clusters[m], n);
                if (on.length && clusters[m].members.length >= 2 && !clashes(on, on)) kept.push(on);
            }
            // One cell per kept size: the page is placed once per cell, at that
            // size's scale, so every size gets its own short edge of 1080
            if (!kept.length) { cells.push(makeCell(pages[n])); continue; }
            for (g = 0; g < kept.length; g++) {
                best = kept[g];
                cell = makeCell(pages[n]);
                var ws = [], hs = [];
                for (m = 0; m < best.length; m++) { best[m].cell = cells.length; ms.push(best[m]); ws.push(best[m].w); hs.push(best[m].h); }
                cells.push(cell);
                setScale(cell, best.length, median(ws), median(hs));
                sizes.push(cell.summary);
            }
        }
        if (!ms.length) return null;

        // Reading order: page, then rows top -> bottom, then left -> right
        ms.sort(function (a, b) { return a.page - b.page || a.y - b.y; });
        for (n = 0; n < ms.length; n++) {
            if (n > 0 && (ms[n].page !== ms[n - 1].page || ms[n].y - ms[n - 1].rowTop > ms[n].h / 2)) row++;
            ms[n].row = row;
            ms[n].rowTop = (n > 0 && ms[n - 1].row === row) ? ms[n - 1].rowTop : ms[n].y;
        }
        ms.sort(function (a, b) { return a.row - b.row || a.x - b.x; });
        for (n = 0; n < ms.length; n++) {
            var label = findLabel(ms[n], ms), pg = cells[ms[n].cell];
            frames.push({ page: ms[n].cell, x: ms[n].x, y: ms[n].y, w: ms[n].w, h: ms[n].h,
                abW: pg.abW, abH: pg.abH, name: pad2(n + 1) + (label ? " " + label : "") });
        }
        pages = cells; // from here on, frames[].page is a cell index
        return sizes;
    }

    // A copy of a page entry, to be placed at its own scale
    function makeCell(p) {
        return { number: p.number, w: p.w, h: p.h, layers: p.layers, texts: p.texts };
    }

    // Scale and artboard size of a cell holding count frames of w x h pt
    function setScale(cell, count, w, h) {
        // Artboard: small frames are scaled up to a short edge of exactly 1080;
        // the long edge follows the frame's shape and may go past 1920 (cut
        // off in production). Frames that are already that big keep their
        // size. Rounded down, so the art always fills the artboard (no empty
        // sliver at an edge); +0.01 guards against 1079.9999.
        // The whole page is placed at this scale, so it must fit on the canvas:
        // very flat frames (e.g. web banners) get a shorter short edge instead
        var k = SHORT_EDGE / Math.min(w, h);
        var kMax = (CANVAS - 1) / Math.max(cell.w, cell.h), capped = false; // -1: float margin
        if (k > kMax) { k = kMax; capped = true; }
        if (k < 1) k = 1;
        cell.S = k;
        cell.abW = Math.floor(w * k + 0.01);
        cell.abH = Math.floor(h * k + 0.01);
        cell.summary = "page " + cell.number + ": " + count + " x " + fmt(w) + " x " + fmt(h) +
            " pt -> artboards of " + cell.abW + " x " + cell.abH +
            (capped ? " (short edge below " + SHORT_EDGE + ": the page scaled to " + SHORT_EDGE +
                " would not fit on Illustrator's canvas)" : "");
    }

    // True when a frame candidate of list a overlaps one of list b by more than
    // 5% of the smaller one (a candidate never clashes with itself)
    function clashes(a, b) {
        for (var p = 0; p < a.length; p++) {
            for (var q = 0; q < b.length; q++) {
                if (a[p] === b[q]) continue;
                var small = Math.min(a[p].w * a[p].h, b[q].w * b[q].h);
                if (overlap(box(a[p]), box(b[q])) > 0.05 * small) return true;
            }
        }
        return false;
    }

    function clashesKept(a, kept) {
        for (var p = 0; p < kept.length; p++) if (clashes(a, kept[p])) return true;
        return false;
    }

    function membersOn(cl, n) {
        var r = [];
        for (var m = 0; m < cl.members.length; m++) if (cl.members[m].page === n) r.push(cl.members[m]);
        return r;
    }

    function addCand(cands, n, x, y, w, h, pg) {
        if (w < MIN_FRAME * pg.w || h < MIN_FRAME * pg.h || w > MAX_FRAME * pg.w || h > MAX_FRAME * pg.h) return;
        cands.push({ page: n, x: x, y: y, w: w, h: h });
    }

    // Collect frame candidates and texts from one PDF page
    function scanPdf(file, pageNo, n, cands) {
        var d, r, m, p, b, w, h;
        pdfOpts.pageToOpen = pageNo;
        app.open(file, DocumentColorSpace.RGB);
        d = findDoc(file);
        if (!d) throw new Error("Could not open " + file.fsName);
        try {
            r = d.artboards[0].artboardRect;
            if (!pages[n].w) { pages[n].w = r[2] - r[0]; pages[n].h = r[1] - r[3]; }
            var paths = d.pathItems;
            for (m = 0; m < paths.length; m++) {
                p = paths[m];
                try {
                    if (p.hidden || !p.closed || p.pathPoints.length !== 4) continue;
                    if (!p.filled && !p.stroked && !p.clipping) continue;
                    b = p.geometricBounds; w = b[2] - b[0]; h = b[1] - b[3];
                    if (Math.abs(Math.abs(p.area) - w * h) > 0.01 * w * h) continue; // a true, unrotated rectangle
                    addCand(cands, n, b[0] - r[0], r[1] - b[1], w, h, pages[n]);
                } catch (e) {}
            }
            var tfs = d.textFrames;
            for (m = 0; m < tfs.length; m++) {
                try {
                    b = tfs[m].visibleBounds;
                    pages[n].texts.push({ x: b[0] - r[0], y: r[1] - b[1], w: b[2] - b[0], bottom: r[1] - b[3], text: tfs[m].contents });
                } catch (e) {}
            }
        } finally {
            d.close(SaveOptions.DONOTSAVECHANGES);
        }
    }

    // The text just above a frame's top-left corner, e.g. "0-3 sec". Text that
    // starts right under another frame is that frame's caption, not a label
    // (in a grid, the caption under the top row sits just above the next row).
    // all = every frame found (page indexes, page coordinates).
    function findLabel(fr, all) {
        var ts = textBlocks(pages[fr.page].texts, fr.page, all), bestText = "", bestDist = LABEL_DIST + 1, n, m, o, below, caption;
        for (n = 0; n < ts.length; n++) {
            var t = ts[n], dist = fr.y - t.bottom; // gap between text bottom and frame top
            if (dist < -EDGE_TOL || dist > bestDist) continue;
            if (t.x < fr.x - 10 || t.x > fr.x + fr.w / 2 || t.w > fr.w) continue;
            caption = false;
            for (m = 0; m < all.length && !caption; m++) {
                o = all[m];
                if (o === fr || o.page !== fr.page || o.x >= t.x + t.w || o.x + o.w <= t.x) continue;
                // gap between the other frame's bottom and the text top (a caption's
                // box may start a little inside the frame)
                below = t.y - (o.y + o.h);
                if (t.y > o.y + o.h / 2 && below < dist) caption = true;
            }
            if (caption) continue;
            var s = t.text.split(/[\r\n]/)[0].replace(/\s+/g, " ").replace(/^ | $/g, "");
            if (!s) continue;
            bestText = s; bestDist = dist;
        }
        return bestText.replace(/[\\\/:*?"<>|]/g, "-").substr(0, 40);
    }

    // Join the texts outside the frames on page pg that are stacked line under
    // line (a PDF has one text per line) into blocks { x, y, w, bottom, text };
    // text is the top line's. Text inside a frame is artwork, not a label.
    function textBlocks(ts, pg, all) {
        var lines = [], bs = [], n, m, t, b, r, cy, inside;
        for (n = 0; n < ts.length; n++) {
            t = ts[n];
            if (!/\S/.test(t.text)) continue;
            cy = (t.y + t.bottom) / 2;
            inside = false;
            for (m = 0; m < all.length && !inside; m++) {
                b = all[m];
                inside = b.page === pg && t.x < b.x + b.w && t.x + t.w > b.x && cy > b.y && cy < b.y + b.h;
            }
            if (!inside) lines.push(t);
        }
        lines.sort(function (a, c) { return a.y - c.y || a.x - c.x; });
        for (n = 0; n < lines.length; n++) {
            t = lines[n];
            for (m = bs.length - 1; m >= 0; m--) {
                b = bs[m];
                if (t.x < b.x + b.w && t.x + t.w > b.x && t.y - b.bottom >= -EDGE_TOL &&
                    t.y - b.bottom <= (t.bottom - t.y) / 2) break;
            }
            if (m < 0) { bs.push({ x: t.x, y: t.y, w: t.w, bottom: t.bottom, text: t.text }); continue; }
            r = Math.max(b.x + b.w, t.x + t.w);
            b.x = Math.min(b.x, t.x); b.w = r - b.x; b.bottom = Math.max(b.bottom, t.bottom);
        }
        return bs;
    }

    // Row layout of the cells in list (indexes into pages), at most cap a row,
    // rows no wider than the canvas. { w, h, pos: [[x, y down] per cell] } or
    // null when it does not fit.
    function shelf(list, cap) {
        var x = 0, y = 0, rowH = 0, count = 0, w = 0, pos = [], n, cw, ch;
        for (n = 0; n < list.length; n++) {
            cw = pages[list[n]].w * pages[list[n]].S;
            ch = pages[list[n]].h * pages[list[n]].S;
            if (count && (count === cap || x + PAGE_GAP + cw > CANVAS)) {
                y += rowH + PAGE_GAP; x = 0; rowH = 0; count = 0;
            }
            if (count) x += PAGE_GAP;
            pos.push([x, y]);
            x += cw;
            w = Math.max(w, x);
            rowH = Math.max(rowH, ch);
            count++;
        }
        var h = y + rowH;
        return (w <= CANVAS && h <= CANVAS) ? { w: w, h: h, pos: pos } : null;
    }

    function framesOnPage(n) {
        var r = [];
        for (var m = 0; m < frames.length; m++) if (frames[m].page === n) r.push(frames[m]);
        return r;
    }

    // ---------- building ----------

    // Place a PDF page scaled by S at its page position, embed it (Illustrator
    // converts it at its final size, masks included) and trim it to the frames.
    function placePdf(dstLayer, file, pageNo, page, pf, li) {
        var p, g, b;
        pdfOpts.pageToOpen = pageNo;
        p = dstLayer.placedItems.add();
        p.file = file;
        p.resize(S * 100, S * 100);
        b = p.geometricBounds;
        p.translate(page.px - b[0], page.py - b[1]);
        p.embed();
        g = dstLayer.pageItems[0];
        if (g.typename !== "GroupItem") { // a page holding a single object
            var o = owner(g, pf);
            if (o && o !== "open") o.items.push({ item: g, layer: li, op: 1 });
            else g.remove();
            return;
        }
        trim(g, pf, li, 1);
        if (g.clipped) unclip(g);
        if (g.pageItems.length === 0) g.remove();
    }

    // Keep each child of container c that belongs to a frame (recording it on
    // that frame), delete the rest. Groups that cross frame edges are opened.
    function trim(c, pf, li, op) {
        for (var k = c.pageItems.length - 1; k >= 0; k--) { // back -> front
            var it = c.pageItems[k];
            if (c.clipped && isClipPath(it)) continue;
            var o = owner(it, pf);
            if (o === "open") {
                trim(it, pf, li, op * it.opacity / 100);
                if (it.clipped) unclip(it);
                if (it.pageItems.length === 0) it.remove();
            } else if (o) {
                o.items.push({ item: it, layer: li, op: op });
            } else {
                it.remove();
            }
        }
    }

    // Which frame an item belongs to: the frame that holds it entirely, else
    // "open" for a group spread over several frames, else the frame holding at
    // least half of it. null = none (deleted). A clip group is measured by its
    // mask: Illustrator's bounds include the art the mask hides.
    function owner(it, pf) {
        var b, n, fr, best = null, bestArea = 0, spans = 0, a, area, tol = EDGE_TOL * S;
        try { b = it.visibleBounds; } catch (e) { return null; }
        if (it.typename === "GroupItem" && it.clipped) {
            for (n = 0; n < it.pageItems.length; n++) {
                if (isClipPath(it.pageItems[n])) {
                    try { b = it.pageItems[n].geometricBounds; } catch (e2) {}
                    break;
                }
            }
        }
        for (n = 0; n < pf.length; n++) {
            fr = pf[n].d;
            if (b[0] >= fr[0] - tol && b[2] <= fr[2] + tol && b[1] <= fr[1] + tol && b[3] >= fr[3] - tol) return pf[n];
            a = overlap(b, fr);
            if (a > 0) spans++;
            if (a > bestArea) { bestArea = a; best = pf[n]; }
        }
        if (!spans) return null;
        if (it.typename === "GroupItem" && it.pageItems.length && (!it.clipped || spans > 1)) return "open";
        area = (b[2] - b[0]) * (b[1] - b[3]);
        if (area < 1) { // a line or a point: use its centre
            var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
            for (n = 0; n < pf.length; n++) {
                fr = pf[n].d;
                if (cx >= fr[0] && cx <= fr[2] && cy <= fr[1] && cy >= fr[3]) return pf[n];
            }
            return null;
        }
        return bestArea >= INSIDE * area ? best : null;
    }

    // Turn a clip group into a plain group (its mask spanned several frames)
    function unclip(g) {
        var k, cp = null;
        for (k = 0; k < g.pageItems.length; k++) if (isClipPath(g.pageItems[k])) { cp = g.pageItems[k]; break; }
        // Illustrator will not unclip a group holding only the mask, or one whose
        // mask is a compound path; removing the mask is enough (nothing is clipped
        // any more, even though the group still reads as clipped)
        if (g.pageItems.length > 1) { try { g.clipped = false; } catch (e) {} }
        if (cp) cp.remove();
    }

    // An InDesign linked file, placed as a link in a clip group, scaled by S
    function placeLink(dstLayer, seg, page, pf, li) {
        var fb = seg.frame, ib = seg.image, x = page.px, y = page.py, placed = false;
        var fr = owner({ visibleBounds: [x + fb[1] * S, y - fb[0] * S, x + fb[3] * S, y - fb[2] * S], typename: "Link" }, pf);
        if (!fr) return;
        var f = new File(seg.file);
        if (!f.exists) { missing.push(seg.file); return; }
        var g = dstLayer.groupItems.add();
        g.name = seg.name;
        var p = g.placedItems.add();
        // Crop a placed PDF/AI the way InDesign does (logos are usually cropped
        // to their content, not to their artboard), or the size is off
        var boxes = { content: PDFBoxType.PDFBOUNDINGBOX, art: PDFBoxType.PDFARTBOX, crop: PDFBoxType.PDFCROPBOX,
            trim: PDFBoxType.PDFTRIMBOX, bleed: PDFBoxType.PDFBLEEDBOX, media: PDFBoxType.PDFMEDIABOX };
        if (seg.crop && boxes[seg.crop]) pdfOpts.pDFCropToBox = boxes[seg.crop];
        // A OneDrive online-only file "exists" but Illustrator cannot open it
        // until it is downloaded: reading it downloads it, then try again
        try { p.file = f; placed = true; } catch (e1) {}
        if (!placed) {
            readThrough(f);
            try { p.file = f; placed = true; } catch (e2) {}
        }
        pdfOpts.pDFCropToBox = PDFBoxType.PDFCROPBOX;
        if (!placed) { g.remove(); unplaced.push(seg.file); return; }
        p.width = (ib[3] - ib[1]) * S;
        p.height = (ib[2] - ib[0]) * S;
        p.position = [x + ib[1] * S, y - ib[0] * S];
        var clip = g.pathItems.rectangle(y - fb[0] * S, x + fb[1] * S, (fb[3] - fb[1]) * S, (fb[2] - fb[0]) * S);
        clip.clipping = true;
        g.clipped = true;
        if (seg.opacity !== undefined && seg.opacity < 100) g.opacity = seg.opacity;
        fr.items.push({ item: g, layer: li, op: 1 });
        linkCount++;
    }

    // One document per frame. The art is duplicated without being moved (moving
    // would break its opacity masks); the artboard is put where it lands.
    function saveFrame(fr) {
        var doc = app.documents.add(DocumentColorSpace.RGB, fr.abW, fr.abH, 1);
        var lyr = makeLayers(doc), dx = null, dy = null;
        for (var m = 0; m < fr.items.length; m++) { // bottom -> top
            var rec = fr.items[m];
            var dup = rec.item.duplicate(lyr[rec.layer], ElementPlacement.PLACEATBEGINNING);
            if (rec.op < 1) dup.opacity = dup.opacity * rec.op;
            if (dx === null) {
                var a = rec.item.position, b = dup.position;
                dx = b[0] - a[0]; dy = b[1] - a[1];
            }
        }
        if (dx !== null) doc.artboards[0].artboardRect = [fr.ab[0] + dx, fr.ab[1] + dy, fr.ab[2] + dx, fr.ab[3] + dy];
        doc.artboards[0].name = fr.name;
        finishLayers(doc, lyr);
        var opts = new IllustratorSaveOptions();
        opts.pdfCompatible = true;
        doc.saveAs(new File(outFolder.fsName + "/" + fr.name.replace(/ /, "_") + ".ai"), opts);
        doc.close(SaveOptions.DONOTSAVECHANGES);
    }

    // Layers in the same order as layerInfo (top -> bottom)
    function makeLayers(doc) {
        var lyr = [], n;
        doc.layers[0].name = layerInfo[layerInfo.length - 1].name;
        lyr[layerInfo.length - 1] = doc.layers[0];
        for (n = layerInfo.length - 2; n >= 0; n--) {
            lyr[n] = doc.layers.add();
            lyr[n].name = layerInfo[n].name;
        }
        return lyr;
    }

    // Remove empty layers, then restore the source visibility / lock state
    function finishLayers(doc, lyr) {
        for (var n = 0; n < lyr.length; n++) {
            if (lyr[n].pageItems.length === 0 && lyr[n].layers.length === 0 && doc.layers.length > 1) {
                lyr[n].remove();
                continue;
            }
            lyr[n].visible = layerInfo[n].visible;
            lyr[n].locked = layerInfo[n].locked;
        }
    }

    // ---------- helpers ----------

    // Read a whole file (forces OneDrive to download an online-only file)
    function readThrough(f) {
        try {
            f.encoding = "BINARY";
            if (f.open("r")) {
                while (!f.eof) f.read(1048576);
                f.close();
            }
        } catch (e) { try { f.close(); } catch (e2) {} }
    }

    function isClipPath(p) {
        try {
            if (p.typename === "PathItem") return p.clipping;
            if (p.typename === "CompoundPathItem") return p.pathItems.length > 0 && p.pathItems[0].clipping;
        } catch (e) {}
        return false;
    }

    // [left, top, right, bottom] (Y up) of a candidate in page coordinates (Y down)
    function box(c) { return [c.x, -c.y, c.x + c.w, -(c.y + c.h)]; }

    // Area of the intersection of two [left, top, right, bottom] boxes (Y up)
    function overlap(a, b) {
        var w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
        var h = Math.min(a[1], b[1]) - Math.max(a[3], b[3]);
        return w > 0 && h > 0 ? w * h : 0;
    }

    function median(v) {
        v.sort(function (a, b) { return a - b; });
        return v[Math.floor(v.length / 2)];
    }

    function pad2(n) { return n < 10 ? "0" + n : String(n); }

    function fmt(v) { return String(Math.round(v * 10) / 10); }

    function findDoc(file) {
        var want = file.fsName.toLowerCase();
        for (var n = 0; n < app.documents.length; n++) {
            var d = app.documents[n];
            try { if (d.fullName.fsName.toLowerCase() === want) return d; } catch (e) {}
        }
        return null;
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

    // Ask which pages hold the storyboard and what to save. Returns { pages,
    // combined, separate } or false when cancelled.
    function askOptions(file) {
        var text = "", useAll = true, wantCombined = true, wantSeparate = true;
        while (true) {
            var dlg = new Window("dialog", "Storyboard to frames");
            dlg.alignChildren = "fill";
            dlg.add("statictext", undefined, file.displayName + (pdfPages ? "  (" + pdfPages + " pages)" : ""));
            var pnl = dlg.add("panel", undefined, "Storyboard pages");
            pnl.alignChildren = "left";
            pnl.margins = 15;
            // Radio buttons only exclude each other in the same container
            var rAll = pnl.add("radiobutton", undefined, "All pages");
            var grp = pnl.add("group");
            var rSome = grp.add("radiobutton", undefined, "Pages:");
            var txt = grp.add("edittext", undefined, text);
            txt.characters = 22;
            pnl.add("statictext", undefined, "e.g.  3, 4   or   3-4   or   3 to 4");
            rAll.value = useAll;
            rSome.value = !useAll;
            rAll.onClick = function () { rAll.value = true; rSome.value = false; };
            rSome.onClick = function () { rSome.value = true; rAll.value = false; txt.active = true; };
            txt.onChanging = function () { if (txt.text !== "") { rSome.value = true; rAll.value = false; } };

            var outPnl = dlg.add("panel", undefined, "Save as");
            outPnl.alignChildren = "left";
            outPnl.margins = 15;
            var cCombined = outPnl.add("checkbox", undefined, "One .ai with all frames as artboards");
            var cSeparate = outPnl.add("checkbox", undefined, "One .ai per frame (in a \"_frames\" folder)");
            cCombined.value = wantCombined;
            cSeparate.value = wantSeparate;

            var btns = dlg.add("group");
            btns.alignment = "right";
            btns.add("button", undefined, "Cancel", { name: "cancel" });
            btns.add("button", undefined, "OK", { name: "ok" });
            if (!useAll) txt.active = true;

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

    // "3, 4", "3-4", "3 to 4" -> [3, 4] sorted, no duplicates
    function parsePages(s) {
        s = s.replace(/[–—]/g, "-").replace(/\s+to\s+/gi, "-").replace(/\s*-\s*/g, "-");
        var parts = s.split(/[\s,;]+/), seen = {}, list = [];
        for (var n = 0; n < parts.length; n++) {
            if (parts[n] === "") continue;
            var m = /^(\d+)(?:-(\d+))?$/.exec(parts[n]);
            if (!m) throw new Error("Cannot read \"" + parts[n] + "\".\nUse page numbers and ranges, e.g. 3, 4 or 3-4.");
            var a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
            if (a > b) { var t = a; a = b; b = t; }
            if (a < 1) throw new Error("Page numbers start at 1.");
            for (var p = a; p <= b; p++) if (!seen[p]) { seen[p] = true; list.push(p); }
        }
        if (!list.length) throw new Error("Enter at least one page number.");
        list.sort(function (x, y) { return x - y; });
        return list;
    }

    // [1, 2, 3, 5] -> "1-3_5" (with dash "-" and sep "_")
    function rangesText(list, dash, sep) {
        var o = [], start = list[0];
        for (var n = 1; n <= list.length; n++) {
            if (n < list.length && list[n] === list[n - 1] + 1) continue;
            o.push(start === list[n - 1] ? String(start) : start + dash + list[n - 1]);
            start = list[n];
        }
        return o.join(sep);
    }

    function cleanup() {
        var tmp = Folder.temp.getFiles("stb2ai_" + stamp + "*");
        for (var n = 0; n < tmp.length; n++) try { tmp[n].remove(); } catch (e) {}
    }
})();
