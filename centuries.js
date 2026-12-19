/*
    «СТОЛЕТИЯ» — ЭКРАН ИГРЫ

    Карта, панели и кнопки. Правила игры лежат в centuries-engine.js.
    Сохранение: localStorage, ключ centuriesSave (только в этом браузере).

    Время идёт само: пауза и скорости 1×, 2×, 3×, 5× (пробел ставит паузу).

    Войска:
    - нажмите на значок своего войска (число на карте), чтобы выбрать его;
    - потом нажмите туда, куда идти (на ПК можно и правой кнопкой мыши);
    - войско идёт по карте несколько дней и вступает в бой с врагом.

    Карта: тянуть, чтобы двигать; колесо или два пальца, чтобы приближать.
    Если приблизить сильно, видны города, стены, стройки и рудники.
*/

(function () {
    "use strict";

    const C = window.Centuries;
    const SAVE_KEY = "centuriesSave";
    const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа",
        "сентября", "октября", "ноября", "декабря"];
    // Сколько миллисекунд длится игровой день на каждой скорости
    const DAY_MS = { 1: 110, 2: 55, 3: 37, 5: 22 };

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
        pause: $("pauseBtn"),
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
    let selected = -1;      // выбранная провинция (подсветка)
    let sel = null;         // выбранное войско: {kind: "garrison", pid, count} или {kind: "army", id}
    let sidePanel = null;
    let sideArg = -1;
    let pickNation = -1;

    let paused = true;
    let speed = 1;

    const view = { s: 1, tx: 0, ty: 0 };
    const ctx = els.canvas.getContext("2d");
    let mapCanvas = null;
    let hlCanvas = null;
    let spotCanvas = null;
    let edgeCanvas = null;
    let baseRGB = null;
    let nationLabels = [];
    let tokens = [];
    let fx = [];

    // Подсветка страны в дипломатии: остальные темнеют
    const spot = { nation: -1, painted: -1, alpha: 0, target: 0 };

    // Путь под курсором (ПК)
    let hoverPid = -1;
    let hoverRoute = null;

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

    function plural(n, one, few, many) {
        const a = Math.abs(n) % 100;
        const b = a % 10;
        if (a > 10 && a < 20) {
            return many;
        }
        if (b === 1) {
            return one;
        }
        if (b >= 2 && b <= 4) {
            return few;
        }
        return many;
    }

    function daysText(d) {
        if (d >= 60) {
            const m = Math.round(d / 30);
            return m + " " + plural(m, "месяц", "месяца", "месяцев");
        }
        return d + " " + plural(d, "день", "дня", "дней");
    }

    function dateText() {
        return (G.day + 1) + " " + MONTHS[G.month] + " " + G.year;
    }

    let toastTimer = 0;
    function toast(text) {
        els.toast.textContent = text;
        els.toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            els.toast.hidden = true;
        }, 3200);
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

    function armyById(id) {
        return G.armies.filter(function (a) { return a.id === id; })[0] || null;
    }

    function isPhone() {
        return els.mapWrap.getBoundingClientRect().width < 760;
    }

    /* =====================================================
       СОХРАНЕНИЕ
       ===================================================== */

    let lastSave = 0;
    function save() {
        if (!G || mode !== "play") {
            return;
        }
        lastSave = performance.now();
        try {
            localStorage.setItem(SAVE_KEY, C.serialize(G));
        } catch (e) {
            toast("Не получилось сохранить игру в браузере.");
        }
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

    document.addEventListener("visibilitychange", function () {
        if (document.hidden) {
            save();
        }
    });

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
        spotCanvas = document.createElement("canvas");
        spotCanvas.width = W;
        spotCanvas.height = H;
        edgeCanvas = document.createElement("canvas");
        edgeCanvas.width = W;
        edgeCanvas.height = H;
        spot.painted = -1;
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
        spot.painted = -1;
        if (spot.nation >= 0) {
            paintSpot(spot.nation);
        }
        G.mapDirty = false;
    }

    // Тень на всём, кроме выбранной страны, и светлая кайма по её границе
    function paintSpot(id) {
        const geo = G.geo;
        const W = geo.W;
        const H = geo.H;
        const N = W * H;
        const P = G.provinces;
        const sctx = spotCanvas.getContext("2d");
        const ectx = edgeCanvas.getContext("2d");
        const simg = sctx.createImageData(W, H);
        const eimg = ectx.createImageData(W, H);
        const sd = simg.data;
        const ed = eimg.data;
        const provOf = geo.provOf;
        const mine = function (i) {
            const p = provOf[i];
            return p >= 0 && P[p].owner === id;
        };
        for (let i = 0; i < N; i++) {
            const j = i * 4;
            if (mine(i)) {
                const x = i % W;
                const y = (i - x) / W;
                const border = (x > 0 && !mine(i - 1)) || (x < W - 1 && !mine(i + 1)) ||
                    (y > 0 && !mine(i - W)) || (y < H - 1 && !mine(i + W));
                if (border) {
                    ed[j] = 255;
                    ed[j + 1] = 228;
                    ed[j + 2] = 150;
                    ed[j + 3] = 255;
                }
            } else {
                sd[j] = 6;
                sd[j + 1] = 10;
                sd[j + 2] = 22;
                sd[j + 3] = 175;
            }
        }
        sctx.putImageData(simg, 0, 0);
        ectx.putImageData(eimg, 0, 0);
        spot.painted = id;
    }

    function setSpot(id) {
        if (id === spot.nation) {
            return;
        }
        spot.nation = id;
        if (id >= 0) {
            if (spot.painted !== id) {
                paintSpot(id);
            }
            spot.alpha = Math.min(spot.alpha, 0.25);
            spot.target = 1;
        } else {
            spot.target = 0;
        }
        draw();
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

    // Подсветка выбранной провинции и войска
    function paintHighlight() {
        const geo = G.geo;
        const hctx = hlCanvas.getContext("2d");
        const img = hctx.createImageData(geo.W, geo.H);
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
        if (selected >= 0) {
            fill(selected, [255, 255, 255], 95);
        }
        if (sel && sel.kind === "garrison") {
            fill(sel.pid, [255, 255, 255], 120);
        }
        hctx.putImageData(img, 0, 0);
        draw();
    }

    let needDraw = false;
    function draw() {
        needDraw = true;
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

    function toScreen(x, y) {
        return [x * view.s + view.tx, y * view.s + view.ty];
    }

    // Где сейчас войско (между двумя провинциями)
    function armyPos(a) {
        const A = G.provinces[a.at];
        const B = a.path.length ? G.provinces[a.path[0]] : A;
        const t = a.edge ? Math.min(1, a.prog / a.edge) : 0;
        if (a.sea) {
            const mx = (A.x + B.x) / 2;
            const my = (A.y + B.y) / 2 - 14;
            const u = 1 - t;
            return [u * u * A.x + 2 * u * t * mx + t * t * B.x, u * u * A.y + 2 * u * t * my + t * t * B.y];
        }
        return [A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t];
    }

    function drawRouteLine(points, color, width, dash) {
        if (points.length < 2) {
            return;
        }
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.setLineDash(dash || []);
        ctx.beginPath();
        points.forEach(function (pt, i) {
            const s = toScreen(pt[0], pt[1]);
            if (i === 0) {
                ctx.moveTo(s[0], s[1]);
            } else {
                ctx.lineTo(s[0], s[1]);
            }
        });
        ctx.strokeStyle = "rgba(20,16,10,0.55)";
        ctx.lineWidth = width + 2.5;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
        ctx.restore();
    }

    function routePoints(startXY, path) {
        const pts = [startXY];
        path.forEach(function (q) {
            pts.push([G.provinces[q].x, G.provinces[q].y]);
        });
        return pts;
    }

    function drawDestMarker(pid, text, color) {
        const p = G.provinces[pid];
        const s = toScreen(p.x, p.y);
        ctx.save();
        ctx.beginPath();
        ctx.arc(s[0], s[1], 9, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.stroke();
        if (text) {
            ctx.font = "700 12px Inter, Arial, sans-serif";
            const w = ctx.measureText(text).width + 12;
            ctx.fillStyle = "rgba(20,18,14,0.85)";
            roundRect(s[0] - w / 2, s[1] - 34, w, 20, 6);
            ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(text, s[0], s[1] - 24);
        }
        ctx.restore();
    }

    // Город вблизи: дома по размеру, стены, флаг столицы, стройка
    function drawCity(p, sx, sy, z) {
        const owner = p.owner;
        const roof = owner >= 0 ? nation(owner).color : "#9a8a68";
        const spots = [[0, 0], [-7, 2], [7, 2], [-3, -5], [4, -5], [0, 6]];
        const n = Math.max(1, p.dev);
        if (p.fort > 0) {
            ctx.beginPath();
            ctx.ellipse(sx, sy, (12 + p.fort * 1.6) * z, (10 + p.fort * 1.3) * z, 0, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(70,62,50,0.9)";
            ctx.lineWidth = (0.8 + p.fort * 0.8) * z;
            ctx.setLineDash([2.2 * z, 1.4 * z]);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        for (let i = 0; i < n && i < spots.length; i++) {
            const hx = sx + spots[i][0] * z;
            const hy = sy + spots[i][1] * z;
            const w = 5.4 * z;
            const h = 4 * z;
            ctx.fillStyle = "#f1e8d2";
            ctx.strokeStyle = "rgba(40,32,20,0.6)";
            ctx.lineWidth = Math.max(0.6, 0.5 * z);
            ctx.fillRect(hx - w / 2, hy - h / 2, w, h);
            ctx.strokeRect(hx - w / 2, hy - h / 2, w, h);
            ctx.beginPath();
            ctx.moveTo(hx - w / 2 - 0.8 * z, hy - h / 2);
            ctx.lineTo(hx, hy - h / 2 - 3.2 * z);
            ctx.lineTo(hx + w / 2 + 0.8 * z, hy - h / 2);
            ctx.closePath();
            ctx.fillStyle = roof;
            ctx.fill();
            ctx.stroke();
        }
        if (owner >= 0 && nation(owner).capital === p.id) {
            ctx.strokeStyle = "rgba(40,32,20,0.85)";
            ctx.lineWidth = Math.max(0.8, 0.6 * z);
            ctx.beginPath();
            ctx.moveTo(sx, sy - 6 * z);
            ctx.lineTo(sx, sy - 15 * z);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(sx, sy - 15 * z);
            ctx.lineTo(sx + 6 * z, sy - 13 * z);
            ctx.lineTo(sx, sy - 11 * z);
            ctx.closePath();
            ctx.fillStyle = roof;
            ctx.fill();
            ctx.stroke();
        }
        if (p.build) {
            const bx = sx - 11 * z;
            const by = sy + 10 * z;
            const bw = 22 * z;
            const bh = Math.max(2.5, 2.2 * z);
            ctx.strokeStyle = "#a67c2c";
            ctx.lineWidth = Math.max(0.8, 0.6 * z);
            const kx = sx + 12 * z;
            const ky = sy - 2 * z;
            ctx.beginPath();
            ctx.moveTo(kx, ky + 6 * z);
            ctx.lineTo(kx, ky - 6 * z);
            ctx.lineTo(kx + 6 * z, ky - 6 * z);
            ctx.moveTo(kx + 5 * z, ky - 6 * z);
            ctx.lineTo(kx + 5 * z, ky - 2 * z);
            ctx.moveTo(kx - 2 * z, ky + 6 * z);
            ctx.lineTo(kx + 2 * z, ky + 6 * z);
            ctx.stroke();
            ctx.fillStyle = "rgba(20,18,14,0.6)";
            ctx.fillRect(bx, by, bw, bh);
            ctx.fillStyle = "#f0b93a";
            ctx.fillRect(bx, by, bw * (1 - p.build.left / p.build.total), bh);
        }
    }

    function drawResource(p, x, y, z) {
        const r = 3.2 * z;
        ctx.save();
        if (p.mine) {
            ctx.fillStyle = "rgba(45,38,30,0.9)";
            ctx.beginPath();
            ctx.arc(x, y + r * 0.6, r * 1.5, Math.PI, 0);
            ctx.fill();
        }
        ctx.strokeStyle = "rgba(20,16,10,0.8)";
        ctx.lineWidth = Math.max(0.8, 0.5 * z);
        ctx.beginPath();
        if (p.res === "iron") {
            for (let k = 0; k < 6; k++) {
                const a = Math.PI / 3 * k;
                ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
            }
            ctx.closePath();
            ctx.fillStyle = "#8c95a3";
        } else if (p.res === "gold") {
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = "#f2c230";
        } else {
            ctx.moveTo(x, y - r * 1.2);
            ctx.lineTo(x + r, y);
            ctx.lineTo(x, y + r * 1.2);
            ctx.lineTo(x - r, y);
            ctx.closePath();
            ctx.fillStyle = "#7fe3f0";
        }
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    function drawBadge(sx, sy, label, color, bold, alpha) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = "700 11px Inter, Arial, sans-serif";
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = color;
        roundRect(sx - w / 2 - 1.5, sy - 9.5, w + 3, 19, 6);
        ctx.fill();
        ctx.fillStyle = bold ? "#ffffff" : "rgba(255,255,255,0.92)";
        roundRect(sx - w / 2, sy - 8, w, 16, 5);
        ctx.fill();
        ctx.fillStyle = "#1d1a14";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, sx, sy + 0.5);
        ctx.restore();
        return w + 3;
    }

    // Войско в пути: флажок цвета страны
    function drawBanner(sx, sy, a, selectedNow, alpha) {
        const color = nation(a.owner).color;
        const label = String(a.units);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = "800 11px Inter, Arial, sans-serif";
        const w = Math.max(24, ctx.measureText(label).width + 14);
        const h = 18;
        const x = sx - w / 2;
        const y = sy - h - 8;
        if (selectedNow) {
            ctx.shadowColor = "rgba(255,230,150,0.95)";
            ctx.shadowBlur = 12;
        }
        ctx.fillStyle = color;
        roundRect(x, y, w, h, 5);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(sx - 5, y + h - 0.5);
        ctx.lineTo(sx, sy);
        ctx.lineTo(sx + 5, y + h - 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = selectedNow ? 2.5 : 1.5;
        ctx.strokeStyle = selectedNow ? "#fff3c4" : "rgba(20,16,10,0.75)";
        roundRect(x, y, w, h, 5);
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "rgba(0,0,0,0.45)";
        ctx.strokeText(label, sx, y + h / 2 + 0.5);
        ctx.fillText(label, sx, y + h / 2 + 0.5);
        ctx.restore();
        return { x: x - 4, y: y - 4, w: w + 8, h: h + 14 };
    }

    function drawNow() {
        needDraw = false;
        if (!G || !mapCanvas) {
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        const cw = els.canvas.width / dpr;
        const ch = els.canvas.height / dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#5086ac";
        ctx.fillRect(0, 0, cw, ch);
        tokens = [];

        ctx.save();
        ctx.translate(view.tx, view.ty);
        ctx.scale(view.s, view.s);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(mapCanvas, 0, 0);
        ctx.drawImage(hlCanvas, 0, 0);
        if (spot.alpha > 0.01 && spot.painted >= 0) {
            ctx.globalAlpha = spot.alpha;
            ctx.drawImage(spotCanvas, 0, 0);
            ctx.shadowColor = "rgba(255,214,120,0.95)";
            ctx.shadowBlur = 16;
            ctx.drawImage(edgeCanvas, 0, 0);
            ctx.shadowBlur = 0;
            ctx.globalAlpha = 1;
        }
        ctx.restore();

        const spotOn = spot.alpha > 0.3 && spot.nation >= 0;
        const dim = function (owner) {
            return spotOn && owner !== spot.nation ? 0.45 : 1;
        };
        const zoomed = view.s >= 2.2;
        const z = Math.min(2.8, Math.max(0.9, view.s / 2.6));

        // Города и ресурсы
        G.provinces.forEach(function (p) {
            const s = toScreen(p.x, p.y);
            if (s[0] < -40 || s[1] < -40 || s[0] > cw + 40 || s[1] > ch + 40) {
                return;
            }
            ctx.save();
            ctx.globalAlpha = dim(p.owner);
            if (zoomed) {
                drawCity(p, s[0], s[1], z);
            }
            if (p.res && view.s >= 1.25) {
                drawResource(p, s[0] + (zoomed ? 16 * z : 10), s[1] - (zoomed ? 10 * z : 8), zoomed ? z : 0.85);
            }
            ctx.restore();
        });

        // Названия стран
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        nationLabels.forEach(function (l) {
            const n = nation(l.id);
            if (!n || !n.alive) {
                return;
            }
            const size = l.size * view.s;
            if (size < 9 || (zoomed && size > 60)) {
                return;
            }
            const s = toScreen(l.x, l.y);
            ctx.save();
            ctx.globalAlpha = dim(l.id) * (zoomed ? 0.55 : 1);
            ctx.font = "700 " + Math.min(size, 46) + "px Georgia, 'Times New Roman', serif";
            ctx.lineWidth = Math.max(2, size / 7);
            ctx.strokeStyle = "rgba(255,250,235,0.55)";
            ctx.fillStyle = "rgba(40,30,20,0.72)";
            const text = n.base.toUpperCase().split("").join(" ");
            ctx.strokeText(text, s[0], s[1]);
            ctx.fillText(text, s[0], s[1]);
            ctx.restore();
        });

        // Пути своих войск
        if (G.player >= 0) {
            G.armies.forEach(function (a) {
                if (a.owner !== G.player) {
                    return;
                }
                const isSel = sel && sel.kind === "army" && sel.id === a.id;
                drawRouteLine(routePoints(armyPos(a), a.path), isSel ? "#fff3c4" : "rgba(255,255,255,0.55)", isSel ? 3 : 1.6, isSel ? [8, 6] : [4, 5]);
                if (isSel && a.path.length) {
                    drawDestMarker(a.path[a.path.length - 1], daysText(C.daysLeft(G, a)), "#fff3c4");
                }
            });
        }

        // Путь под курсором
        if (sel && hoverRoute && hoverPid >= 0) {
            const army = sel.kind === "army" ? armyById(sel.id) : null;
            const start = sel.kind === "garrison" ? [G.provinces[sel.pid].x, G.provinces[sel.pid].y] : (army ? armyPos(army) : null);
            if (start) {
                const path = army ? [army.path[0]].concat(hoverRoute.path) : hoverRoute.path;
                drawRouteLine(routePoints(start, path), hoverRoute.bad ? "rgba(255,120,120,0.9)" : "rgba(170,255,190,0.95)", 2.5, [6, 5]);
                drawDestMarker(hoverPid, hoverRoute.label, hoverRoute.bad ? "#ff8a8a" : "#aaffbe");
            }
        }

        // Войска в провинциях
        const showAll = view.s >= 0.95;
        G.provinces.forEach(function (p) {
            if (p.army <= 0) {
                return;
            }
            const mine = G.player >= 0 && p.owner === G.player;
            const enemy = G.player >= 0 && p.owner >= 0 && C.atWar(G, G.player, p.owner);
            if (!showAll && !mine && !enemy && p.id !== selected) {
                return;
            }
            const s = toScreen(p.x, p.y);
            const sy = s[1] + (zoomed ? 13 * z : 0);
            if (s[0] < -30 || sy < -30 || s[0] > cw + 30 || sy > ch + 30) {
                return;
            }
            const isCap = p.owner >= 0 && nation(p.owner).capital === p.id;
            const label = (isCap && !zoomed ? "★ " : "") + p.army;
            const isSel = sel && sel.kind === "garrison" && sel.pid === p.id;
            const color = isSel ? "#fff3c4" : (p.owner >= 0 ? nation(p.owner).color : "#8b7d5a");
            const w = drawBadge(s[0], sy, label, color, mine, dim(p.owner));
            tokens.push({ kind: "garrison", pid: p.id, x: s[0] - Math.max(w, 30) / 2, y: sy - 15, w: Math.max(w, 30), h: 30 });
        });

        // Войска в пути
        G.armies.forEach(function (a) {
            const pos = armyPos(a);
            const s = toScreen(pos[0], pos[1]);
            if (s[0] < -30 || s[1] < -40 || s[0] > cw + 30 || s[1] > ch + 30) {
                return;
            }
            const isSel = sel && sel.kind === "army" && sel.id === a.id;
            const box = drawBanner(s[0], s[1], a, isSel, dim(a.owner));
            tokens.push({ kind: "army", id: a.id, x: box.x, y: box.y, w: box.w, h: box.h });
        });

        // Вспышки сражений
        const now = performance.now();
        fx = fx.filter(function (f) { return now - f.t < 1800; });
        fx.forEach(function (f) {
            const p = G.provinces[f.pid];
            const s = toScreen(p.x, p.y);
            const k = (now - f.t) / 1800;
            ctx.save();
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = f.mine ? "#ffef9a" : "#ff6b5a";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(s[0], s[1], 8 + k * 26, 0, Math.PI * 2);
            ctx.stroke();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = "#fff";
            ctx.beginPath();
            ctx.moveTo(s[0] - 6, s[1] - 6);
            ctx.lineTo(s[0] + 6, s[1] + 6);
            ctx.moveTo(s[0] + 6, s[1] - 6);
            ctx.lineTo(s[0] - 6, s[1] + 6);
            ctx.stroke();
            ctx.restore();
        });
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

    function centerOn(pid, zoomIn) {
        const rect = els.mapWrap.getBoundingClientRect();
        const p = G.provinces[pid];
        if (zoomIn && view.s < 1.4) {
            view.s = Math.min(2, Math.max(1.4, view.s));
        }
        view.tx = rect.width / 2 - p.x * view.s;
        view.ty = rect.height / 2 - p.y * view.s;
        clampView();
        draw();
        keepVisible(pid);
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

    function tokenAt(clientX, clientY) {
        const rect = els.canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        // Войска в пути рисуются поверх, их проверяем первыми
        for (let i = tokens.length - 1; i >= 0; i--) {
            const t = tokens[i];
            if (x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) {
                return t;
            }
        }
        return null;
    }

    const pointers = new Map();
    let dragMoved = false;
    let pinchDist = 0;
    let downAt = null;

    els.canvas.addEventListener("contextmenu", function (e) {
        e.preventDefault();
    });

    els.canvas.addEventListener("pointerdown", function (e) {
        els.canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
        if (pointers.size === 1) {
            dragMoved = false;
            downAt = { x: e.clientX, y: e.clientY, button: e.button };
        } else if (pointers.size === 2) {
            const pts = Array.from(pointers.values());
            pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            dragMoved = true;
        }
    });

    els.canvas.addEventListener("pointermove", function (e) {
        const prev = pointers.get(e.pointerId);
        if (!G) {
            return;
        }
        if (!prev) {
            if (e.pointerType === "mouse") {
                updateHover(e.clientX, e.clientY);
            }
            return;
        }
        const cur = { x: e.clientX, y: e.clientY, button: prev.button };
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
                onMapClick(e.clientX, e.clientY, Boolean(downAt && downAt.button === 2));
            }
            pinchDist = 0;
            downAt = null;
        }
    }

    els.canvas.addEventListener("pointerup", endPointer);
    els.canvas.addEventListener("pointercancel", endPointer);
    els.canvas.addEventListener("pointerleave", function () {
        if (hoverPid >= 0) {
            hoverPid = -1;
            hoverRoute = null;
            draw();
        }
    });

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
       ВЫБОР ВОЙСКА И ПОХОД
       ===================================================== */

    function routeFor(dest) {
        if (!sel || dest < 0) {
            return null;
        }
        const P = G.provinces;
        let from;
        let units;
        let extra = 0;
        if (sel.kind === "garrison") {
            from = sel.pid;
            units = sel.count;
        } else {
            const a = armyById(sel.id);
            if (!a) {
                return null;
            }
            from = a.path[0];
            units = a.units;
            extra = Math.max(0, Math.round(a.edge - a.prog));
        }
        if (dest === from && sel.kind === "garrison") {
            return null;
        }
        const r = from === dest ? { path: [], days: 0, sea: [] } : C.findPath(G, G.player, from, dest);
        const t = P[dest];
        if (!r) {
            return { path: [], bad: true, label: t.owner >= 0 && t.owner !== G.player ? "Нет войны с ними" : "Не пройти" };
        }
        const gold = C.pathSeaCost(units, r);
        let label = daysText(r.days + extra);
        if (t.owner !== G.player) {
            const o = C.oddsLabel(units * C.armyBonus(G, G.player) * (r.sea.length ? 0.7 : 1) / Math.max(0.5, C.defenseOf(G, t)));
            label += " · шансы: " + o.text.toLowerCase();
        }
        if (gold) {
            label += " · море " + gold;
        }
        return { path: r.path, days: r.days + extra, gold: gold, label: label, bad: gold > me().gold };
    }

    let hoverThrottle = 0;
    function updateHover(cx, cy) {
        if (!sel || mode !== "play") {
            return;
        }
        const now = performance.now();
        if (now - hoverThrottle < 60) {
            return;
        }
        hoverThrottle = now;
        const tok = tokenAt(cx, cy);
        const pid = tok ? (tok.kind === "garrison" ? tok.pid : -1) : provinceAt(cx, cy).prov;
        if (pid !== hoverPid) {
            hoverPid = pid;
            hoverRoute = pid >= 0 ? routeFor(pid) : null;
            draw();
        }
    }

    function selectGarrison(pid) {
        const p = G.provinces[pid];
        if (p.army <= 0) {
            return;
        }
        sel = { kind: "garrison", pid: pid, count: p.army > 1 ? p.army - 1 : 1 };
        selected = -1;
        hoverRoute = null;
        hoverPid = -1;
        paintHighlight();
        showProvince(pid);
        showMoveHint();
    }

    function selectArmy(id) {
        const a = armyById(id);
        if (!a) {
            return;
        }
        selected = -1;
        if (a.owner === G.player) {
            sel = { kind: "army", id: id };
            showMoveHint();
        } else {
            clearSel();
        }
        paintHighlight();
        showArmy(id);
    }

    function clearSel() {
        sel = null;
        hoverRoute = null;
        hoverPid = -1;
        els.hint.hidden = true;
        draw();
    }

    function showMoveHint() {
        els.hint.innerHTML = (isPhone() ? "Нажмите, куда идти." : "Нажмите на карту, куда идти (или правой кнопкой мыши).") +
            " <button class='g-btn' id='cancelMoveBtn' type='button'>Отмена</button>";
        els.hint.hidden = false;
        $("cancelMoveBtn").addEventListener("click", function () {
            const wasGarrison = sel && sel.kind === "garrison" ? sel.pid : -1;
            clearSel();
            paintHighlight();
            if (wasGarrison >= 0) {
                showProvince(wasGarrison);
            }
        });
    }

    function orderTo(dest) {
        const t = G.provinces[dest];
        let res;
        if (sel.kind === "garrison") {
            if (dest === sel.pid) {
                return;
            }
            res = C.orderMarch(G, G.player, sel.pid, sel.count, dest);
            if (res.ok) {
                sel = { kind: "army", id: res.army.id };
            }
        } else {
            res = C.redirectArmy(G, sel.id, dest);
        }
        if (!res.ok) {
            toast(res.why);
            return;
        }
        const attack = t.owner !== G.player;
        toast((attack ? "Поход на " : "Войско идёт в ") + t.name + ": " + daysText(res.days) + (res.gold ? ", перевозка " + res.gold + " монет" : "") + ".");
        hoverRoute = null;
        hoverPid = -1;
        updateHud();
        paintHighlight();
        showArmy(sel.id);
        showMoveHint();
        save();
    }

    /* =====================================================
       НАЖАТИЕ НА КАРТУ
       ===================================================== */

    function onMapClick(cx, cy, right) {
        const tok = tokenAt(cx, cy);
        const hit = provinceAt(cx, cy);
        if (mode === "pick") {
            const pid = tok && tok.kind === "garrison" ? tok.pid : hit.prov;
            pickNation = pid >= 0 && G.provinces[pid].owner >= 0 ? G.provinces[pid].owner : -1;
            setSpot(pickNation);
            showPickPanel();
            return;
        }
        if (mode !== "play") {
            return;
        }
        // Войско в пути: выбрать (своё) или посмотреть (чужое)
        if (tok && !right && tok.kind === "army") {
            selectArmy(tok.id);
            return;
        }
        // Своё войско в провинции: выбрать, если ещё ничего не выбрано
        if (tok && !right && tok.kind === "garrison" && G.provinces[tok.pid].owner === G.player) {
            if (sel && sel.kind === "garrison" && sel.pid === tok.pid) {
                clearSel();
                paintHighlight();
                showProvince(tok.pid);
                return;
            }
            if (!sel) {
                selectGarrison(tok.pid);
                return;
            }
        }
        // Выбрано войско: идём туда
        if (sel) {
            const dest = tok && tok.kind === "garrison" ? tok.pid : hit.prov;
            if (dest >= 0) {
                orderTo(dest);
            } else {
                clearSel();
                paintHighlight();
            }
            return;
        }
        if (right) {
            return;
        }
        const pid = tok && tok.kind === "garrison" ? tok.pid : hit.prov;
        if (pid >= 0) {
            selectProvince(pid);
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
        paintHighlight();
        showProvince(pid);
    }

    /* =====================================================
       БОКОВАЯ ПАНЕЛЬ
       ===================================================== */

    let sideHtml = "";
    let sidePressed = false;

    function openSide(kind, title, html, arg) {
        const a = arg === undefined ? -1 : arg;
        const same = sidePanel === kind && sideArg === a;
        const keepScroll = same ? els.sideBody.scrollTop : 0;
        sidePanel = kind;
        sideArg = a;
        els.sideTitle.textContent = title;
        // То же самое не перерисовываем: так не сбиваются нажатия
        if (!(same && html === sideHtml && !els.side.hidden)) {
            els.sideBody.innerHTML = html;
            sideHtml = html;
        }
        const wasHidden = els.side.hidden;
        els.side.hidden = false;
        els.sideBody.scrollTop = keepScroll;
        els.game.classList.add("side-open");
        document.querySelectorAll("[data-panel]").forEach(function (b) {
            b.classList.toggle("active", b.getAttribute("data-panel") === kind);
        });
        // Подсветка страны: в дипломатии, у своей державы и при выборе страны
        if (kind === "nation") {
            setSpot(a);
        } else if (kind === "realm") {
            setSpot(G.player);
        } else if (kind !== "pick") {
            setSpot(-1);
        }
        if (wasHidden) {
            resizeCanvas();
        }
    }

    function closeSide() {
        sidePanel = null;
        sideArg = -1;
        els.side.hidden = true;
        els.game.classList.remove("side-open");
        document.querySelectorAll("[data-panel]").forEach(function (b) {
            b.classList.remove("active");
        });
        setSpot(-1);
        if (mode === "play") {
            selected = -1;
            clearSel();
            paintHighlight();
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

    els.sideBody.addEventListener("input", function (e) {
        if (e.target.id === "sendRange" && sel && sel.kind === "garrison") {
            sel.count = Number(e.target.value);
            $("sendCount").textContent = sel.count;
            if (hoverPid >= 0) {
                hoverRoute = routeFor(hoverPid);
                draw();
            }
        }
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
        return '<p class="g-note">Море не дорога: войско можно перевезти только с берега на берег, это стоит монет, ' +
            'а высадка слабее обычной атаки.</p>' +
            row("Берега", coast.length ? esc(coast.slice(0, 8).join(", ")) + (coast.length > 8 ? "…" : "") : "нет");
    }

    function resText(p) {
        if (!p.res) {
            return "нет";
        }
        const R = C.RESOURCES[p.res];
        return esc(R.name) + (p.mine ? " · " + esc(R.mine.toLowerCase()) + " работает" : "");
    }

    function buildBar(p) {
        if (!p.build) {
            return "";
        }
        const B = C.BUILDS[p.build.t];
        const pct = Math.round((1 - p.build.left / p.build.total) * 100);
        return '<div class="g-group">' + esc(B.name) + ": ещё " + daysText(p.build.left) + "</div>" +
            '<div class="g-bar"><span style="width:' + pct + '%"></span></div>';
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
        html += row("Город", p.dev + " из 6");
        html += row("Стены", p.fort ? p.fort + " из 3" : "нет");
        html += row("Ресурс", resText(p));
        html += row("Войско", fmt(p.army));
        html += buildBar(p);

        if (mine) {
            const n = me();
            const rc = C.recruitCost(G, G.player);
            const busy = Boolean(p.build);
            const dc = C.developCost(G, G.player, p);
            const fc = C.fortCost(p);
            const chosen = sel && sel.kind === "garrison" && sel.pid === pid;
            if (chosen) {
                html += '<div class="g-send"><label class="g-range-label" for="sendRange">Отправить в поход: <b id="sendCount">' + sel.count + "</b> из " + p.army + "</label>" +
                    '<input class="g-range" type="range" id="sendRange" min="1" max="' + p.army + '" value="' + sel.count + '">' +
                    '<p class="g-note">Теперь нажмите на карту, куда идти. Путь и шансы видны заранее.</p></div>';
            }
            html += '<div class="g-actions">';
            if (!chosen) {
                html += '<button class="g-btn g-primary" data-act="select" data-arg="' + pid + '"' + (p.army > 0 ? "" : " disabled") + ">Выбрать войско для похода</button>";
            }
            html += '<button class="g-btn" data-act="recruit" data-arg="' + pid + '"' + (n.gold >= rc && n.manpower >= 1 ? "" : " disabled") + ">Нанять 5 воинов · " + (5 * rc) + " монет</button>";
            html += '<button class="g-btn" data-act="develop" data-arg="' + pid + '"' + (!busy && p.dev < 6 && n.gold >= dc ? "" : " disabled") + ">Расширить город · " + dc + " монет · " + daysText(C.buildDays(G, G.player, "develop")) + "</button>";
            html += '<button class="g-btn" data-act="fortify" data-arg="' + pid + '"' + (!busy && p.fort < 3 && n.gold >= fc ? "" : " disabled") + ">Строить стены · " + fc + " монет · " + daysText(C.buildDays(G, G.player, "fort")) + "</button>";
            if (p.res && !p.mine) {
                const mc = C.mineCost(p);
                html += '<button class="g-btn" data-act="mine" data-arg="' + pid + '"' + (!busy && n.gold >= mc ? "" : " disabled") + ">" + esc(C.RESOURCES[p.res].mine) + " · " + mc + " монет · " + daysText(C.buildDays(G, G.player, "mine")) + "</button>";
            }
            html += "</div>";
            html += '<p class="g-note">Большой город даёт больше монет и людей. Стены помогают при обороне. ' +
                (p.res ? "Рудник: " + esc(C.RESOURCES[p.res].note) + ". " : "") + "В одной провинции идёт одна стройка за раз.</p>";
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
        openSide("province", p.name, html, pid);
        keepVisible(pid);
    }

    function showArmy(id) {
        const a = armyById(id);
        if (!a) {
            if (sidePanel === "army") {
                closeSide();
            }
            return;
        }
        const own = a.owner === G.player;
        const dest = a.path.length ? G.provinces[a.path[a.path.length - 1]] : null;
        let html = '<div class="g-owner">' + flag(a.owner) + "<span>" + esc(nameOf(a.owner)) + "</span></div>";
        html += row("Воинов", fmt(a.units));
        html += row("Идёт в", dest ? esc(dest.name) + (dest.owner !== a.owner ? " (" + esc(nameOf(dest.owner)) + ")" : "") : "—");
        html += row("Осталось", daysText(C.daysLeft(G, a)));
        if (own) {
            html += '<p class="g-note">Чтобы повернуть войско, нажмите на другую провинцию. Чужие земли по пути придётся брать с боем.</p>';
            if (nation(G.player).capital >= 0) {
                html += '<div class="g-actions"><button class="g-btn" data-act="home" data-arg="' + id + '">Вернуть в столицу</button></div>';
            }
        } else if (G.player >= 0 && dest && dest.owner === G.player) {
            html += '<p class="g-warn">Это войско идёт на вашу провинцию.</p>';
        }
        openSide("army", own ? "Ваше войско" : "Чужое войско", html, id);
    }

    /* ---------- Дипломатия ---------- */

    function renderDiplomacy() {
        const meId = G.player;
        const list = G.nations.filter(function (n) { return n.alive && n.id !== meId; }).map(function (n) {
            const prio = C.atWar(G, meId, n.id) ? 0 : C.allied(G, meId, n.id) ? 1 : C.areNeighbors(G, meId, n.id) ? 2 : 3;
            return { n: n, prio: prio, rel: C.getRel(G, meId, n.id) };
        }).sort(function (a, b) { return a.prio - b.prio || b.rel - a.rel; });
        const groups = ["Война", "Союзники", "Соседи", "Остальные"];
        let html = '<p class="g-note">Нажмите на страну: она засветится на карте, а остальные потемнеют.</p>';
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

    function rulerBlock(id) {
        const n = nation(id);
        const r = n.ruler;
        if (!r) {
            return "";
        }
        const T = C.TRAITS[r.trait];
        const age = G.year - r.born;
        return '<div class="g-ruler"><div class="g-ruler-crest" style="background:' + n.color + '">' + esc(r.name.charAt(0)) + "</div><div>" +
            "<b>" + esc(C.RULER_TITLE[n.gov]) + " " + esc(r.name) + "</b>" +
            "<small>" + age + " " + plural(age, "год", "года", "лет") + ", правит с " + r.since + " года</small>" +
            (T ? '<small class="g-trait">' + esc(T.name) + ": " + esc(T.note) + "</small>" : "") + "</div></div>";
    }

    function economyBlock(id) {
        const eco = C.economy(G, id);
        const m = eco.mines;
        let html = row("Доход в год", "+" + fmt(eco.income) + " монет");
        html += row("Содержание войска", "−" + fmt(eco.upkeep) + " монет");
        html += row("Итого за год", signed(eco.net) + " монет");
        const parts = [];
        if (m.iron) {
            parts.push("железо " + m.iron);
        }
        if (m.gold) {
            parts.push("золото " + m.gold);
        }
        if (m.diamond) {
            parts.push("алмазы " + m.diamond);
        }
        html += row("Рудники", parts.length ? parts.join(", ") + " (+" + fmt(eco.mineIncome) + ")" : "нет");
        return html;
    }

    function renderNation(id) {
        const n = nation(id);
        const meId = G.player;
        const war = C.atWar(G, meId, id);
        const ally = C.allied(G, meId, id);
        let html = '<div class="g-owner">' + flag(id) + "<span>" + esc(n.name) + "</span></div>";
        html += rulerBlock(id);
        html += row("Строй", esc(C.GOVS[n.gov].name));
        html += row("Провинции", C.ownedBy(G, id).length);
        html += row("Войско", fmt(C.strength(G, id)) + " (у вас " + fmt(C.strength(G, meId)) + ")");
        html += row("Казна", fmt(n.gold) + " монет");
        html += economyBlock(id);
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
        html += '<button class="g-btn" data-act="gift" data-arg="' + id + '"' + (me().gold >= 25 ? "" : " disabled") + ">Подарок · 25 монет</button>";
        if (war) {
            html += '<button class="g-btn g-primary" data-act="peace" data-arg="' + id + '">Предложить мир</button>';
        } else if (!ally) {
            html += '<button class="g-btn" data-act="alliance" data-arg="' + id + '">Предложить союз</button>';
            if (C.napUntil(G, meId, id) <= G.turn) {
                html += '<button class="g-btn" data-act="nap" data-arg="' + id + '">Пакт о ненападении</button>';
            }
            html += '<button class="g-btn g-danger" data-act="war" data-arg="' + id + '">Объявить войну</button>';
        } else {
            html += '<button class="g-btn g-danger" data-act="breakAlliance" data-arg="' + id + '">Разорвать союз</button>';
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
                afterAction();
                showPending();
            }
            openSide("nation", nation(id).name, renderNation(id), id);
        });
    }

    /* ---------- Держава ---------- */

    function renderRealm() {
        const n = me();
        const rank = C.ranking(G);
        const pos = rank.findIndex(function (r) { return r.id === G.player; }) + 1;
        const years = G.year - G.startYear;
        let html = '<div class="g-owner">' + flag(G.player) + "<span>" + esc(n.name) + "</span></div>";
        html += rulerBlock(G.player);
        html += row("Строй", esc(C.GOVS[n.gov].name) + " · " + esc(C.GOVS[n.gov].note));
        html += row("Столица", n.capital >= 0 ? esc(G.provinces[n.capital].name) : "нет");
        html += row("Провинции", C.ownedBy(G, G.player).length + " (размер городов " + C.economy(G, G.player).dev + ")");
        html += row("Казна", fmt(n.gold) + " монет");
        html += economyBlock(G.player);
        html += row("Сила войска", "+" + Math.round((C.armyBonus(G, G.player) - 1) * 100) + "% от железа и полководца");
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

        if (!G.sandbox) {
            html += '<div class="g-group">Столетие: прошло ' + years + " лет из 100</div>";
            html += '<div class="g-bar"><span style="width:' + Math.min(100, years) + '%"></span></div>';
            html += '<p class="g-note">Через сто лет подводятся итоги по очкам за земли, города, войско и казну. ' +
                "Держава, у которой 60% всех земель, побеждает раньше.</p>";
        } else {
            html += '<p class="g-note">Песочница: без конца игры и без победы. Стройте и воюйте сколько хотите.</p>';
        }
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

    // Раз в игровой месяц обновляем открытую панель
    els.side.addEventListener("pointerdown", function () {
        sidePressed = true;
    });
    window.addEventListener("pointerup", function () {
        setTimeout(function () {
            sidePressed = false;
        }, 0);
    });

    function refreshSide() {
        if (!sidePanel || mode !== "play" || sidePressed) {
            return;
        }
        const active = document.activeElement;
        if (active && active.closest && active.closest("#sideBody") && active.tagName === "INPUT") {
            return;
        }
        const answer = $("dipAnswer");
        const answerText = answer && !answer.hidden ? [answer.textContent, answer.className] : null;
        if (sidePanel === "province") {
            const scroll = els.sideBody.scrollTop;
            showProvinceQuiet(sideArg);
            els.sideBody.scrollTop = scroll;
        } else if (sidePanel === "army") {
            showArmy(sideArg);
        } else if (sidePanel === "nation") {
            if (!nation(sideArg).alive) {
                openSide("diplomacy", "Дипломатия", renderDiplomacy());
            } else {
                openSide("nation", nation(sideArg).name, renderNation(sideArg), sideArg);
            }
        } else if (sidePanel === "diplomacy") {
            openSide("diplomacy", "Дипломатия", renderDiplomacy());
        } else if (sidePanel === "realm") {
            openSide("realm", "Держава", renderRealm());
        } else if (sidePanel === "chronicle") {
            openSide("chronicle", "Летопись", renderChronicle());
        }
        if (answerText && $("dipAnswer")) {
            $("dipAnswer").textContent = answerText[0];
            $("dipAnswer").className = answerText[1];
            $("dipAnswer").hidden = false;
        }
    }

    // Обновить провинцию без сдвига карты
    function showProvinceQuiet(pid) {
        const keep = { s: view.s, tx: view.tx, ty: view.ty };
        showProvince(pid);
        view.s = keep.s;
        view.tx = keep.tx;
        view.ty = keep.ty;
    }

    /* ---------- Обработка кнопок в панели ---------- */

    function buildToast(res, what) {
        toast(res.ok ? what + ": готово через " + daysText(res.days) + "." : res.why);
    }

    function handleAction(act, arg) {
        const id = Number(arg);
        let res;
        switch (act) {
            case "select":
                selectGarrison(id);
                return;
            case "home": {
                const cap = me().capital;
                sel = { kind: "army", id: id };
                if (cap >= 0) {
                    orderTo(cap);
                }
                return;
            }
            case "recruit":
                res = C.recruit(G, G.player, id, 5);
                toast(res.ok ? "Нанято воинов: " + res.count + "." : res.why);
                afterAction();
                showProvince(id);
                return;
            case "develop":
                buildToast(C.startBuild(G, G.player, id, "develop"), "Город растёт");
                afterAction();
                showProvince(id);
                return;
            case "fortify":
                buildToast(C.startBuild(G, G.player, id, "fort"), "Стены строятся");
                afterAction();
                showProvince(id);
                return;
            case "mine":
                buildToast(C.startBuild(G, G.player, id, "mine"), "Рудник строится");
                afterAction();
                showProvince(id);
                return;
            case "nation":
                clearSel();
                openSide("nation", nation(id).name, renderNation(id), id);
                if (nation(id).capital >= 0) {
                    keepVisible(nation(id).capital);
                }
                return;
            case "showNation": {
                const own = C.ownedBy(G, id);
                if (own.length) {
                    centerOn(nation(id).capital >= 0 ? nation(id).capital : own[0].id, true);
                }
                return;
            }
            case "diplomacy":
                openSide("diplomacy", "Дипломатия", renderDiplomacy());
                return;
            case "gift":
                res = C.gift(G, G.player, id);
                openSide("nation", nation(id).name, renderNation(id), id);
                showAnswer(res.ok ? "Подарок принят. Отношения теперь " + res.rel + "." : res.why, res.ok);
                afterAction();
                return;
            case "alliance": {
                const ans = C.aiAllianceAnswer(G, id, G.player);
                if (ans.yes) {
                    C.makeAlliance(G, G.player, id);
                }
                openSide("nation", nation(id).name, renderNation(id), id);
                showAnswer(ans.why, ans.yes);
                afterAction();
                return;
            }
            case "nap": {
                const ans = C.aiNapAnswer(G, id, G.player);
                if (ans.yes) {
                    C.makeNap(G, G.player, id);
                }
                openSide("nation", nation(id).name, renderNation(id), id);
                showAnswer(ans.why, ans.yes);
                afterAction();
                return;
            }
            case "peace": {
                const ans = C.aiPeaceAnswer(G, id, G.player);
                if (ans.yes) {
                    C.makePeace(G, G.player, id);
                }
                openSide("nation", nation(id).name, renderNation(id), id);
                showAnswer(ans.yes ? "Мир заключён. " + ans.why : ans.why, ans.yes);
                afterAction();
                return;
            }
            case "war":
                confirmWar(id);
                return;
            case "breakAlliance":
                res = C.breakAlliance(G, G.player, id);
                openSide("nation", nation(id).name, renderNation(id), id);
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

    function afterAction() {
        updateHud();
        save();
        draw();
        if (G.ended) {
            showEnd();
        }
    }

    document.querySelectorAll("[data-panel]").forEach(function (b) {
        b.addEventListener("click", function () {
            const kind = b.getAttribute("data-panel");
            if (sidePanel === kind) {
                closeSide();
                return;
            }
            clearSel();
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
       ВЕРХНЯЯ ПАНЕЛЬ И ВРЕМЯ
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
        els.hudYear.textContent = dateText();
        els.hudGold.innerHTML = fmt(n.gold) + ' <small class="' + (eco.net >= 0 ? "pos" : "neg") + '">' + signed(eco.net) + "</small>";
        els.hudArmy.textContent = fmt(C.strength(G, G.player));
        els.hudMan.textContent = fmt(n.manpower);
        els.hudStab.textContent = Math.round(n.stability);
        els.hudStab.className = n.stability < 25 ? "neg" : "";
        els.hud.classList.toggle("at-war", C.enemiesOf(G, G.player).length > 0);
        updateSpeedButtons();
    }

    function updateSpeedButtons() {
        els.pause.classList.toggle("active", paused);
        els.pause.textContent = paused ? "▶" : "❚❚";
        els.pause.setAttribute("aria-label", paused ? "Пустить время" : "Пауза");
        els.pause.title = paused ? "Пустить время (пробел)" : "Пауза (пробел)";
        document.querySelectorAll("[data-speed]").forEach(function (b) {
            b.classList.toggle("active", !paused && Number(b.getAttribute("data-speed")) === speed);
        });
        els.hud.classList.toggle("is-paused", paused);
    }

    function setPaused(v) {
        paused = v;
        if (v) {
            save();
        }
        updateSpeedButtons();
    }

    els.pause.addEventListener("click", function () {
        setPaused(!paused);
    });

    document.querySelectorAll("[data-speed]").forEach(function (b) {
        b.addEventListener("click", function () {
            speed = Number(b.getAttribute("data-speed"));
            setPaused(false);
        });
    });

    document.addEventListener("keydown", function (e) {
        const tag = e.target && e.target.tagName;
        if (mode === "play" && e.code === "Space" && els.overlay.hidden && tag !== "INPUT" && tag !== "BUTTON" && tag !== "TEXTAREA" && tag !== "A") {
            e.preventDefault();
            setPaused(!paused);
        }
        if (e.key === "Escape") {
            if (!els.overlay.hidden && mode !== "none" && !els.dialog.querySelector("#sNew")) {
                closeDialog();
            } else if (sel) {
                clearSel();
                paintHighlight();
            }
        }
    });

    // События из движка: сражения, стройки, правители
    function processEvents() {
        const ev = G.events.splice(0, G.events.length);
        const meId = G.player;
        ev.forEach(function (e) {
            if (e.type === "battle") {
                fx.push({ pid: e.pid, t: performance.now(), mine: e.attacker === meId || e.defender === meId });
                if (fx.length > 40) {
                    fx.shift();
                }
                const p = G.provinces[e.pid];
                if (e.attacker === meId) {
                    toast(e.won ? "Победа! " + p.name + " теперь ваша." : "Наше войско разбито у " + p.name + ".");
                } else if (e.defender === meId) {
                    toast(e.won ? "Мы потеряли " + p.name + "." : "Атака на " + p.name + " отбита.");
                }
            } else if (e.type === "built" && e.owner === meId) {
                const p = G.provinces[e.pid];
                const what = e.what === "develop" ? "город вырос" : e.what === "fort" ? "стены построены" : "рудник построен";
                toast(p.name + ": " + what + ".");
            } else if (e.type === "ruler" && e.nation === meId) {
                toast("Новый правитель: " + C.RULER_TITLE[me().gov] + " " + me().ruler.name + ".");
            }
        });
        if (ev.length) {
            draw();
        }
    }

    let pendingSeen = 0;
    let lastMonth = -1;
    let lastTime = 0;
    let acc = 0;

    function frame(t) {
        requestAnimationFrame(frame);
        const dt = Math.min(250, t - (lastTime || t));
        lastTime = t;
        if (!G) {
            return;
        }
        // Плавная подсветка страны
        if (Math.abs(spot.alpha - spot.target) > 0.01) {
            spot.alpha += (spot.target - spot.alpha) * Math.min(1, dt / 120);
            needDraw = true;
        } else if (spot.alpha !== spot.target) {
            spot.alpha = spot.target;
            needDraw = true;
        }
        if (mode === "play" && !paused && !G.ended && els.overlay.hidden) {
            acc += dt;
            const step = DAY_MS[speed];
            let n = 0;
            while (acc >= step && n < 10) {
                acc -= step;
                C.advanceDay(G);
                n++;
                if (G.ended || G.pending.length > pendingSeen) {
                    break;
                }
            }
            if (n >= 10) {
                acc = 0;
            }
            if (n) {
                needDraw = true;
                processEvents();
                if (G.mapDirty) {
                    paintMap();
                }
                updateHud();
                if (G.month !== lastMonth) {
                    lastMonth = G.month;
                    refreshSide();
                }
                if (sel && sel.kind === "army" && !armyById(sel.id)) {
                    clearSel();
                }
                if (performance.now() - lastSave > 5000) {
                    save();
                }
                if (G.ended) {
                    setPaused(true);
                    showEnd();
                } else if (G.pending.length > pendingSeen) {
                    showPending();
                }
            }
        }
        pendingSeen = Math.min(pendingSeen, G.pending.length);
        if (fx.length) {
            needDraw = true;
        }
        if (needDraw) {
            drawNow();
        }
    }
    requestAnimationFrame(frame);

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
        pendingSeen = G.pending.length;
        if (!G.pending.length) {
            return;
        }
        let html = "<h3>Послы ждут ответа</h3><p class='g-note'>Время стоит, пока вы не ответите.</p>";
        G.pending.forEach(function (r, i) {
            html += '<div class="g-request">' + flag(r.from) + "<p>" + requestText(r) + "</p>" +
                '<div class="g-dialog-buttons"><button class="g-btn" data-req="' + i + '" data-yes="0">Отказать</button>' +
                '<button class="g-btn g-primary" data-req="' + i + '" data-yes="1">' + (r.type === "call" ? "Вступить" : "Принять") + "</button></div></div>";
        });
        openDialog(html);
        els.dialog.querySelectorAll("[data-req]").forEach(function (b) {
            b.addEventListener("click", function () {
                C.answerRequest(G, Number(b.getAttribute("data-req")), b.getAttribute("data-yes") === "1");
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
        html += "</div><p class='g-note'>Игра сохраняется сама, только в этом браузере. Пока открыто меню, время стоит.</p>";
        openDialog(html);
        $("mHelp").addEventListener("click", showHelp);
        $("mNew").addEventListener("click", function () {
            showStart(true);
        });
        $("mClose").addEventListener("click", closeDialog);
    });

    function showHelp() {
        const html = "<h3>Как играть</h3>" +
            "<p><b>Время.</b> Оно идёт само. Кнопки наверху: пауза и скорость 1×, 2×, 3×, 5×. Пробел ставит паузу. Пока открыто окно, время стоит.</p>" +
            "<p><b>Войска.</b> Нажмите на число своего войска на карте, а потом туда, куда идти (на ПК можно правой кнопкой мыши). Перед кликом видны путь, дни и шансы. Войско идёт несколько дней, его флажок видно на карте. Чужие войска тоже ходят.</p>" +
            "<p><b>Войны.</b> Вольные земли можно занимать сразу. Чтобы напасть на страну, сначала объявите ей войну в «Дипломатии». Горы, холмы, лес и стены помогают защитникам.</p>" +
            "<p><b>Море не дорога.</b> Войско можно перевезти с берега на берег, но это стоит монет, а высадка слабее обычной атаки.</p>" +
            "<p><b>Города и стройки.</b> Нажмите на свою провинцию: можно нанять воинов, расширить город, построить стены или рудник. Стройка идёт несколько месяцев. Приблизьте карту, чтобы видеть дома, стены и леса строек.</p>" +
            "<p><b>Ресурсы.</b> В некоторых провинциях есть железо (серый знак), золото (жёлтый) или алмазы (голубой). Рудник приносит монеты, а железо ещё и усиливает войско.</p>" +
            "<p><b>Дипломатия.</b> Выберите страну: она засветится, остальные потемнеют. Там видно правителя, строй и экономику. Подарки улучшают отношения, союзники защищают друг друга, пакт запрещает нападать.</p>" +
            "<p><b>Держава.</b> Порядок падает в войнах и в слишком большой стране. Если он ниже 25, провинции могут восстать. Правители стареют и сменяются, в республиках бывают выборы.</p>" +
            '<div class="g-dialog-buttons"><button class="g-btn g-primary" id="hClose">Понятно</button></div>';
        openDialog(html, true);
        $("hClose").addEventListener("click", closeDialog);
    }

    // Начальный экран
    function showStart(fromMenu) {
        setPaused(true);
        const saved = !fromMenu && hasSave();
        let html = '<div class="g-title">Столетия</div>' +
            '<p class="g-sub">Геополитическая стратегия в придуманном мире. Материки и моря, державы и правители, ' +
            "города, рудники, войны и союзы. Время идёт само.</p>";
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
        html += '<div class="g-group">Режим</div><div class="g-sizes two">';
        html += '<button class="g-size-btn active" data-mode="century"><b>Столетие</b><small>сто лет, потом итоги</small></button>';
        html += '<button class="g-size-btn" data-mode="sandbox"><b>Песочница</b><small>без конца, стройте и воюйте</small></button>';
        html += "</div>";
        html += '<button class="g-btn ' + (saved ? "" : "g-primary ") + 'g-wide" id="sNew">Создать новый мир</button>';
        if (saved) {
            html += '<p class="g-note">Новый мир заменит сохранённую игру.</p>';
        }
        html += '<button class="g-btn g-link" id="sHelp">Как играть</button>';
        openDialog(html);
        let size = "medium";
        let sandbox = false;
        els.dialog.querySelectorAll("[data-size]").forEach(function (b) {
            b.addEventListener("click", function () {
                size = b.getAttribute("data-size");
                els.dialog.querySelectorAll("[data-size]").forEach(function (x) {
                    x.classList.toggle("active", x === b);
                });
            });
        });
        els.dialog.querySelectorAll("[data-mode]").forEach(function (b) {
            b.addEventListener("click", function () {
                sandbox = b.getAttribute("data-mode") === "sandbox";
                els.dialog.querySelectorAll("[data-mode]").forEach(function (x) {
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
                newWorld(size, sandbox);
            }, 30);
        });
        $("sHelp").addEventListener("click", showHelp);
    }

    function newWorld(size, sandbox) {
        const seed = Math.floor(Math.random() * 2147483647);
        G = C.createGame(seed, size, 1000 + Math.floor(Math.random() * 6) * 100);
        G.sandbox = Boolean(sandbox);
        prepareBase();
        paintMap();
        mode = "pick";
        pickNation = -1;
        selected = -1;
        sel = null;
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
            html += rulerBlock(pickNation);
            html += row("Строй", esc(C.GOVS[n.gov].name) + " · " + esc(C.GOVS[n.gov].note));
            html += row("Провинции", C.ownedBy(G, pickNation).length);
            html += row("Войско", fmt(C.strength(G, pickNation)));
            html += row("Столица", esc(G.provinces[n.capital].name));
            const res = C.ownedBy(G, pickNation).filter(function (p) { return p.res; }).map(function (p) { return C.RESOURCES[p.res].name.toLowerCase(); });
            html += row("Ресурсы", res.length ? esc(res.join(", ")) : "нет");
            const nbs = G.nations.filter(function (m) { return m.alive && m.id !== pickNation && C.areNeighbors(G, pickNation, m.id); }).map(function (m) { return m.name; });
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
            setSpot(pickNation);
            centerOn(nation(pickNation).capital, true);
            showPickPanel();
        });
        $("pickNewWorld").addEventListener("click", function () {
            showStart(true);
        });
    }

    function startAs(id) {
        if (G.player >= 0 && G.nations[G.player]) {
            G.nations[G.player].isPlayer = false;
        }
        G.player = id;
        G.nations[id].isPlayer = true;
        G.ended = null;
        C.addLog(G, "Вы правите: " + G.nations[id].name + ".", "info", [id]);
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
        sel = null;
        els.hint.hidden = true;
        els.sideClose.hidden = false;
        closeSide();
        setSpot(-1);
        spot.alpha = 0;
        setPaused(true);
        lastMonth = G.month;
        pendingSeen = 0;
        updateHud();
        resizeCanvas();
        startView(me().capital);
        paintHighlight();
        save();
        toast("Время на паузе. Нажмите 1×, чтобы оно пошло.");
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
        if (end.type === "defeat") {
            html += '<button class="g-btn" id="eOther">Играть за другую страну</button>';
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
        if ($("eOther")) {
            $("eOther").addEventListener("click", function () {
                G.ended = null;
                closeDialog();
                mode = "pick";
                els.hud.hidden = true;
                pickNation = -1;
                clearSel();
                showPickPanel();
                els.hint.innerHTML = "Выберите державу: нажмите на страну на карте.";
                els.hint.hidden = false;
            });
        }
        $("eNew").addEventListener("click", function () {
            try {
                localStorage.removeItem(SAVE_KEY);
            } catch (e) {}
            showStart(true);
        });
    }

    /* ---------- Запуск ---------- */

    resizeCanvas();
    showStart(false);
})();
