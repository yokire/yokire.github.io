/*
    «СТОЛЕТИЯ» — ЭКРАН ИГРЫ

    Карта, панели и кнопки. Правила игры лежат в centuries-engine.js.
    Сохранение: localStorage, ключ centuriesSave (только в этом браузере).

    Управление картой:
    - мышка: тянуть, чтобы двигать; колесо, чтобы приближать;
    - палец: тянуть одним пальцем, приближать двумя;
    - нажатие на провинцию показывает её справа (на телефоне снизу).
*/

(function () {
    "use strict";

    const C = window.Centuries;
    const SAVE_KEY = "centuriesSave";

    const $ = function (id) { return document.getElementById(id); };
    const els = {
        game: $("game"),
        hud: $("hud"),
        hudFlag: $("hudFlag"),
        hudName: $("hudName"),
        hudYear: $("hudYear"),
        hudGold: $("hudGold"),
        hudArmy: $("hudArmy"),
        hudMan: $("hudMan"),
        hudStab: $("hudStab"),
        next: $("nextTurn"),
        menuButton: $("gameMenuButton"),
        mapWrap: $("mapWrap"),
        canvas: $("mapCanvas"),
        hint: $("mapHint"),
        side: $("side"),
        sideTitle: $("sideTitle"),
        sideBody: $("sideBody"),
        sideClose: $("sideClose"),
        overlay: $("overlay"),
        dialog: $("dialog"),
        toast: $("toast")
    };

    let G = null;
    let mode = "none"; // none | pick | play
    let selected = -1;
    let moveFrom = -1;
    let moveTargets = [];
    let sidePanel = null;
    let pickNation = -1;

    const view = { s: 1, tx: 0, ty: 0 };
    const ctx = els.canvas.getContext("2d");
    let mapCanvas = null;
    let hlCanvas = null;
    let baseRGB = null;
    let nationLabels = [];

    /* =====================================================
       МЕЛОЧИ
       ===================================================== */

    function esc(text) {
        return String(text).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function hexRgb(hex) {
        const v = parseInt(hex.slice(1), 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    function fmt(n) {
        const r = Math.round(n);
        return String(r).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    }

    function signed(n) {
        const r = Math.round(n * 10) / 10;
        return (r >= 0 ? "+" : "−") + Math.abs(r);
    }

    let toastTimer = 0;
    function toast(text) {
        els.toast.textContent = text;
        els.toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            els.toast.hidden = true;
        }, 2600);
    }

    function nation(id) {
        return G.nations[id];
    }

    function me() {
        return G.nations[G.player];
    }

    function flag(id) {
        const color = id >= 0 ? nation(id).color : "#c9bc94";
        return '<span class="g-dot" style="background:' + color + '"></span>';
    }

    function nameOf(id) {
        return id >= 0 ? nation(id).name : "Вольные земли";
    }

    /* =====================================================
       СОХРАНЕНИЕ
       ===================================================== */

    let saveTimer = 0;
    function save() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () {
            if (!G || mode !== "play") {
                return;
            }
            try {
                localStorage.setItem(SAVE_KEY, C.serialize(G));
            } catch (e) {
                toast("Не получилось сохранить игру в браузере.");
            }
        }, 300);
    }

    function hasSave() {
        try {
            return Boolean(localStorage.getItem(SAVE_KEY));
        } catch (e) {
            return false;
        }
    }

    function loadSave() {
        try {
            const text = localStorage.getItem(SAVE_KEY);
            return text ? C.deserialize(text) : null;
        } catch (e) {
            return null;
        }
    }

    /* =====================================================
       КАРТА: РИСОВАНИЕ
       ===================================================== */

    const TERRAIN_RGB = {
        plains: [222, 212, 166],
        forest: [178, 196, 142],
        hills: [205, 186, 140],
        mountains: [176, 168, 152]
    };

    // Рельеф и море считаем один раз для нового мира
    function prepareBase() {
        const geo = G.geo;
        const W = geo.W;
        const H = geo.H;
        const N = W * H;
        baseRGB = new Uint8ClampedArray(N * 3);
        mapCanvas = document.createElement("canvas");
        mapCanvas.width = W;
        mapCanvas.height = H;
        hlCanvas = document.createElement("canvas");
        hlCanvas.width = W;
        hlCanvas.height = H;
        for (let i = 0; i < N; i++) {
            const e = geo.elev[i] - geo.thr;
            let r;
            let g;
            let b;
            if (geo.land[i]) {
                const t = TERRAIN_RGB[G.provinces[geo.provOf[i]].terrain];
                const shade = Math.max(-0.12, Math.min(0.12, (0.25 - e) * 0.25));
                r = t[0] * (1 + shade);
                g = t[1] * (1 + shade);
                b = t[2] * (1 + shade);
            } else {
                const d = Math.max(0, Math.min(1, -e / 0.3));
                r = 118 - 38 * d;
                g = 170 - 36 * d;
                b = 196 - 24 * d;
            }
            baseRGB[i * 3] = r;
            baseRGB[i * 3 + 1] = g;
            baseRGB[i * 3 + 2] = b;
        }
    }

    // Цвета стран, границы, берега
    function paintMap() {
        const geo = G.geo;
        const W = geo.W;
        const H = geo.H;
        const N = W * H;
        const P = G.provinces;
        const mctx = mapCanvas.getContext("2d");
        const img = mctx.createImageData(W, H);
        const d = img.data;
        const owner = new Int32Array(P.length);
        const colors = G.nations.map(function (n) { return hexRgb(n.color); });
        P.forEach(function (p) {
            owner[p.id] = p.owner;
        });
        const provOf = geo.provOf;
        for (let i = 0; i < N; i++) {
            let r = baseRGB[i * 3];
            let g = baseRGB[i * 3 + 1];
            let b = baseRGB[i * 3 + 2];
            const p = provOf[i];
            const x = i % W;
            const y = (i - x) / W;
            if (p >= 0) {
                const o = owner[p];
                if (o >= 0) {
                    const c = colors[o];
                    r = r * 0.42 + c[0] * 0.58;
                    g = g * 0.42 + c[1] * 0.58;
                    b = b * 0.42 + c[2] * 0.58;
                }
                // Границы: соседние клетки другой провинции
                let edge = 0;
                const nbs = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
                for (let k = 0; k < 4; k++) {
                    const q = nbs[k];
                    if (q < 0) {
                        continue;
                    }
                    const pq = provOf[q];
                    if (pq < 0) {
                        edge = Math.max(edge, 3);
                    } else if (pq !== p) {
                        edge = Math.max(edge, owner[pq] !== o ? 2 : 1);
                    }
                }
                if (edge === 3) {
                    r *= 0.5;
                    g *= 0.45;
                    b *= 0.38;
                } else if (edge === 2) {
                    r *= 0.42;
                    g *= 0.42;
                    b *= 0.45;
                } else if (edge === 1) {
                    r *= 0.82;
                    g *= 0.82;
                    b *= 0.82;
                }
            } else {
                // Мелководье у берега светлее
                const near = (x > 1 && provOf[i - 2] >= 0) || (x < W - 2 && provOf[i + 2] >= 0) ||
                    (y > 1 && provOf[i - 2 * W] >= 0) || (y < H - 2 && provOf[i + 2 * W] >= 0);
                if (near) {
                    r += 18;
                    g += 16;
                    b += 10;
                }
            }
            const j = i * 4;
            d[j] = r;
            d[j + 1] = g;
            d[j + 2] = b;
            d[j + 3] = 255;
        }
        mctx.putImageData(img, 0, 0);
        computeNationLabels();
    }

    function computeNationLabels() {
        const sums = {};
        G.provinces.forEach(function (p) {
            if (p.owner < 0) {
                return;
            }
            const s = sums[p.owner] || (sums[p.owner] = { x: 0, y: 0, w: 0, list: [] });
            s.x += p.x * p.cells;
            s.y += p.y * p.cells;
            s.w += p.cells;
            s.list.push(p);
        });
        nationLabels = Object.keys(sums).map(function (id) {
            const s = sums[id];
            let x = s.x / s.w;
            let y = s.y / s.w;
            // Если центр вне страны, берём её самую большую провинцию
            const geo = G.geo;
            const ci = Math.round(y) * geo.W + Math.round(x);
            const pc = geo.provOf[ci];
            if (pc < 0 || G.provinces[pc].owner !== Number(id)) {
                const big = s.list.sort(function (a, b) { return b.cells - a.cells; })[0];
                x = big.x;
                y = big.y - 8;
            }
            return { id: Number(id), x: x, y: y, size: Math.max(9, Math.min(34, Math.sqrt(s.w) * 0.12)) };
        });
    }

    // Подсветка выбранной провинции и мест, куда можно пойти
    function paintHighlight() {
        const geo = G.geo;
        const W = geo.W;
        const hctx = hlCanvas.getContext("2d");
        const img = hctx.createImageData(W, geo.H);
        const d = img.data;
        function fill(pid, rgb, a) {
            for (let j = geo.offsets[pid]; j < geo.offsets[pid + 1]; j++) {
                const k = geo.cellList[j] * 4;
                d[k] = rgb[0];
                d[k + 1] = rgb[1];
                d[k + 2] = rgb[2];
                d[k + 3] = a;
            }
        }
        if (mode === "pick" && pickNation >= 0) {
            G.provinces.forEach(function (p) {
                if (p.owner === pickNation) {
                    fill(p.id, [255, 255, 255], 90);
                }
            });
        }
        moveTargets.forEach(function (t) {
            const rgb = t.kind === "move" ? [80, 200, 120] : t.kind === "attack" ? [230, 70, 70] : [150, 150, 150];
            fill(t.to, rgb, t.kind.indexOf("blocked") === 0 ? 50 : 120);
        });
        if (selected >= 0) {
            fill(selected, [255, 255, 255], 110);
        }
        hctx.putImageData(img, 0, 0);
        draw();
    }

    let drawQueued = false;
    function draw() {
        if (drawQueued) {
            return;
        }
        drawQueued = true;
        requestAnimationFrame(function () {
            drawQueued = false;
            drawNow();
        });
    }

    function drawNow() {
        if (!G || !mapCanvas) {
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        const cw = els.canvas.width / dpr;
        const ch = els.canvas.height / dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#5086ac";
        ctx.fillRect(0, 0, cw, ch);

        ctx.save();
        ctx.translate(view.tx, view.ty);
        ctx.scale(view.s, view.s);
        ctx.imageSmoothingEnabled = view.s < 3;
        ctx.drawImage(mapCanvas, 0, 0);
        ctx.drawImage(hlCanvas, 0, 0);

        // Морские пути из выбранной провинции
        if (moveFrom >= 0) {
            const a = G.provinces[moveFrom];
            ctx.setLineDash([4 / view.s * 2, 4 / view.s * 2]);
            ctx.lineWidth = 2 / view.s;
            moveTargets.forEach(function (t) {
                if (!t.sea) {
                    return;
                }
                const b = G.provinces[t.to];
                ctx.strokeStyle = t.kind === "attack" ? "rgba(200,40,40,0.9)" : "rgba(20,60,140,0.85)";
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - 18, b.x, b.y);
                ctx.stroke();
            });
            ctx.setLineDash([]);
        }
        ctx.restore();

        // Названия стран
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        nationLabels.forEach(function (l) {
            const n = nation(l.id);
            if (!n || !n.alive) {
                return;
            }
            const size = l.size * view.s;
            if (size < 9) {
                return;
            }
            const sx = l.x * view.s + view.tx;
            const sy = l.y * view.s + view.ty;
            ctx.font = "700 " + Math.min(size, 46) + "px Georgia, 'Times New Roman', serif";
            ctx.lineWidth = Math.max(2, size / 7);
            ctx.strokeStyle = "rgba(255,250,235,0.55)";
            ctx.fillStyle = "rgba(40,30,20,0.72)";
            const text = n.base.toUpperCase().split("").join(" ");
            ctx.strokeText(text, sx, sy);
            ctx.fillText(text, sx, sy);
        });

        // Войска в провинциях
        const showAll = view.s >= 0.95;
        ctx.font = "700 11px Inter, Arial, sans-serif";
        G.provinces.forEach(function (p) {
            if (p.army <= 0) {
                return;
            }
            const mine = G.player >= 0 && p.owner === G.player;
            const enemy = G.player >= 0 && p.owner >= 0 && C.atWar(G, G.player, p.owner);
            if (!showAll && !mine && !enemy && p.id !== selected) {
                return;
            }
            const sx = p.x * view.s + view.tx;
            const sy = p.y * view.s + view.ty;
            if (sx < -30 || sy < -30 || sx > cw + 30 || sy > ch + 30) {
                return;
            }
            const isCap = p.owner >= 0 && nation(p.owner).capital === p.id;
            const label = (isCap ? "★ " : "") + p.army;
            const w = ctx.measureText(label).width + 10;
            ctx.fillStyle = p.owner >= 0 ? nation(p.owner).color : "#8b7d5a";
            roundRect(sx - w / 2 - 1.5, sy - 9.5, w + 3, 19, 6);
            ctx.fill();
            ctx.fillStyle = mine ? "#ffffff" : "rgba(255,255,255,0.92)";
            roundRect(sx - w / 2, sy - 8, w, 16, 5);
            ctx.fill();
            ctx.fillStyle = "#1d1a14";
            ctx.fillText(label, sx, sy + 0.5);
        });
    }

    function roundRect(x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    /* =====================================================
       КАРТА: ДВИЖЕНИЕ И ПРИБЛИЖЕНИЕ
       ===================================================== */

    function resizeCanvas() {
        const rect = els.mapWrap.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        els.canvas.width = Math.max(1, Math.round(rect.width * dpr));
        els.canvas.height = Math.max(1, Math.round(rect.height * dpr));
        els.canvas.style.width = rect.width + "px";
        els.canvas.style.height = rect.height + "px";
        clampView();
        draw();
    }

    function fitView() {
        if (!G) {
            return;
        }
        const rect = els.mapWrap.getBoundingClientRect();
        const s = Math.min(rect.width / G.geo.W, rect.height / G.geo.H);
        view.s = s;
        view.tx = (rect.width - G.geo.W * s) / 2;
        view.ty = (rect.height - G.geo.H * s) / 2;
        draw();
    }

    function minScale() {
        const rect = els.mapWrap.getBoundingClientRect();
        return Math.min(rect.width / G.geo.W, rect.height / G.geo.H) * 0.8;
    }

    function clampView() {
        if (!G) {
            return;
        }
        const rect = els.mapWrap.getBoundingClientRect();
        view.s = Math.max(minScale(), Math.min(8, view.s));
        const w = G.geo.W * view.s;
        const h = G.geo.H * view.s;
        const pad = 80;
        view.tx = Math.min(rect.width - pad, Math.max(pad - w, view.tx));
        view.ty = Math.min(rect.height - pad, Math.max(pad - h, view.ty));
    }

    function zoomAt(factor, sx, sy) {
        const old = view.s;
        view.s = Math.max(minScale(), Math.min(8, view.s * factor));
        const k = view.s / old;
        view.tx = sx - (sx - view.tx) * k;
        view.ty = sy - (sy - view.ty) * k;
        clampView();
        draw();
    }

    function isPhone() {
        return els.mapWrap.getBoundingClientRect().width < 760;
    }

    // На телефоне карта крупнее: показываем свою страну, остальное можно подвинуть
    function startView(pid) {
        fitView();
        if (!isPhone()) {
            return;
        }
        const rect = els.mapWrap.getBoundingClientRect();
        view.s = Math.max(view.s, Math.min(rect.height / G.geo.H, view.s * 2.2));
        if (pid >= 0) {
            const p = G.provinces[pid];
            view.tx = rect.width / 2 - p.x * view.s;
            view.ty = rect.height / 2 - p.y * view.s;
        } else {
            view.tx = (rect.width - G.geo.W * view.s) / 2;
            view.ty = (rect.height - G.geo.H * view.s) / 2;
        }
        clampView();
        draw();
    }

    // Провинция должна быть видна: справа её может закрыть панель (она сужает карту),
    // а на телефоне панель снизу закрывает часть карты
    function keepVisible(pid) {
        const rect = els.mapWrap.getBoundingClientRect();
        let bottom = rect.height;
        if (isPhone() && !els.side.hidden) {
            bottom = els.side.getBoundingClientRect().top - rect.top;
        }
        const p = G.provinces[pid];
        const sy = p.y * view.s + view.ty;
        const sx = p.x * view.s + view.tx;
        if (sy < 30 || sy > bottom - 30 || sx < 20 || sx > rect.width - 20) {
            view.tx = rect.width / 2 - p.x * view.s;
            view.ty = Math.max(40, bottom / 2) - p.y * view.s;
            draw();
        }
    }

    function centerOn(pid) {
        const rect = els.mapWrap.getBoundingClientRect();
        const p = G.provinces[pid];
        if (view.s < 1.4) {
            view.s = Math.min(2, Math.max(1.4, view.s));
        }
        view.tx = rect.width / 2 - p.x * view.s;
        view.ty = rect.height / 2 - p.y * view.s;
        clampView();
        draw();
        keepVisible(pid);
    }

    function provinceAt(clientX, clientY) {
        const rect = els.canvas.getBoundingClientRect();
        const x = Math.floor((clientX - rect.left - view.tx) / view.s);
        const y = Math.floor((clientY - rect.top - view.ty) / view.s);
        if (x < 0 || y < 0 || x >= G.geo.W || y >= G.geo.H) {
            return { prov: -1, sea: -1 };
        }
        const i = y * G.geo.W + x;
        return { prov: G.geo.provOf[i], sea: G.geo.seaOf[i] };
    }

    const pointers = new Map();
    let dragMoved = false;
    let pinchDist = 0;
    let downAt = null;

    els.canvas.addEventListener("pointerdown", function (e) {
        els.canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) {
            dragMoved = false;
            downAt = { x: e.clientX, y: e.clientY };
        } else if (pointers.size === 2) {
            const pts = Array.from(pointers.values());
            pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            dragMoved = true;
        }
    });

    els.canvas.addEventListener("pointermove", function (e) {
        const prev = pointers.get(e.pointerId);
        if (!prev || !G) {
            return;
        }
        const cur = { x: e.clientX, y: e.clientY };
        pointers.set(e.pointerId, cur);
        if (pointers.size === 1) {
            if (downAt && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) > 6) {
                dragMoved = true;
            }
            if (dragMoved) {
                view.tx += cur.x - prev.x;
                view.ty += cur.y - prev.y;
                clampView();
                draw();
            }
        } else if (pointers.size === 2) {
            const pts = Array.from(pointers.values());
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            const rect = els.canvas.getBoundingClientRect();
            const mx = (pts[0].x + pts[1].x) / 2 - rect.left;
            const my = (pts[0].y + pts[1].y) / 2 - rect.top;
            if (pinchDist > 0) {
                zoomAt(dist / pinchDist, mx, my);
            }
            pinchDist = dist;
        }
    });

    function endPointer(e) {
        if (!pointers.has(e.pointerId)) {
            return;
        }
        pointers.delete(e.pointerId);
        if (pointers.size === 0) {
            if (!dragMoved && G && e.type === "pointerup") {
                onMapClick(e.clientX, e.clientY);
            }
            pinchDist = 0;
            downAt = null;
        }
    }

    els.canvas.addEventListener("pointerup", endPointer);
    els.canvas.addEventListener("pointercancel", endPointer);

    els.canvas.addEventListener("wheel", function (e) {
        if (!G) {
            return;
        }
        e.preventDefault();
        const rect = els.canvas.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    $("zoomIn").addEventListener("click", function () {
        const r = els.canvas.getBoundingClientRect();
        zoomAt(1.3, r.width / 2, r.height / 2);
    });
    $("zoomOut").addEventListener("click", function () {
        const r = els.canvas.getBoundingClientRect();
        zoomAt(1 / 1.3, r.width / 2, r.height / 2);
    });
    $("zoomFit").addEventListener("click", fitView);

    window.addEventListener("resize", function () {
        resizeCanvas();
    });

    /* =====================================================
       НАЖАТИЕ НА КАРТУ
       ===================================================== */

    function onMapClick(cx, cy) {
        const hit = provinceAt(cx, cy);
        if (mode === "pick") {
            if (hit.prov >= 0 && G.provinces[hit.prov].owner >= 0) {
                pickNation = G.provinces[hit.prov].owner;
                showPickPanel();
            } else {
                pickNation = -1;
                showPickPanel();
            }
            paintHighlight();
            return;
        }
        if (mode !== "play") {
            return;
        }
        if (moveFrom >= 0) {
            const t = moveTargets.filter(function (o) { return o.to === hit.prov; })[0];
            if (t && (t.kind === "move" || t.kind === "attack")) {
                showMoveDialog(moveFrom, t);
                return;
            }
            if (t && t.kind.indexOf("blocked") === 0) {
                toast("С " + nameOf(G.provinces[t.to].owner) + " нет войны. Объявить её можно в дипломатии.");
                return;
            }
            cancelMove();
        }
        if (hit.prov >= 0) {
            selectProvince(hit.prov);
        } else if (hit.sea >= 0) {
            selected = -1;
            paintHighlight();
            openSide("sea", G.seas[hit.sea].name, renderSea(hit.sea));
        } else {
            selected = -1;
            paintHighlight();
        }
    }

    function selectProvince(pid) {
        selected = pid;
        moveFrom = -1;
        moveTargets = [];
        els.hint.hidden = true;
        paintHighlight();
        showProvince(pid);
    }

    function cancelMove() {
        moveFrom = -1;
        moveTargets = [];
        els.hint.hidden = true;
        paintHighlight();
    }

    /* =====================================================
       БОКОВАЯ ПАНЕЛЬ
       ===================================================== */

    function openSide(kind, title, html) {
        const sameView = sidePanel === kind && els.sideTitle.textContent === title;
        const keepScroll = sameView ? els.sideBody.scrollTop : 0;
        sidePanel = kind;
        els.sideTitle.textContent = title;
        els.sideBody.innerHTML = html;
        els.side.hidden = false;
        els.sideBody.scrollTop = keepScroll;
        els.game.classList.add("side-open");
        document.querySelectorAll("[data-panel]").forEach(function (b) {
            b.classList.toggle("active", b.getAttribute("data-panel") === kind);
        });
        resizeCanvas();
    }

    function closeSide() {
        sidePanel = null;
        els.side.hidden = true;
        els.game.classList.remove("side-open");
        document.querySelectorAll("[data-panel]").forEach(function (b) {
            b.classList.remove("active");
        });
        if (mode === "play") {
            selected = -1;
            cancelMove();
        }
        resizeCanvas();
    }

    els.sideClose.addEventListener("click", closeSide);

    els.sideBody.addEventListener("click", function (e) {
        const b = e.target.closest("[data-act]");
        if (!b || b.disabled) {
            return;
        }
        handleAction(b.getAttribute("data-act"), b.getAttribute("data-arg"));
    });

    function row(label, value) {
        return '<div class="g-row"><span>' + esc(label) + "</span><b>" + value + "</b></div>";
    }

    function relText(r) {
        const tone = r >= 50 ? "good" : r >= 10 ? "ok" : r > -30 ? "warn" : "bad";
        return '<span class="g-rel ' + tone + '">' + (r > 0 ? "+" : "") + r + "</span>";
    }

    function statusChips(a, b) {
        const chips = [];
        if (C.atWar(G, a, b)) {
            chips.push('<span class="g-chip bad">Война</span>');
        }
        if (C.allied(G, a, b)) {
            chips.push('<span class="g-chip good">Союз</span>');
        }
        if (C.napUntil(G, a, b) > G.turn) {
            chips.push('<span class="g-chip">Пакт до ' + (G.startYear + C.napUntil(G, a, b)) + "</span>");
        }
        if (C.truceUntil(G, a, b) > G.turn) {
            chips.push('<span class="g-chip">Перемирие до ' + (G.startYear + C.truceUntil(G, a, b)) + "</span>");
        }
        return chips.join(" ");
    }

    function renderSea(z) {
        const s = G.seas[z];
        const coast = s.coast.map(function (p) { return G.provinces[p].name; });
        return '<p class="g-note">Море не дорога: войско можно перевезти только с берега на берег, это стоит золота, ' +
            'а высадка слабее обычной атаки.</p>' +
            row("Берега", coast.length ? esc(coast.slice(0, 8).join(", ")) + (coast.length > 8 ? "…" : "") : "нет");
    }

    function showProvince(pid) {
        const p = G.provinces[pid];
        const T = C.TERRAIN[p.terrain];
        const owner = p.owner;
        const mine = owner === G.player;
        let html = "";
        html += '<div class="g-owner">' + flag(owner) + '<span>' + esc(nameOf(owner)) + "</span>" +
            (owner >= 0 && nation(owner).capital === pid ? '<span class="g-chip">Столица</span>' : "") + "</div>";
        html += row("Рельеф", esc(T.name) + (T.def ? " (защита +" + Math.round(T.def * 100) + "%)" : ""));
        html += row("Развитие", p.dev + " из 6");
        html += row("Крепость", p.fort ? p.fort + " из 3" : "нет");
        html += row("Войско", fmt(p.army) + (mine && p.ready !== p.army ? " (готовы к походу: " + p.ready + ")" : ""));
        html += row("Выход к морю", p.coastal ? "есть" : "нет");

        if (mine) {
            const n = me();
            const rc = C.recruitCost(G, G.player);
            const dc = C.developCost(G, G.player, p);
            const fc = C.fortCost(p);
            html += '<div class="g-actions">';
            html += '<button class="g-btn g-primary" data-act="move" data-arg="' + pid + '"' + (p.ready > 0 ? "" : " disabled") + ">Двинуть войско</button>";
            html += '<button class="g-btn" data-act="recruit" data-arg="' + pid + '"' + (n.gold >= rc && n.manpower >= 1 ? "" : " disabled") + ">Нанять 5 воинов · " + (5 * rc) + " золота</button>";
            html += '<button class="g-btn" data-act="develop" data-arg="' + pid + '"' + (p.dev < 6 && n.gold >= dc ? "" : " disabled") + ">Развить · " + dc + " золота</button>";
            html += '<button class="g-btn" data-act="fortify" data-arg="' + pid + '"' + (p.fort < 3 && n.gold >= fc ? "" : " disabled") + ">Укрепить · " + fc + " золота</button>";
            html += "</div>";
            html += '<p class="g-note">Развитие даёт доход и людей для войска. Крепость помогает при обороне. ' +
                "Войско, которое уже ходило в этом году, снова готово в следующем.</p>";
        } else if (owner >= 0 && G.player >= 0) {
            html += row("Отношения с вами", relText(C.getRel(G, G.player, owner)));
            const chips = statusChips(G.player, owner);
            if (chips) {
                html += '<div class="g-chips">' + chips + "</div>";
            }
            html += '<div class="g-actions"><button class="g-btn" data-act="nation" data-arg="' + owner + '">Дипломатия: ' + esc(nation(owner).name) + "</button></div>";
        } else if (owner < 0) {
            html += '<p class="g-note">Вольные земли никому не принадлежат. Их можно занять войском без объявления войны, ' +
                "но местные ополченцы будут защищаться.</p>";
        }
        openSide("province", p.name, html);
        keepVisible(pid);
    }

    /* ---------- Поход войска ---------- */

    function startMove(pid) {
        const p = G.provinces[pid];
        if (p.ready <= 0) {
            toast("Воины здесь уже ходили в этом году.");
            return;
        }
        moveFrom = pid;
        selected = pid;
        moveTargets = C.moveOptions(G, pid);
        els.hint.innerHTML = "Куда идти? <b class='g-c-move'>Зелёным</b> свои земли, <b class='g-c-attack'>красным</b> враги и вольные земли, пунктир: путь морем. " +
            "<button class='g-btn' id='cancelMoveBtn'>Отмена</button>";
        els.hint.hidden = false;
        $("cancelMoveBtn").addEventListener("click", function () {
            cancelMove();
            showProvince(pid);
        });
        paintHighlight();
    }

    function showMoveDialog(from, opt) {
        const a = G.provinces[from];
        const t = G.provinces[opt.to];
        const attack = opt.kind === "attack";
        const max = a.ready;
        const def = attack ? Math.max(1, Math.ceil(C.defenseOf(G, t))) : 0;
        let start = attack ? Math.max(1, max - (max > 2 ? 1 : 0)) : max;
        let html = "";
        html += "<h3>" + (attack ? "Атака: " : "Поход: ") + esc(a.name) + " → " + esc(t.name) + "</h3>";
        if (attack) {
            html += row("Защитники", fmt(t.army) + " (" + esc(nameOf(t.owner)) + ")");
            html += row("Их сила с рельефом и крепостью", fmt(def));
        }
        if (opt.sea) {
            html += '<p class="g-note">Путь морем: перевозка стоит золота, а высадка на 30% слабее.</p>';
        }
        html += '<label class="g-range-label">Сколько воинов: <b id="mvCount">' + start + '</b> из ' + max + '</label>';
        html += '<input class="g-range" type="range" id="mvRange" min="1" max="' + max + '" value="' + start + '">';
        html += '<div class="g-row" id="mvOdds"></div>';
        html += '<div class="g-row" id="mvCost"></div>';
        html += '<div class="g-dialog-buttons"><button class="g-btn" id="mvCancel">Отмена</button>' +
            '<button class="g-btn g-primary" id="mvGo">' + (attack ? "Атаковать" : "Перейти") + "</button></div>";
        openDialog(html);
        const range = $("mvRange");
        function upd() {
            const k = Number(range.value);
            $("mvCount").textContent = k;
            if (attack) {
                const o = C.oddsLabel(C.attackOdds(G, from, opt.to, k, opt.sea));
                $("mvOdds").innerHTML = "<span>Шансы</span><b class='g-odds " + o.tone + "'>" + o.text + "</b>";
            } else {
                $("mvOdds").innerHTML = "";
            }
            if (opt.sea) {
                const c = C.seaCost(k, opt.cost);
                $("mvCost").innerHTML = "<span>Перевозка</span><b>" + c + " золота</b>";
                $("mvGo").disabled = me().gold < c;
            } else {
                $("mvCost").innerHTML = "";
            }
        }
        range.addEventListener("input", upd);
        upd();
        $("mvCancel").addEventListener("click", closeDialog);
        $("mvGo").addEventListener("click", function () {
            const res = C.moveArmy(G, from, opt.to, Number(range.value));
            closeDialog();
            if (!res.ok) {
                toast(res.why);
                return;
            }
            if (res.kind === "battle") {
                C.logBattle(G, res);
                if (res.won) {
                    toast("Победа! " + t.name + " теперь ваша. Потери: " + res.attLoss + ".");
                } else {
                    toast("Атака отбита. Вы потеряли " + res.attLoss + ", враг " + res.defLoss + ".");
                }
                paintMap();
            } else {
                toast("Войско перешло в " + t.name + ".");
            }
            afterAction();
            selectProvince(res.kind === "battle" && !res.won ? from : opt.to);
        });
    }

    function afterAction() {
        updateHud();
        save();
        draw();
        if (G.ended) {
            showEnd();
        }
    }

    /* ---------- Дипломатия ---------- */

    function renderDiplomacy() {
        const meId = G.player;
        const list = G.nations.filter(function (n) { return n.alive && n.id !== meId; }).map(function (n) {
            const prio = C.atWar(G, meId, n.id) ? 0 : C.allied(G, meId, n.id) ? 1 : C.areNeighbors(G, meId, n.id) ? 2 : 3;
            return { n: n, prio: prio, rel: C.getRel(G, meId, n.id) };
        }).sort(function (a, b) { return a.prio - b.prio || b.rel - a.rel; });
        const groups = ["Война", "Союзники", "Соседи", "Остальные"];
        let html = '<p class="g-note">Отношения от −100 до +100. Подарки и общие враги их улучшают, войны и захваты портят.</p>';
        let last = -1;
        list.forEach(function (it) {
            if (it.prio !== last) {
                html += '<div class="g-group">' + groups[it.prio] + "</div>";
                last = it.prio;
            }
            const n = it.n;
            html += '<button class="g-nation-row" data-act="nation" data-arg="' + n.id + '">' + flag(n.id) +
                '<span class="g-nr-name">' + esc(n.name) + '<small>' + C.ownedBy(G, n.id).length + " пров. · войско " + fmt(C.strength(G, n.id)) + "</small></span>" +
                relText(it.rel) + "</button>";
        });
        return html;
    }

    function renderNation(id) {
        const n = nation(id);
        const meId = G.player;
        const war = C.atWar(G, meId, id);
        const ally = C.allied(G, meId, id);
        let html = '<div class="g-owner">' + flag(id) + "<span>" + esc(n.name) + "</span></div>";
        html += row("Строй", esc(C.GOVS[n.gov].name));
        html += row("Провинции", C.ownedBy(G, id).length);
        html += row("Войско", fmt(C.strength(G, id)) + " (у вас " + fmt(C.strength(G, meId)) + ")");
        html += row("Порядок", Math.round(n.stability));
        html += row("Отношения с вами", relText(C.getRel(G, meId, id)));
        const chips = statusChips(meId, id);
        if (chips) {
            html += '<div class="g-chips">' + chips + "</div>";
        }
        const theirAllies = C.alliesOf(G, id).map(function (m) { return m.name; });
        const theirWars = C.enemiesOf(G, id).map(function (m) { return m.name; });
        html += row("Союзники", theirAllies.length ? esc(theirAllies.join(", ")) : "нет");
        html += row("Воюет с", theirWars.length ? esc(theirWars.join(", ")) : "ни с кем");
        if (war) {
            html += row("Ход войны", warText(C.warScore(G, meId, id)));
        }

        html += '<div class="g-actions">';
        html += '<button class="g-btn" data-act="gift" data-arg="' + id + '"' + (me().gold >= 25 ? "" : " disabled") + ">Подарок · 25 золота</button>";
        if (war) {
            html += '<button class="g-btn g-primary" data-act="peace" data-arg="' + id + '">Предложить мир</button>';
        } else {
            if (!ally) {
                html += '<button class="g-btn" data-act="alliance" data-arg="' + id + '">Предложить союз</button>';
                if (C.napUntil(G, meId, id) <= G.turn) {
                    html += '<button class="g-btn" data-act="nap" data-arg="' + id + '">Пакт о ненападении</button>';
                }
                html += '<button class="g-btn g-danger" data-act="war" data-arg="' + id + '">Объявить войну</button>';
            } else {
                html += '<button class="g-btn g-danger" data-act="breakAlliance" data-arg="' + id + '">Разорвать союз</button>';
            }
        }
        html += '<button class="g-btn" data-act="showNation" data-arg="' + id + '">Показать на карте</button>';
        html += "</div>";
        html += '<div class="g-answer" id="dipAnswer" hidden></div>';
        html += '<button class="g-btn g-back" data-act="diplomacy">← Все страны</button>';
        return html;
    }

    function warText(score) {
        if (score >= 25) {
            return '<span class="g-odds good">Вы побеждаете</span>';
        }
        if (score >= 5) {
            return '<span class="g-odds ok">Перевес у вас</span>';
        }
        if (score > -5) {
            return '<span class="g-odds warn">Равная</span>';
        }
        if (score > -25) {
            return '<span class="g-odds warn">Перевес у врага</span>';
        }
        return '<span class="g-odds bad">Вы проигрываете</span>';
    }

    function showAnswer(text, good) {
        const box = $("dipAnswer");
        if (box) {
            box.textContent = text;
            box.className = "g-answer " + (good ? "good" : "bad");
            box.hidden = false;
        } else {
            toast(text);
        }
    }

    function confirmWar(id) {
        const check = C.canDeclareWar(G, G.player, id);
        if (!check.ok) {
            toast(check.why);
            return;
        }
        const n = nation(id);
        const theirAllies = C.alliesOf(G, id).filter(function (m) { return !C.allied(G, m.id, G.player); }).map(function (m) { return m.name; });
        let html = "<h3>Объявить войну: " + esc(n.name) + "?</h3>";
        if (theirAllies.length) {
            html += "<p>На их стороне вступят союзники: " + esc(theirAllies.join(", ")) + ".</p>";
        }
        if (check.breaksTreaty) {
            html += '<p class="g-warn">У вас с ними договор. Если его нарушить, порядок в стране упадёт на 15, а все страны станут относиться к вам хуже.</p>';
        }
        html += "<p>Ваши союзники могут прийти на помощь, если хорошо к вам относятся.</p>";
        html += '<div class="g-dialog-buttons"><button class="g-btn" id="wCancel">Отмена</button>' +
            '<button class="g-btn g-danger" id="wGo">Объявить войну</button></div>';
        openDialog(html);
        $("wCancel").addEventListener("click", closeDialog);
        $("wGo").addEventListener("click", function () {
            const res = C.declareWar(G, G.player, id);
            closeDialog();
            if (res.ok) {
                toast("Война объявлена" + (res.joined && res.joined.length ? ". Вступили: " + res.joined.join(", ") : "") + ".");
                paintMap();
                afterAction();
                showPending();
            }
            openSide("nation", nation(id).name, renderNation(id));
        });
    }

    /* ---------- Держава ---------- */

    function renderRealm() {
        const n = me();
        const eco = C.economy(G, G.player);
        const rank = C.ranking(G);
        const pos = rank.findIndex(function (r) { return r.id === G.player; }) + 1;
        const years = G.year - G.startYear;
        let html = '<div class="g-owner">' + flag(G.player) + "<span>" + esc(n.name) + "</span></div>";
        html += row("Строй", esc(C.GOVS[n.gov].name) + " · " + esc(C.GOVS[n.gov].note));
        html += row("Столица", n.capital >= 0 ? esc(G.provinces[n.capital].name) : "нет");
        html += row("Провинции", C.ownedBy(G, G.player).length + " (развитие " + eco.dev + ")");
        html += row("Доход в год", "+" + eco.income + " золота");
        html += row("Содержание войска", "−" + eco.upkeep + " золота");
        html += row("Итого за год", signed(eco.net) + " золота");
        html += row("Люди для войска", "+" + eco.mpGain + " в год, не больше " + eco.mpCap);
        html += row("Место в мире", pos + " из " + rank.length + " (очки " + C.score(G, G.player) + ")");

        html += '<div class="g-group">Порядок: ' + Math.round(n.stability) + " из 100</div>";
        html += '<div class="g-bar"><span style="width:' + Math.round(n.stability) + '%"></span></div>';
        html += '<p class="g-note">Войны и слишком большая держава снижают порядок, мирные годы повышают. ' +
            "При порядке ниже 25 провинции могут восстать и отделиться. От порядка зависит и доход.</p>";

        html += '<div class="g-group">Курс страны</div>';
        html += '<div class="g-focus">';
        Object.keys(C.FOCUS).forEach(function (f) {
            const F = C.FOCUS[f];
            html += '<button class="g-focus-btn' + (n.focus === f ? " active" : "") + '" data-act="focus" data-arg="' + f + '"><b>' +
                esc(F.name) + "</b><small>" + esc(F.note) + "</small></button>";
        });
        html += "</div>";
        html += '<p class="g-note">Курс можно менять раз в 5 лет.</p>';

        html += '<div class="g-group">Столетие: прошло ' + years + " лет из 100</div>";
        html += '<div class="g-bar"><span style="width:' + Math.min(100, years) + '%"></span></div>';
        html += '<p class="g-note">Через сто лет подводятся итоги: место по очкам за земли, развитие, войско и казну. ' +
            "Можно и раньше: держава, у которой 60% всех земель, побеждает.</p>";
        return html;
    }

    /* ---------- Летопись ---------- */

    let chronicleMine = false;

    function renderChronicle() {
        const list = G.log.filter(function (l) {
            return !chronicleMine || (l.about || []).indexOf(G.player) >= 0;
        }).slice(-120).reverse();
        let html = '<label class="g-check"><input type="checkbox" id="chronMine"' + (chronicleMine ? " checked" : "") + "> Только о моей стране</label>";
        if (!list.length) {
            html += '<p class="g-note">Пока ничего не произошло.</p>';
        }
        list.forEach(function (l) {
            html += '<div class="g-log ' + esc(l.kind) + '"><b>' + l.year + "</b> " + esc(l.text) + "</div>";
        });
        return html;
    }

    /* ---------- Обработка кнопок в панели ---------- */

    function handleAction(act, arg) {
        const id = Number(arg);
        let res;
        switch (act) {
            case "move":
                startMove(id);
                return;
            case "recruit":
                res = C.recruit(G, G.player, id, 5);
                toast(res.ok ? "Нанято воинов: " + res.count + "." : res.why);
                afterAction();
                showProvince(id);
                return;
            case "develop":
                res = C.develop(G, G.player, id);
                toast(res.ok ? "Провинция развита." : res.why);
                afterAction();
                showProvince(id);
                return;
            case "fortify":
                res = C.fortify(G, G.player, id);
                toast(res.ok ? "Крепость укреплена." : res.why);
                afterAction();
                showProvince(id);
                return;
            case "nation":
                openSide("nation", nation(id).name, renderNation(id));
                return;
            case "showNation": {
                const own = C.ownedBy(G, id);
                if (own.length) {
                    centerOn(nation(id).capital >= 0 ? nation(id).capital : own[0].id);
                }
                return;
            }
            case "diplomacy":
                openSide("diplomacy", "Дипломатия", renderDiplomacy());
                return;
            case "gift":
                res = C.gift(G, G.player, id);
                openSide("nation", nation(id).name, renderNation(id));
                showAnswer(res.ok ? "Подарок принят. Отношения теперь " + res.rel + "." : res.why, res.ok);
                afterAction();
                return;
            case "alliance": {
                const ans = C.aiAllianceAnswer(G, id, G.player);
                if (ans.yes) {
                    C.makeAlliance(G, G.player, id);
                }
                openSide("nation", nation(id).name, renderNation(id));
                showAnswer(ans.why, ans.yes);
                afterAction();
                return;
            }
            case "nap": {
                const ans = C.aiNapAnswer(G, id, G.player);
                if (ans.yes) {
                    C.makeNap(G, G.player, id);
                }
                openSide("nation", nation(id).name, renderNation(id));
                showAnswer(ans.why, ans.yes);
                afterAction();
                return;
            }
            case "peace": {
                const ans = C.aiPeaceAnswer(G, id, G.player);
                if (ans.yes) {
                    C.makePeace(G, G.player, id);
                }
                openSide("nation", nation(id).name, renderNation(id));
                showAnswer(ans.yes ? "Мир заключён. " + ans.why : ans.why, ans.yes);
                afterAction();
                return;
            }
            case "war":
                confirmWar(id);
                return;
            case "breakAlliance":
                res = C.breakAlliance(G, G.player, id);
                openSide("nation", nation(id).name, renderNation(id));
                showAnswer(res.ok ? "Союз разорван." : res.why, res.ok);
                afterAction();
                return;
            case "focus":
                res = C.setFocus(G, G.player, arg);
                if (!res.ok) {
                    toast(res.why);
                }
                openSide("realm", "Держава", renderRealm());
                afterAction();
                return;
            default:
        }
    }

    document.querySelectorAll("[data-panel]").forEach(function (b) {
        b.addEventListener("click", function () {
            const kind = b.getAttribute("data-panel");
            if (sidePanel === kind) {
                closeSide();
                return;
            }
            cancelMove();
            selected = -1;
            paintHighlight();
            if (kind === "diplomacy") {
                openSide("diplomacy", "Дипломатия", renderDiplomacy());
            } else if (kind === "realm") {
                openSide("realm", "Держава", renderRealm());
            } else {
                openSide("chronicle", "Летопись", renderChronicle());
            }
        });
    });

    els.sideBody.addEventListener("change", function (e) {
        if (e.target.id === "chronMine") {
            chronicleMine = e.target.checked;
            openSide("chronicle", "Летопись", renderChronicle());
        }
    });

    /* =====================================================
       ВЕРХНЯЯ ПАНЕЛЬ И ХОД
       ===================================================== */

    function updateHud() {
        if (mode !== "play") {
            els.hud.hidden = true;
            return;
        }
        const n = me();
        const eco = C.economy(G, G.player);
        els.hud.hidden = false;
        els.hudFlag.style.background = n.color;
        els.hudName.textContent = n.name;
        els.hudYear.textContent = G.year + " год";
        els.hudGold.innerHTML = fmt(n.gold) + ' <small class="' + (eco.net >= 0 ? "pos" : "neg") + '">' + signed(eco.net) + "</small>";
        els.hudArmy.textContent = fmt(C.strength(G, G.player));
        els.hudMan.textContent = fmt(n.manpower);
        els.hudStab.textContent = Math.round(n.stability);
        els.hudStab.className = n.stability < 25 ? "neg" : "";
        const wars = C.enemiesOf(G, G.player).length;
        els.hud.classList.toggle("at-war", wars > 0);
    }

    els.next.addEventListener("click", function () {
        if (mode !== "play" || G.ended) {
            return;
        }
        els.next.disabled = true;
        const logBefore = G.log.length;
        const ownBefore = C.ownedBy(G, G.player).length;
        cancelMove();
        setTimeout(function () {
            C.endYear(G);
            paintMap();
            paintHighlight();
            updateHud();
            save();
            els.next.disabled = false;
            const news = G.log.slice(logBefore).filter(function (l) { return (l.about || []).indexOf(G.player) >= 0; });
            const ownAfter = C.ownedBy(G, G.player).length;
            let msg = G.year + " год.";
            if (ownAfter < ownBefore) {
                msg += " Потеряно провинций: " + (ownBefore - ownAfter) + ".";
            }
            if (news.length) {
                msg += " Новости: " + news[news.length - 1].text;
            }
            toast(msg);
            if (sidePanel === "province" && selected >= 0) {
                showProvince(selected);
            } else if (sidePanel === "diplomacy") {
                openSide("diplomacy", "Дипломатия", renderDiplomacy());
            } else if (sidePanel === "realm") {
                openSide("realm", "Держава", renderRealm());
            } else if (sidePanel === "chronicle") {
                openSide("chronicle", "Летопись", renderChronicle());
            }
            if (G.ended) {
                showEnd();
            } else {
                showPending();
            }
        }, 30);
    });

    /* =====================================================
       ОКНА: ЗАПРОСЫ, МЕНЮ, НАЧАЛО И КОНЕЦ
       ===================================================== */

    function openDialog(html, wide) {
        els.dialog.innerHTML = html;
        els.dialog.className = "g-dialog" + (wide ? " wide" : "");
        els.overlay.hidden = false;
        const first = els.dialog.querySelector("button, input");
        if (first) {
            first.focus();
        }
    }

    function closeDialog() {
        els.overlay.hidden = true;
        els.dialog.innerHTML = "";
    }

    function requestText(r) {
        const from = esc(nation(r.from).name);
        if (r.type === "peace") {
            return from + " предлагает мир. Будет перемирие на 10 лет.";
        }
        if (r.type === "alliance") {
            return from + " предлагает союз: вы будете защищать друг друга.";
        }
        if (r.type === "nap") {
            return from + " предлагает пакт о ненападении на 15 лет.";
        }
        if (r.type === "call") {
            const against = esc(nation(r.against).name);
            return r.defensive
                ? "На вашего союзника " + from + " напала " + against + ". Вступить в войну? Если откажете, союз распадётся."
                : "Союзник " + from + " начал войну против " + against + " и просит помочь. Если откажете, отношения испортятся.";
        }
        return "";
    }

    function showPending() {
        if (!G.pending.length) {
            return;
        }
        let html = "<h3>Послы ждут ответа</h3>";
        G.pending.forEach(function (r, i) {
            html += '<div class="g-request">' + flag(r.from) + "<p>" + requestText(r) + "</p>" +
                '<div class="g-dialog-buttons"><button class="g-btn" data-req="' + i + '" data-yes="0">Отказать</button>' +
                '<button class="g-btn g-primary" data-req="' + i + '" data-yes="1">' + (r.type === "call" ? "Вступить" : "Принять") + "</button></div></div>";
        });
        openDialog(html);
        els.dialog.querySelectorAll("[data-req]").forEach(function (b) {
            b.addEventListener("click", function () {
                C.answerRequest(G, Number(b.getAttribute("data-req")), b.getAttribute("data-yes") === "1");
                paintMap();
                afterAction();
                closeDialog();
                showPending();
            });
        });
    }

    els.menuButton.addEventListener("click", function () {
        let html = "<h3>Меню игры</h3>";
        html += '<div class="g-menu">';
        html += '<button class="g-btn" id="mHelp">Как играть</button>';
        html += '<button class="g-btn" id="mNew">Новая игра</button>';
        html += '<a class="g-btn" href="strategy.html">Выйти к играм</a>';
        html += '<button class="g-btn" id="mClose">Вернуться в игру</button>';
        html += "</div><p class='g-note'>Игра сохраняется сама после каждого действия, только в этом браузере.</p>";
        openDialog(html);
        $("mHelp").addEventListener("click", showHelp);
        $("mNew").addEventListener("click", function () {
            showStart(true);
        });
        $("mClose").addEventListener("click", closeDialog);
    });

    function showHelp() {
        const html = "<h3>Как играть</h3>" +
            "<p><b>Цель.</b> Сто лет, чтобы сделать свою державу самой сильной: земли, развитие, войско и казна дают очки. Если у вас 60% всех земель, вы побеждаете досрочно.</p>" +
            "<p><b>Ход.</b> Один ход это один год. Делайте что нужно, затем нажмите «Следующий год», и после этого ходят соперники.</p>" +
            "<p><b>Провинции.</b> Нажмите на свою провинцию: там можно нанять воинов, развить её (больше дохода) или укрепить. «Двинуть войско» показывает, куда можно пойти.</p>" +
            "<p><b>Войны.</b> Вольные земли можно занимать сразу. Чтобы напасть на страну, сначала объявите войну в «Дипломатии». Горы, холмы, лес и крепости помогают защитникам.</p>" +
            "<p><b>Море не дорога.</b> Войско можно перевезти с берега на берег, но это стоит золота, а высадка слабее обычной атаки.</p>" +
            "<p><b>Дипломатия.</b> Подарки улучшают отношения. Союзники защищают друг друга, пакт запрещает нападать. Нарушенный договор портит отношения со всеми.</p>" +
            "<p><b>Держава.</b> Порядок падает в войнах и в слишком большой стране. Если он ниже 25, провинции могут восстать. Курс страны даёт бонус: торговля, армия, порядок или рост.</p>" +
            '<div class="g-dialog-buttons"><button class="g-btn g-primary" id="hClose">Понятно</button></div>';
        openDialog(html, true);
        $("hClose").addEventListener("click", closeDialog);
    }

    // Начальный экран
    function showStart(fromMenu) {
        const saved = !fromMenu && hasSave();
        let html = '<div class="g-title">Столетия</div>' +
            '<p class="g-sub">Геополитическая стратегия в придуманном мире. Материки и моря, державы и союзы, ' +
            "войны и мир. У вас есть сто лет.</p>";
        if (saved) {
            html += '<button class="g-btn g-primary g-wide" id="sContinue">Продолжить игру</button>';
        }
        html += '<div class="g-group">Новый мир</div><div class="g-sizes">';
        Object.keys(C.SIZES).forEach(function (k) {
            const S = C.SIZES[k];
            html += '<button class="g-size-btn' + (k === "medium" ? " active" : "") + '" data-size="' + k + '"><b>' + esc(S.name) +
                "</b><small>" + S.nations + " держав, ~" + S.provinces + " провинций</small></button>";
        });
        html += "</div>";
        html += '<button class="g-btn ' + (saved ? "" : "g-primary ") + 'g-wide" id="sNew">Создать новый мир</button>';
        if (saved) {
            html += '<p class="g-note">Новый мир заменит сохранённую игру.</p>';
        }
        html += '<button class="g-btn g-link" id="sHelp">Как играть</button>';
        openDialog(html);
        let size = "medium";
        els.dialog.querySelectorAll("[data-size]").forEach(function (b) {
            b.addEventListener("click", function () {
                size = b.getAttribute("data-size");
                els.dialog.querySelectorAll("[data-size]").forEach(function (x) {
                    x.classList.toggle("active", x === b);
                });
            });
        });
        if (saved) {
            $("sContinue").addEventListener("click", function () {
                const g = loadSave();
                if (!g) {
                    toast("Сохранение повреждено. Создайте новый мир.");
                    return;
                }
                closeDialog();
                beginPlay(g);
            });
        }
        $("sNew").addEventListener("click", function () {
            $("sNew").disabled = true;
            $("sNew").textContent = "Создаём мир…";
            setTimeout(function () {
                newWorld(size);
            }, 30);
        });
        $("sHelp").addEventListener("click", showHelp);
    }

    function newWorld(size) {
        const seed = Math.floor(Math.random() * 2147483647);
        G = C.createGame(seed, size, 1000 + Math.floor(Math.random() * 6) * 100);
        prepareBase();
        paintMap();
        mode = "pick";
        pickNation = -1;
        selected = -1;
        moveTargets = [];
        closeDialog();
        els.hud.hidden = true;
        resizeCanvas();
        startView(-1);
        paintHighlight();
        showPickPanel();
        els.hint.innerHTML = "Выберите державу: нажмите на страну на карте.";
        els.hint.hidden = false;
    }

    function showPickPanel() {
        let html = "";
        if (pickNation < 0) {
            html += '<p class="g-note">Нажмите на любую страну на карте. Небольшая страна в окружении сильных соседей сложнее, большая на своём материке проще.</p>';
        } else {
            const n = nation(pickNation);
            html += '<div class="g-owner">' + flag(pickNation) + "<span>" + esc(n.name) + "</span></div>";
            html += row("Строй", esc(C.GOVS[n.gov].name) + " · " + esc(C.GOVS[n.gov].note));
            html += row("Провинции", C.ownedBy(G, pickNation).length);
            html += row("Войско", fmt(C.strength(G, pickNation)));
            html += row("Столица", esc(G.provinces[n.capital].name));
            const nbs = G.nations.filter(function (m) { return m.id !== pickNation && C.areNeighbors(G, pickNation, m.id); }).map(function (m) { return m.name; });
            html += row("Соседи", nbs.length ? esc(nbs.join(", ")) : "нет, вокруг море и вольные земли");
            html += '<div class="g-actions"><button class="g-btn g-primary" id="pickGo">Играть за эту страну</button></div>';
        }
        html += '<div class="g-actions"><button class="g-btn" id="pickRandom">Случайная страна</button><button class="g-btn" id="pickNewWorld">Другой мир</button></div>';
        openSide("pick", "Выбор державы", html);
        els.sideClose.hidden = true;
        if ($("pickGo")) {
            $("pickGo").addEventListener("click", function () {
                startAs(pickNation);
            });
        }
        $("pickRandom").addEventListener("click", function () {
            const alive = G.nations.filter(function (n) { return n.alive; });
            pickNation = alive[Math.floor(Math.random() * alive.length)].id;
            centerOn(nation(pickNation).capital);
            paintHighlight();
            showPickPanel();
        });
        $("pickNewWorld").addEventListener("click", function () {
            showStart(true);
        });
    }

    function startAs(id) {
        G.player = id;
        G.nations[id].isPlayer = true;
        C.addLog(G, "Вы правите: " + G.nations[id].name + ". Впереди сто лет.", "info", [id]);
        els.sideClose.hidden = false;
        beginPlay(G, true);
        showHelp();
    }

    function beginPlay(g, fresh) {
        G = g;
        if (!fresh) {
            prepareBase();
        }
        paintMap();
        mode = "play";
        pickNation = -1;
        selected = -1;
        moveFrom = -1;
        moveTargets = [];
        els.hint.hidden = true;
        els.sideClose.hidden = false;
        closeSide();
        updateHud();
        resizeCanvas();
        startView(me().capital);
        paintHighlight();
        save();
        if (G.ended) {
            showEnd();
        } else if (!fresh) {
            showPending();
        }
    }

    function showEnd() {
        const end = G.ended;
        if (!end) {
            return;
        }
        let html = "";
        if (end.type === "defeat") {
            html += '<div class="g-title small">Держава пала</div><p>' + esc(nation(G.player).name) + " исчезла с карты в " + G.year + " году.</p>";
        } else if (end.type === "victory") {
            html += '<div class="g-title small">Победа!</div><p>Ваша держава владеет большей частью мира. ' + G.year + " год.</p>";
        } else {
            html += '<div class="g-title small">Прошло столетие</div><p>Итоги ' + G.year + " года.</p>";
        }
        const rank = C.ranking(G).slice(0, 8);
        html += '<table class="g-table"><thead><tr><th>#</th><th>Держава</th><th>Пров.</th><th>Очки</th></tr></thead><tbody>';
        rank.forEach(function (r, i) {
            html += "<tr" + (r.id === G.player ? ' class="me"' : "") + "><td>" + (i + 1) + "</td><td>" + flag(r.id) + " " + esc(nation(r.id).name) +
                "</td><td>" + r.provinces + "</td><td>" + r.score + "</td></tr>";
        });
        html += "</tbody></table>";
        html += '<div class="g-dialog-buttons">';
        if (end.type === "century") {
            html += '<button class="g-btn" id="eGoOn">Играть дальше</button>';
        }
        html += '<button class="g-btn g-primary" id="eNew">Новая игра</button></div>';
        openDialog(html, true);
        if ($("eGoOn")) {
            $("eGoOn").addEventListener("click", function () {
                G.ended = null;
                save();
                closeDialog();
            });
        }
        $("eNew").addEventListener("click", function () {
            try {
                localStorage.removeItem(SAVE_KEY);
            } catch (e) {}
            showStart(true);
        });
    }

    // Esc закрывает окно или выход из похода
    document.addEventListener("keydown", function (e) {
        if (e.key !== "Escape") {
            return;
        }
        if (!els.overlay.hidden && mode !== "none" && !els.dialog.querySelector("#sNew")) {
            closeDialog();
        } else if (moveFrom >= 0) {
            cancelMove();
        }
    });

    /* ---------- Запуск ---------- */

    resizeCanvas();
    showStart(false);
})();
