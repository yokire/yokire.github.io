/*
    «СТОЛЕТИЯ» — ДВИЖОК ИГРЫ

    Здесь только правила, без кнопок и рисования:
    - создание придуманного мира (материки, моря, провинции, страны);
    - экономика, войска, сражения;
    - дипломатия: отношения, союзы, пакты, войны, мир;
    - внутренняя политика: порядок в стране, курс, мятежи;
    - ИИ соперников.
    Рисует и показывает всё это файл centuries.js.

    Мир создаётся из «зерна» (seed): одно и то же зерно всегда даёт
    одну и ту же карту, поэтому в сохранение карта не попадает.
*/

(function () {
    "use strict";

    /* =====================================================
       СЛУЧАЙНЫЕ ЧИСЛА И ШУМ ДЛЯ РЕЛЬЕФА
       ===================================================== */

    // Генератор случайных чисел по зерну (mulberry32)
    function makeRng(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function makeNoise(rng) {
        const size = 256;
        const perm = new Uint8Array(size * 2);
        const vals = new Float32Array(size);
        for (let i = 0; i < size; i++) {
            perm[i] = i;
            vals[i] = rng();
        }
        for (let i = size - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const t = perm[i];
            perm[i] = perm[j];
            perm[j] = t;
        }
        for (let i = 0; i < size; i++) {
            perm[size + i] = perm[i];
        }
        function lattice(x, y) {
            return vals[perm[(perm[x & 255] + y) & 511] & 255];
        }
        function smooth(t) {
            return t * t * (3 - 2 * t);
        }
        function noise(x, y) {
            const xi = Math.floor(x);
            const yi = Math.floor(y);
            const tx = smooth(x - xi);
            const ty = smooth(y - yi);
            const a = lattice(xi, yi);
            const b = lattice(xi + 1, yi);
            const c = lattice(xi, yi + 1);
            const d = lattice(xi + 1, yi + 1);
            return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
        }
        return function fbm(x, y) {
            let sum = 0;
            let amp = 0.5;
            let freq = 1;
            for (let o = 0; o < 4; o++) {
                sum += noise(x * freq, y * freq) * amp;
                amp *= 0.5;
                freq *= 2.03;
            }
            return sum / 0.9375;
        };
    }

    function pick(rng, list) {
        return list[Math.floor(rng() * list.length)];
    }

    function shuffle(list, rnd) {
        const r = rnd || Math.random;
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(r() * (i + 1));
            const t = list[i];
            list[i] = list[j];
            list[j] = t;
        }
        return list;
    }

    /* =====================================================
       ПРИДУМАННЫЕ НАЗВАНИЯ
       ===================================================== */

    const SYL_START = ["Ал", "Бер", "Вал", "Гор", "Дан", "Ел", "Жар", "Зор", "Ил", "Кар", "Лор", "Мир",
        "Нор", "Ор", "Пел", "Рав", "Сол", "Тар", "Ул", "Фер", "Хал", "Шал", "Эр", "Яр", "Вес", "Дор",
        "Кел", "Мар", "Сев", "Тир", "Бра", "Гле", "Дра", "Кра", "Ста", "Тре", "Вла", "Ас", "Об", "Ин"];
    const SYL_MID = ["а", "о", "е", "и", "ан", "ен", "ор", "ар", "ил", "ер", "ав", "ин", "ол", "", "", ""];
    const SYL_END = ["ия", "ов", "ин", "ар", "ад", "ен", "ель", "ор", "ск", "град", "мир", "вин", "ния",
        "ра", "та", "ло", "ан", "он", "ея", "ис", "ум", "ет"];

    function makeNameGen(rng) {
        const used = new Set();
        return function () {
            for (let tries = 0; tries < 50; tries++) {
                const s = pick(rng, SYL_START);
                let m = pick(rng, SYL_MID);
                const e = pick(rng, SYL_END);
                const vowels = "аоеиуыэюяё";
                // Не ставим две гласные подряд на стыке
                if (m && vowels.indexOf(m[0]) >= 0 && vowels.indexOf(s[s.length - 1]) >= 0) {
                    m = m.slice(1);
                }
                let name = s + m + e;
                if (vowels.indexOf(name[name.length - 1]) >= 0 && vowels.indexOf(name[name.length - 2]) >= 0 &&
                    !/(ия|ея|ея)$/.test(name)) {
                    name = name.slice(0, -1);
                }
                if (name.length >= 4 && name.length <= 10 && !used.has(name)) {
                    used.add(name);
                    return name;
                }
            }
            return "Земля" + used.size;
        };
    }

    const GOVS = {
        monarchy: { name: "Монархия", title: "Королевство", note: "Порядок растёт быстрее" },
        republic: { name: "Республика", title: "Республика", note: "Доход больше на 15%" },
        tribes: { name: "Союз племён", title: "Союз племён", note: "Воины дешевле, людей больше" },
        theocracy: { name: "Теократия", title: "Священная земля", note: "Порядок растёт, единоверцы дружнее" }
    };

    const TERRAIN = {
        plains: { name: "Равнина", def: 0, dev: 3 },
        forest: { name: "Лес", def: 0.15, dev: 2 },
        hills: { name: "Холмы", def: 0.3, dev: 2 },
        mountains: { name: "Горы", def: 0.6, dev: 1 }
    };

    const FOCUS = {
        trade: { name: "Торговля", note: "Доход +20%" },
        army: { name: "Армия", note: "Людей для войска в полтора раза больше" },
        order: { name: "Порядок", note: "Порядок растёт на 2 в год" },
        growth: { name: "Рост", note: "Развитие провинций дешевле на 30%" }
    };

    // Ресурсы в провинциях: приносят доход, когда построен рудник
    const RESOURCES = {
        iron: { name: "Железная руда", mine: "Железный рудник", income: 3, cost: 40, note: "доход и сила войска +6% за каждый рудник (до +30%)" },
        gold: { name: "Золото", mine: "Золотой прииск", income: 7, cost: 70, note: "хороший доход" },
        diamond: { name: "Алмазы", mine: "Алмазные копи", income: 13, cost: 110, note: "большой доход" }
    };

    // Стройки идут во времени (в днях)
    const BUILDS = {
        develop: { name: "Город растёт", days: 120 },
        fort: { name: "Строятся стены", days: 180 },
        mine: { name: "Строится рудник", days: 150 }
    };

    const RULER_TITLE = {
        monarchy: "Монарх",
        republic: "Консул",
        tribes: "Вождь",
        theocracy: "Первосвященник"
    };

    const TRAITS = {
        commander: { name: "Полководец", note: "войска в бою сильнее на 10%" },
        builder: { name: "Строитель", note: "стройки быстрее на 25%" },
        treasurer: { name: "Казначей", note: "доход больше на 10%" },
        peacemaker: { name: "Миротворец", note: "порядок растёт быстрее" }
    };

    const PERSON_A = ["Ар", "Бо", "Ве", "Да", "Ел", "За", "Ил", "Ка", "Ле", "Ми", "Но", "Ор", "Ра", "Се", "Та",
        "Ул", "Фе", "Эр", "Яр", "Ви", "Го", "Лу", "Ти", "Мо"];
    const PERSON_B = ["вин", "дар", "мир", "слав", "рон", "лен", "тан", "гор", "мар", "вет", "рис", "дем",
        "сан", "нор", "вид", "лан", "рет", "мон"];

    function makeRuler(G, n, rng, ageMin, ageMax) {
        const r = rng || Math.random;
        const base = PERSON_A[Math.floor(r() * PERSON_A.length)] + PERSON_B[Math.floor(r() * PERSON_B.length)];
        n.names = n.names || {};
        n.names[base] = (n.names[base] || 0) + 1;
        const num = n.names[base];
        const romans = ["", "", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];
        const keys = Object.keys(TRAITS);
        return {
            name: base + (num < romans.length ? romans[num] : " " + num),
            born: G.year - Math.floor((ageMin || 20) + r() * ((ageMax || 50) - (ageMin || 20))),
            since: G.year,
            trait: keys[Math.floor(r() * keys.length)]
        };
    }

    const SIZES = {
        small: { name: "Малый", w: 760, h: 480, provinces: 95, nations: 9, continents: 3 },
        medium: { name: "Средний", w: 900, h: 560, provinces: 150, nations: 14, continents: 4 },
        large: { name: "Большой", w: 1080, h: 680, provinces: 220, nations: 20, continents: 5 }
    };

    /* =====================================================
       СОЗДАНИЕ МИРА
       ===================================================== */

    function generateGeography(seed, sizeKey) {
        const size = SIZES[sizeKey] || SIZES.medium;
        const rng = makeRng(seed);
        const W = size.w;
        const H = size.h;
        const N = W * H;
        const fbm = makeNoise(rng);

        // Материки: несколько «пятен» суши, разнесённых по карте, плюс шум,
        // чтобы берега были неровными. Между пятнами прорезаются проливы.
        const conts = [];
        const k = size.continents + Math.floor(rng() * 2);
        for (let i = 0; i < k; i++) {
            let bestP = null;
            let bestD = -1;
            for (let t = 0; t < 30; t++) {
                const cx = W * (0.16 + rng() * 0.68);
                const cy = H * (0.2 + rng() * 0.6);
                let dmin = Infinity;
                conts.forEach(function (c) {
                    dmin = Math.min(dmin, Math.hypot((cx - c.x) / W, (cy - c.y) / H));
                });
                if (dmin > bestD) {
                    bestD = dmin;
                    bestP = { x: cx, y: cy };
                }
            }
            conts.push({
                x: bestP.x,
                y: bestP.y,
                r: W * (0.12 + rng() * 0.07),
                sx: 0.75 + rng() * 0.6,
                sy: 0.75 + rng() * 0.6
            });
        }
        const elev = new Float32Array(N);
        const scale = 6 / W;
        const edge = W * 0.12;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                let best = -9;
                let second = -9;
                for (let c = 0; c < conts.length; c++) {
                    const ct = conts[c];
                    const dx = (x - ct.x) / ct.sx;
                    const dy = (y - ct.y) / ct.sy;
                    const v = 1 - Math.sqrt(dx * dx + dy * dy) / ct.r;
                    if (v > best) {
                        second = best;
                        best = v;
                    } else if (v > second) {
                        second = v;
                    }
                }
                const n = fbm(x * scale, y * scale);
                let e = best + (n - 0.5) * 1.15;
                // Пролив там, где два материка почти одинаково близко
                const gap = best - second;
                if (gap < 0.3) {
                    e -= (1 - gap / 0.3) * 0.45;
                }
                const d = Math.min(x, y, W - 1 - x, H - 1 - y);
                if (d < edge) {
                    const f = 1 - d / edge;
                    e -= f * f * 1.6;
                }
                elev[y * W + x] = e;
            }
        }

        // Порог суши: примерно 42% карты
        const sample = [];
        for (let i = 0; i < N; i += 37) {
            sample.push(elev[i]);
        }
        sample.sort(function (a, b) { return a - b; });
        const thr = sample[Math.floor(sample.length * 0.58)];
        const land = new Uint8Array(N);
        let landCount = 0;
        for (let i = 0; i < N; i++) {
            if (elev[i] > thr) {
                land[i] = 1;
                landCount++;
            }
        }

        // Точки-центры провинций (на суше) и морей (на воде)
        const s = Math.sqrt(landCount / size.provinces) * 0.97;
        const seaS = s * 2.6;

        function jitterPoints(step, wantLand) {
            const pts = [];
            for (let gy = 0; gy < H / step; gy++) {
                for (let gx = 0; gx < W / step; gx++) {
                    const x = Math.floor((gx + 0.5 + (rng() - 0.5) * 0.85) * step);
                    const y = Math.floor((gy + 0.5 + (rng() - 0.5) * 0.85) * step);
                    if (x < 0 || y < 0 || x >= W || y >= H) {
                        continue;
                    }
                    if (land[y * W + x] === (wantLand ? 1 : 0)) {
                        pts.push({ x: x, y: y });
                    }
                }
            }
            return pts;
        }

        const landSeeds = jitterPoints(s, true);
        const seaSeeds = jitterPoints(seaS, false);

        // Каждую клетку отдаём ближайшему центру того же типа
        function assign(seeds, step, isLand, out) {
            const bw = Math.ceil(W / step) + 1;
            const bh = Math.ceil(H / step) + 1;
            const buckets = new Array(bw * bh);
            seeds.forEach(function (p, i) {
                const b = Math.floor(p.y / step) * bw + Math.floor(p.x / step);
                (buckets[b] = buckets[b] || []).push(i);
            });
            const maxD = (step * 2.4) * (step * 2.4);
            for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                    const idx = y * W + x;
                    if (land[idx] !== (isLand ? 1 : 0)) {
                        continue;
                    }
                    const bx = Math.floor(x / step);
                    const by = Math.floor(y / step);
                    let best = -1;
                    let bestD = Infinity;
                    for (let oy = -2; oy <= 2; oy++) {
                        const yy = by + oy;
                        if (yy < 0 || yy >= bh) {
                            continue;
                        }
                        for (let ox = -2; ox <= 2; ox++) {
                            const xx = bx + ox;
                            if (xx < 0 || xx >= bw) {
                                continue;
                            }
                            const list = buckets[yy * bw + xx];
                            if (!list) {
                                continue;
                            }
                            for (let j = 0; j < list.length; j++) {
                                const p = seeds[list[j]];
                                const dx = p.x - x;
                                const dy = p.y - y;
                                const dd = dx * dx + dy * dy;
                                if (dd < bestD) {
                                    bestD = dd;
                                    best = list[j];
                                }
                            }
                        }
                    }
                    if (isLand && (best < 0 || bestD > maxD)) {
                        // Крошечный клочок суши вдали от всех: пусть будет морем
                        land[idx] = 0;
                        out[idx] = -1;
                        continue;
                    }
                    if (best < 0) {
                        // Запасной путь: ищем по всем морям
                        for (let j = 0; j < seeds.length; j++) {
                            const dx = seeds[j].x - x;
                            const dy = seeds[j].y - y;
                            const dd = dx * dx + dy * dy;
                            if (dd < bestD) {
                                bestD = dd;
                                best = j;
                            }
                        }
                    }
                    out[idx] = best;
                }
            }
        }

        const provOf = new Int32Array(N).fill(-1);
        const seaOf = new Int32Array(N).fill(-1);
        assign(landSeeds, s, true, provOf);
        assign(seaSeeds, seaS, false, seaOf);

        // Клетки суши, ставшие морем, отдаём соседнему морю
        function fillSea() {
            let left = true;
            let guard = 0;
            while (left && guard++ < 50) {
                left = false;
                for (let i = 0; i < N; i++) {
                    if (land[i] || seaOf[i] >= 0) {
                        continue;
                    }
                    const x = i % W;
                    const nb = [i - 1, i + 1, i - W, i + W];
                    let found = -1;
                    for (let j = 0; j < 4; j++) {
                        const q = nb[j];
                        if (q < 0 || q >= N || (j < 2 && Math.floor(q / W) !== Math.floor(i / W))) {
                            continue;
                        }
                        if (!land[q] && seaOf[q] >= 0) {
                            found = seaOf[q];
                            break;
                        }
                    }
                    if (found >= 0) {
                        seaOf[i] = found;
                    } else {
                        left = true;
                    }
                    void x;
                }
            }
        }
        fillSea();

        // Размер провинций и соседи
        function measure(count) {
            const cells = new Int32Array(count);
            const nbs = [];
            for (let i = 0; i < count; i++) {
                nbs.push(new Set());
            }
            for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                    const i = y * W + x;
                    const p = provOf[i];
                    if (p < 0) {
                        continue;
                    }
                    cells[p]++;
                    if (x + 1 < W) {
                        const q = provOf[i + 1];
                        if (q >= 0 && q !== p) {
                            nbs[p].add(q);
                            nbs[q].add(p);
                        }
                    }
                    if (y + 1 < H) {
                        const q = provOf[i + W];
                        if (q >= 0 && q !== p) {
                            nbs[p].add(q);
                            nbs[q].add(p);
                        }
                    }
                }
            }
            return { cells: cells, nbs: nbs };
        }

        // Слишком маленькие провинции присоединяем к соседям
        let count = landSeeds.length;
        let m = measure(count);
        const avg = landCount / Math.max(1, count);
        const remap = new Int32Array(count);
        for (let i = 0; i < count; i++) {
            remap[i] = i;
        }
        const order = [];
        for (let i = 0; i < count; i++) {
            order.push(i);
        }
        order.sort(function (a, b) { return m.cells[a] - m.cells[b]; });
        function root(i) {
            while (remap[i] !== i) {
                i = remap[i];
            }
            return i;
        }
        const size2 = Array.from(m.cells);
        order.forEach(function (p) {
            if (size2[root(p)] === 0 || root(p) !== p) {
                return;
            }
            if (size2[p] >= avg * 0.4) {
                return;
            }
            let bestN = -1;
            let bestSize = Infinity;
            m.nbs[p].forEach(function (q) {
                const r = root(q);
                if (r !== p && size2[r] < bestSize) {
                    bestSize = size2[r];
                    bestN = r;
                }
            });
            if (bestN >= 0) {
                remap[p] = bestN;
                size2[bestN] += size2[p];
                size2[p] = 0;
            } else if (size2[p] < avg * 0.15) {
                remap[p] = -1;
            }
        });

        // Новые номера по порядку
        const newId = new Int32Array(count).fill(-1);
        let next = 0;
        for (let i = 0; i < count; i++) {
            if (remap[i] === i && m.cells[i] > 0) {
                newId[i] = next++;
            }
        }
        for (let i = 0; i < N; i++) {
            const p = provOf[i];
            if (p < 0) {
                continue;
            }
            let r = p;
            while (r >= 0 && remap[r] !== r) {
                r = remap[r];
            }
            if (r < 0 || newId[r] < 0) {
                provOf[i] = -1;
                land[i] = 0;
                seaOf[i] = -1;
            } else {
                provOf[i] = newId[r];
            }
        }
        fillSea();
        count = next;
        m = measure(count);

        // Списки клеток каждой провинции (нужны для подсветки)
        const offsets = new Int32Array(count + 1);
        for (let p = 0; p < count; p++) {
            offsets[p + 1] = offsets[p] + m.cells[p];
        }
        const cellList = new Int32Array(offsets[count]);
        const fillPos = offsets.slice(0, count);
        const sumX = new Float64Array(count);
        const sumY = new Float64Array(count);
        const sumE = new Float64Array(count);
        for (let i = 0; i < N; i++) {
            const p = provOf[i];
            if (p >= 0) {
                cellList[fillPos[p]++] = i;
                sumX[p] += i % W;
                sumY[p] += Math.floor(i / W);
                sumE[p] += elev[i];
            }
        }

        // Моря, берега и соседство морей
        const seaCount = seaSeeds.length;
        const seaCoast = [];
        const seaNb = [];
        const seaSumX = new Float64Array(seaCount);
        const seaSumY = new Float64Array(seaCount);
        const seaCells = new Int32Array(seaCount);
        for (let i = 0; i < seaCount; i++) {
            seaCoast.push(new Set());
            seaNb.push(new Set());
        }
        const provSea = [];
        for (let i = 0; i < count; i++) {
            provSea.push(new Set());
        }
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const i = y * W + x;
                const z = seaOf[i];
                if (z >= 0) {
                    seaSumX[z] += x;
                    seaSumY[z] += y;
                    seaCells[z]++;
                }
                const right = x + 1 < W ? i + 1 : -1;
                const down = y + 1 < H ? i + W : -1;
                [right, down].forEach(function (q) {
                    if (q < 0) {
                        return;
                    }
                    const a = provOf[i];
                    const b = provOf[q];
                    const za = seaOf[i];
                    const zb = seaOf[q];
                    if (a >= 0 && zb >= 0) {
                        provSea[a].add(zb);
                        seaCoast[zb].add(a);
                    } else if (b >= 0 && za >= 0) {
                        provSea[b].add(za);
                        seaCoast[za].add(b);
                    } else if (za >= 0 && zb >= 0 && za !== zb) {
                        seaNb[za].add(zb);
                        seaNb[zb].add(za);
                    }
                });
            }
        }

        // Морские пути между берегами: через одно море или два соседних.
        // Море не дорога: высадка с кораблей слабее и стоит денег
        const seaLinks = [];
        for (let i = 0; i < count; i++) {
            seaLinks.push(new Map());
        }
        function link(a, b, cost) {
            if (a === b || m.nbs[a].has(b)) {
                return;
            }
            const old = seaLinks[a].get(b);
            if (old === undefined || cost < old) {
                seaLinks[a].set(b, cost);
                seaLinks[b].set(a, cost);
            }
        }
        for (let z = 0; z < seaCount; z++) {
            const coast = Array.from(seaCoast[z]);
            for (let i = 0; i < coast.length; i++) {
                for (let j = i + 1; j < coast.length; j++) {
                    link(coast[i], coast[j], 1);
                }
            }
            seaNb[z].forEach(function (z2) {
                if (z2 < z) {
                    return;
                }
                seaCoast[z].forEach(function (a) {
                    seaCoast[z2].forEach(function (b) {
                        link(a, b, 2);
                    });
                });
            });
        }

        // Оставляем только несколько ближайших путей из каждой провинции,
        // без коротких прыжков вдоль своего берега (туда проще дойти по суше)
        const keep = [];
        for (let p = 0; p < count; p++) {
            const near2 = new Set();
            m.nbs[p].forEach(function (q) {
                near2.add(q);
                m.nbs[q].forEach(function (r) {
                    near2.add(r);
                });
            });
            const px = sumX[p] / m.cells[p];
            const py = sumY[p] / m.cells[p];
            const cand = Array.from(seaLinks[p].keys())
                .filter(function (q) { return !near2.has(q); })
                .map(function (q) {
                    return { q: q, d: Math.hypot(sumX[q] / m.cells[q] - px, sumY[q] / m.cells[q] - py) };
                })
                .sort(function (a, b) { return a.d - b.d; })
                .slice(0, 4);
            keep.push(new Set(cand.map(function (c) { return c.q; })));
        }
        for (let p = 0; p < count; p++) {
            Array.from(seaLinks[p].keys()).forEach(function (q) {
                if (!keep[p].has(q) && !keep[q].has(p)) {
                    seaLinks[p].delete(q);
                }
            });
        }

        // Рельеф провинций
        const avgE = [];
        for (let p = 0; p < count; p++) {
            avgE.push({ p: p, e: sumE[p] / m.cells[p] });
        }
        avgE.sort(function (a, b) { return b.e - a.e; });
        const terrain = new Array(count);
        avgE.forEach(function (it, rank) {
            const q = rank / count;
            if (q < 0.1) {
                terrain[it.p] = "mountains";
            } else if (q < 0.27) {
                terrain[it.p] = "hills";
            } else {
                terrain[it.p] = null;
            }
        });
        const nameGen = makeNameGen(rng);
        const provinces = [];
        for (let p = 0; p < count; p++) {
            let t = terrain[p];
            if (!t) {
                const n = fbm(sumX[p] / m.cells[p] * scale * 3 + 40, sumY[p] / m.cells[p] * scale * 3 + 40);
                t = n > 0.56 ? "forest" : "plains";
            }
            const cx = sumX[p] / m.cells[p];
            const cy = sumY[p] / m.cells[p];
            // Точка для подписи: клетка провинции ближе всего к центру
            let lx = cx;
            let ly = cy;
            const ci = Math.round(cy) * W + Math.round(cx);
            if (provOf[ci] !== p) {
                let bestD = Infinity;
                for (let j = offsets[p]; j < offsets[p + 1]; j++) {
                    const c = cellList[j];
                    const dx = c % W - cx;
                    const dy = Math.floor(c / W) - cy;
                    const dd = dx * dx + dy * dy;
                    if (dd < bestD) {
                        bestD = dd;
                        lx = c % W;
                        ly = Math.floor(c / W);
                    }
                }
            }
            const dev = Math.max(1, Math.min(5, TERRAIN[t].dev + (rng() < 0.3 ? 1 : 0) - (rng() < 0.2 ? 1 : 0)));
            provinces.push({
                id: p,
                name: nameGen(),
                terrain: t,
                cells: m.cells[p],
                x: Math.round(lx),
                y: Math.round(ly),
                nb: Array.from(m.nbs[p]),
                sea: Array.from(provSea[p]),
                coastal: provSea[p].size > 0,
                links: Array.from(seaLinks[p].entries()).map(function (e) { return { to: e[0], cost: e[1] }; }),
                dev: dev,
                fort: 0,
                owner: -1,
                army: 0,
                ready: 0
            });
        }

        const seaKinds = ["Море", "Море", "Залив", "Пролив", "Море"];
        const seas = [];
        for (let z = 0; z < seaCount; z++) {
            seas.push({
                id: z,
                name: pick(rng, seaKinds) + " " + nameGen(),
                x: seaCells[z] ? Math.round(seaSumX[z] / seaCells[z]) : 0,
                y: seaCells[z] ? Math.round(seaSumY[z] / seaCells[z]) : 0,
                coast: Array.from(seaCoast[z])
            });
        }

        return {
            W: W,
            H: H,
            thr: thr,
            elev: elev,
            land: land,
            provOf: provOf,
            seaOf: seaOf,
            offsets: offsets,
            cellList: cellList,
            provinces: provinces,
            seas: seas,
            rng: rng,
            nameGen: nameGen
        };
    }

    function hslToHex(h, s, l) {
        s /= 100;
        l /= 100;
        const k = function (n) { return (n + h / 30) % 12; };
        const a = s * Math.min(l, 1 - l);
        const f = function (n) {
            return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
        };
        const toHex = function (x) {
            return Math.round(x * 255).toString(16).padStart(2, "0");
        };
        return "#" + toHex(f(0)) + toHex(f(8)) + toHex(f(4));
    }

    function nationTitle(gov, base) {
        return GOVS[gov].title + " " + base;
    }

    function makeNation(G, id, base, gov, rng) {
        const hue = (id * 137.508 + (G.seed % 360)) % 360;
        return {
            id: id,
            base: base,
            name: nationTitle(gov, base),
            gov: gov,
            color: hslToHex(hue, 55 + (id % 3) * 10, 46 + (id % 2) * 8),
            alive: true,
            capital: -1,
            gold: 40,
            manpower: 20,
            stability: 60,
            focus: "trade",
            focusTurn: -10,
            aggr: 0.2 + rng() * 0.7,
            caution: 0.2 + rng() * 0.7,
            isPlayer: false,
            ruler: null
        };
    }

    // Новая игра: мир, страны, отношения
    function createGame(seed, sizeKey, startYear) {
        const geo = generateGeography(seed, sizeKey);
        const size = SIZES[sizeKey] || SIZES.medium;
        const rng = geo.rng;
        const G = {
            version: 1,
            seed: seed,
            size: sizeKey,
            geo: geo,
            provinces: geo.provinces,
            seas: geo.seas,
            nations: [],
            rel: {},
            wars: {},
            allies: {},
            naps: {},
            truces: {},
            turn: 0,
            startYear: startYear || 1000,
            year: startYear || 1000,
            player: -1,
            log: [],
            pending: [],
            ended: null,
            century: false,
            month: 0,
            day: 0,
            armies: [],
            nextArmy: 1,
            sandbox: false,
            events: []
        };
        const P = G.provinces;

        // Участки суши (материки и острова)
        const comp = new Int32Array(P.length).fill(-1);
        const compSize = [];
        P.forEach(function (p) {
            if (comp[p.id] >= 0) {
                return;
            }
            const c = compSize.length;
            let n = 0;
            const stack = [p.id];
            comp[p.id] = c;
            while (stack.length) {
                const q = stack.pop();
                n++;
                P[q].nb.forEach(function (r) {
                    if (comp[r] < 0) {
                        comp[r] = c;
                        stack.push(r);
                    }
                });
            }
            compSize.push(n);
        });

        // Столицы подальше друг от друга, на больших материках
        const candidates = P.filter(function (p) { return compSize[comp[p.id]] >= 5; });
        const caps = [];
        const nCount = Math.min(size.nations, Math.max(3, Math.floor(candidates.length / 4)));
        if (candidates.length) {
            caps.push(candidates[Math.floor(rng() * candidates.length)].id);
        }
        while (caps.length < nCount && caps.length < candidates.length) {
            let best = -1;
            let bestD = -1;
            candidates.forEach(function (p) {
                if (caps.indexOf(p.id) >= 0) {
                    return;
                }
                let dmin = Infinity;
                caps.forEach(function (c) {
                    const dx = P[c].x - p.x;
                    const dy = P[c].y - p.y;
                    dmin = Math.min(dmin, dx * dx + dy * dy);
                });
                dmin *= 0.75 + rng() * 0.5;
                if (dmin > bestD) {
                    bestD = dmin;
                    best = p.id;
                }
            });
            caps.push(best);
        }

        const govKeys = Object.keys(GOVS);
        caps.forEach(function (c, i) {
            const gov = govKeys[Math.floor(rng() * govKeys.length)];
            const n = makeNation(G, i, geo.nameGen(), gov, rng);
            n.ruler = makeRuler(G, n, rng);
            n.capital = c;
            G.nations.push(n);
            P[c].owner = i;
        });

        // Страны растут от столиц, часть земель остаётся вольной
        const targets = G.nations.map(function () { return 3 + Math.floor(rng() * 6); });
        let grew = true;
        while (grew) {
            grew = false;
            G.nations.forEach(function (n, i) {
                const own = P.filter(function (p) { return p.owner === i; });
                if (own.length >= targets[i]) {
                    return;
                }
                const frontier = [];
                own.forEach(function (p) {
                    p.nb.forEach(function (q) {
                        if (P[q].owner === -1) {
                            frontier.push(q);
                        }
                    });
                });
                if (frontier.length) {
                    P[frontier[Math.floor(rng() * frontier.length)]].owner = i;
                    grew = true;
                }
            });
        }

        P.forEach(function (p) {
            if (p.owner >= 0) {
                p.army = 2 + p.dev;
                if (G.nations[p.owner].capital === p.id) {
                    p.army += 6;
                    p.dev = Math.min(6, p.dev + 1);
                    p.fort = 1;
                }
            } else {
                p.army = 1 + p.dev;
            }
            p.ready = p.army;
        });
        assignResources(G);

        // Отношения: соседи настороженнее, одна вера — дружнее
        G.nations.forEach(function (a) {
            G.nations.forEach(function (b) {
                if (a.id >= b.id) {
                    return;
                }
                let r = Math.round(-15 + rng() * 45);
                if (areNeighbors(G, a.id, b.id)) {
                    r -= 10;
                }
                if (a.gov === b.gov) {
                    r += a.gov === "theocracy" ? 20 : 8;
                }
                setRel(G, a.id, b.id, r);
            });
        });

        addLog(G, "Начинается " + romanCentury(G.year) + " век. На карте " + G.nations.length + " держав.", "info");
        return G;
    }

    function romanCentury(year) {
        const c = Math.floor(year / 100) + 1;
        const romans = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
        let n = c;
        let out = "";
        romans.forEach(function (r) {
            while (n >= r[0]) {
                out += r[1];
                n -= r[0];
            }
        });
        return out;
    }

    /* =====================================================
       СОХРАНЕНИЕ
       ===================================================== */

    // Ресурсы раскладываются по зерну мира, поэтому их не нужно хранить
    function assignResources(G) {
        const r = makeRng((G.seed ^ 0x5bd1e995) >>> 0);
        G.provinces.forEach(function (p) {
            const x = r();
            const hilly = p.terrain === "hills" || p.terrain === "mountains";
            p.res = null;
            if (x < (hilly ? 0.07 : 0.025)) {
                p.res = "diamond";
            } else if (x < (hilly ? 0.2 : 0.09)) {
                p.res = "gold";
            } else if (x < (hilly ? 0.45 : 0.24)) {
                p.res = "iron";
            }
            if (p.mine === undefined) {
                p.mine = 0;
            }
            if (p.build === undefined) {
                p.build = null;
            }
        });
    }

    function serialize(G) {
        return JSON.stringify({
            version: 2,
            seed: G.seed,
            size: G.size,
            provinces: G.provinces.map(function (p) {
                const b = p.build;
                return [p.owner, p.army, p.dev, p.fort, p.mine, b ? b.t : 0, b ? b.left : 0, b ? b.total : 0];
            }),
            nations: G.nations,
            rel: G.rel,
            wars: G.wars,
            allies: G.allies,
            naps: G.naps,
            truces: G.truces,
            turn: G.turn,
            startYear: G.startYear,
            year: G.year,
            month: G.month,
            day: G.day,
            armies: G.armies,
            nextArmy: G.nextArmy,
            sandbox: G.sandbox,
            player: G.player,
            log: G.log.slice(-80),
            pending: G.pending,
            ended: G.ended,
            century: G.century
        });
    }

    function deserialize(text) {
        const s = JSON.parse(text);
        if (!s || (s.version !== 1 && s.version !== 2)) {
            throw new Error("save");
        }
        const geo = generateGeography(s.seed, s.size);
        const G = {
            version: 2,
            seed: s.seed,
            size: s.size,
            geo: geo,
            provinces: geo.provinces,
            seas: geo.seas,
            nations: s.nations,
            rel: s.rel,
            wars: s.wars,
            allies: s.allies,
            naps: s.naps,
            truces: s.truces,
            turn: s.turn,
            startYear: s.startYear,
            year: s.year,
            month: s.month || 0,
            day: s.day || 0,
            armies: s.armies || [],
            nextArmy: s.nextArmy || 1,
            sandbox: Boolean(s.sandbox),
            player: s.player,
            log: s.log || [],
            pending: s.pending || [],
            ended: s.ended || null,
            century: Boolean(s.century),
            events: []
        };
        if (s.provinces.length !== G.provinces.length) {
            throw new Error("save");
        }
        s.provinces.forEach(function (d, i) {
            const p = G.provinces[i];
            p.owner = d[0];
            p.army = d[1];
            if (s.version === 1) {
                p.dev = d[3];
                p.fort = d[4];
                p.mine = 0;
                p.build = null;
            } else {
                p.dev = d[2];
                p.fort = d[3];
                p.mine = d[4];
                p.build = d[5] ? { t: d[5], left: d[6], total: d[7] } : null;
            }
            p.ready = p.army;
        });
        assignResources(G);
        G.nations.forEach(function (n) {
            if (!n.ruler) {
                n.ruler = makeRuler(G, n, Math.random);
            }
        });
        return G;
    }

    /* =====================================================
       ОТНОШЕНИЯ И ДОГОВОРЫ
       ===================================================== */

    function key(a, b) {
        return a < b ? a + "|" + b : b + "|" + a;
    }

    function getRel(G, a, b) {
        if (a === b) {
            return 100;
        }
        const v = G.rel[key(a, b)];
        return v === undefined ? 0 : v;
    }

    function setRel(G, a, b, v) {
        G.rel[key(a, b)] = Math.max(-100, Math.min(100, Math.round(v)));
    }

    function addRel(G, a, b, d) {
        setRel(G, a, b, getRel(G, a, b) + d);
    }

    function atWar(G, a, b) {
        return Boolean(G.wars[key(a, b)]);
    }

    function allied(G, a, b) {
        return Boolean(G.allies[key(a, b)]);
    }

    function napUntil(G, a, b) {
        return G.naps[key(a, b)] || 0;
    }

    function truceUntil(G, a, b) {
        return G.truces[key(a, b)] || 0;
    }

    function enemiesOf(G, a) {
        return G.nations.filter(function (n) { return n.alive && n.id !== a && atWar(G, a, n.id); });
    }

    function alliesOf(G, a) {
        return G.nations.filter(function (n) { return n.alive && n.id !== a && allied(G, a, n.id); });
    }

    function ownedBy(G, id) {
        return G.provinces.filter(function (p) { return p.owner === id; });
    }

    function strength(G, id) {
        let s = 0;
        G.provinces.forEach(function (p) {
            if (p.owner === id) {
                s += p.army;
            }
        });
        (G.armies || []).forEach(function (a) {
            if (a.owner === id) {
                s += a.units;
            }
        });
        return s;
    }

    function minesOf(G, id) {
        const m = { iron: 0, gold: 0, diamond: 0, income: 0 };
        G.provinces.forEach(function (p) {
            if (p.owner === id && p.mine && p.res) {
                m[p.res]++;
                m.income += RESOURCES[p.res].income;
            }
        });
        return m;
    }

    // Железо и полководец делают войско сильнее
    function armyBonus(G, id) {
        if (id < 0) {
            return 1;
        }
        const n = G.nations[id];
        let b = 1 + 0.06 * Math.min(5, minesOf(G, id).iron);
        if (n && n.ruler && n.ruler.trait === "commander") {
            b *= 1.1;
        }
        return b;
    }

    function areNeighbors(G, a, b) {
        return G.provinces.some(function (p) {
            if (p.owner !== a) {
                return false;
            }
            return p.nb.some(function (q) { return G.provinces[q].owner === b; }) ||
                p.links.some(function (l) { return G.provinces[l.to].owner === b; });
        });
    }

    function addLog(G, text, kind, about) {
        G.log.push({ year: G.year, text: text, kind: kind || "info", about: about || [] });
        if (G.log.length > 200) {
            G.log.splice(0, G.log.length - 200);
        }
    }

    function involvesPlayer(G, ids) {
        return ids.indexOf(G.player) >= 0;
    }

    /* =====================================================
       ЭКОНОМИКА
       ===================================================== */

    function sumDev(G, id) {
        let s = 0;
        G.provinces.forEach(function (p) {
            if (p.owner === id) {
                s += p.dev;
            }
        });
        return s;
    }

    function economy(G, id) {
        const n = G.nations[id];
        const dev = sumDev(G, id);
        const army = strength(G, id);
        let mult = 1;
        if (n.gov === "republic") {
            mult *= 1.15;
        }
        if (n.focus === "trade") {
            mult *= 1.2;
        }
        if (n.ruler && n.ruler.trait === "treasurer") {
            mult *= 1.1;
        }
        mult *= 0.7 + n.stability * 0.006;
        const mines = minesOf(G, id);
        const income = (dev * 1.6 + mines.income) * mult;
        const upkeep = army * 0.22;
        let mpGain = dev * 0.6;
        if (n.gov === "tribes") {
            mpGain *= 1.3;
        }
        if (n.focus === "army") {
            mpGain *= 1.5;
        }
        return {
            dev: dev,
            mines: mines,
            mineIncome: Math.round(mines.income * mult * 10) / 10,
            income: Math.round(income * 10) / 10,
            upkeep: Math.round(upkeep * 10) / 10,
            net: Math.round((income - upkeep) * 10) / 10,
            mpGain: Math.round(mpGain * 10) / 10,
            mpCap: Math.round(dev * 4)
        };
    }

    function recruitCost(G, id) {
        return G.nations[id].gov === "tribes" ? 2 : 3;
    }

    function developCost(G, id, p) {
        let c = 15 + 15 * p.dev;
        if (G.nations[id].focus === "growth") {
            c = Math.round(c * 0.7);
        }
        return c;
    }

    function fortCost(p) {
        return 25 * (p.fort + 1);
    }

    // Набор войска: до count воинов в своей провинции
    function recruit(G, id, pid, count) {
        const n = G.nations[id];
        const p = G.provinces[pid];
        if (p.owner !== id) {
            return { ok: false, why: "Это не ваша провинция." };
        }
        const cost = recruitCost(G, id);
        let k = Math.min(count, Math.floor(n.gold / cost), Math.floor(n.manpower));
        if (k <= 0) {
            return { ok: false, why: n.gold < cost ? "Не хватает монет." : "Не хватает людей для войска." };
        }
        n.gold -= k * cost;
        n.manpower -= k;
        p.army += k;
        return { ok: true, count: k, cost: k * cost };
    }

    function mineCost(p) {
        return p.res ? RESOURCES[p.res].cost : 0;
    }

    function buildDays(G, id, type) {
        const n = G.nations[id];
        let d = BUILDS[type].days;
        if (n && n.ruler && n.ruler.trait === "builder") {
            d = Math.round(d * 0.75);
        }
        return d;
    }

    // Начать стройку: деньги сразу, готово через несколько месяцев
    function startBuild(G, id, pid, type) {
        const n = G.nations[id];
        const p = G.provinces[pid];
        if (p.owner !== id) {
            return { ok: false, why: "Это не ваша провинция." };
        }
        if (p.build) {
            return { ok: false, why: "Здесь уже идёт стройка." };
        }
        let cost;
        if (type === "develop") {
            if (p.dev >= 6) {
                return { ok: false, why: "Город уже самый большой." };
            }
            cost = developCost(G, id, p);
        } else if (type === "fort") {
            if (p.fort >= 3) {
                return { ok: false, why: "Стены уже самые крепкие." };
            }
            cost = fortCost(p);
        } else if (type === "mine") {
            if (!p.res) {
                return { ok: false, why: "Здесь нет ресурсов." };
            }
            if (p.mine) {
                return { ok: false, why: "Рудник уже есть." };
            }
            cost = mineCost(p);
        } else {
            return { ok: false, why: "Нельзя." };
        }
        if (n.gold < cost) {
            return { ok: false, why: "Не хватает монет: нужно " + cost + "." };
        }
        n.gold -= cost;
        const days = buildDays(G, id, type);
        p.build = { t: type, left: days, total: days };
        return { ok: true, cost: cost, days: days };
    }

    function finishBuild(G, p) {
        const b = p.build;
        p.build = null;
        if (b.t === "develop") {
            p.dev = Math.min(6, p.dev + 1);
        } else if (b.t === "fort") {
            p.fort = Math.min(3, p.fort + 1);
        } else if (b.t === "mine") {
            p.mine = 1;
        }
        G.events.push({ type: "built", pid: p.id, owner: p.owner, what: b.t });
    }

    function develop(G, id, pid) {
        return startBuild(G, id, pid, "develop");
    }

    function fortify(G, id, pid) {
        return startBuild(G, id, pid, "fort");
    }

    function buildMine(G, id, pid) {
        return startBuild(G, id, pid, "mine");
    }

    function setFocus(G, id, focus) {
        const n = G.nations[id];
        if (!FOCUS[focus]) {
            return { ok: false, why: "Нет такого курса." };
        }
        if (G.turn - n.focusTurn < 5 && n.focus !== focus) {
            return { ok: false, why: "Курс можно менять раз в 5 лет. Следующая смена: " + (G.startYear + n.focusTurn + 5) + " год." };
        }
        if (n.focus !== focus) {
            n.focus = focus;
            n.focusTurn = G.turn;
        }
        return { ok: true };
    }

    /* =====================================================
       ПЕРЕДВИЖЕНИЕ И СРАЖЕНИЯ
       ===================================================== */

    // Защитникам помогает родная земля, рельеф и крепость
    function defenseOf(G, p) {
        return p.army * (1.1 + TERRAIN[p.terrain].def + p.fort * 0.25) * armyBonus(G, p.owner);
    }

    // Куда можно пойти из провинции: по суше или морем
    function moveOptions(G, pid) {
        const p = G.provinces[pid];
        const id = p.owner;
        const out = [];
        p.nb.forEach(function (q) {
            out.push({ to: q, sea: false });
        });
        p.links.forEach(function (l) {
            out.push({ to: l.to, sea: true, cost: l.cost });
        });
        return out.map(function (o) {
            const t = G.provinces[o.to];
            let kind;
            if (t.owner === id) {
                kind = "move";
            } else if (t.owner === -1) {
                kind = "attack";
            } else if (atWar(G, id, t.owner)) {
                kind = "attack";
            } else if (allied(G, id, t.owner)) {
                kind = "blocked-ally";
            } else {
                kind = "blocked";
            }
            o.kind = kind;
            return o;
        });
    }

    function seaCost(units, cost) {
        return Math.max(3, Math.ceil(units * 0.5 * (cost || 1)));
    }

    // Шансы атаки: отношение силы нападающих к силе защиты
    function attackOdds(G, from, to, units, bySea) {
        const t = G.provinces[to];
        const att = units * (bySea ? 0.7 : 1);
        const def = Math.max(0.5, defenseOf(G, t));
        return att / def;
    }

    function oddsLabel(ratio) {
        if (ratio >= 1.6) {
            return { text: "Высокие", tone: "good" };
        }
        if (ratio >= 1.1) {
            return { text: "Неплохие", tone: "ok" };
        }
        if (ratio >= 0.8) {
            return { text: "Равные", tone: "warn" };
        }
        return { text: "Низкие", tone: "bad" };
    }

    function moveArmy(G, from, to, units, rnd) {
        const r = rnd || Math.random;
        const a = G.provinces[from];
        const t = G.provinces[to];
        const id = a.owner;
        const n = G.nations[id];
        units = Math.floor(units);
        if (units <= 0 || units > a.ready) {
            return { ok: false, why: "Столько готовых воинов здесь нет." };
        }
        const opt = moveOptions(G, from).filter(function (o) { return o.to === to; })[0];
        if (!opt) {
            return { ok: false, why: "Туда отсюда не дойти." };
        }
        if (opt.kind === "blocked" || opt.kind === "blocked-ally") {
            return { ok: false, why: "С этой страной нет войны. Сначала объявите войну." };
        }
        let gold = 0;
        if (opt.sea) {
            gold = seaCost(units, opt.cost);
            if (n.gold < gold) {
                return { ok: false, why: "Перевезти войско морем стоит " + gold + " монет." };
            }
            n.gold -= gold;
        }

        a.army -= units;
        a.ready -= units;

        if (opt.kind === "move") {
            t.army += units;
            return { ok: true, kind: "move", gold: gold };
        }

        // Сражение
        const defOwner = t.owner;
        const att = units * (opt.sea ? 0.7 : 1) * (0.85 + r() * 0.3);
        const def = Math.max(0.3, defenseOf(G, t)) * (0.85 + r() * 0.3);
        const res = { ok: true, kind: "battle", gold: gold, from: from, to: to, attacker: id, defender: defOwner, units: units, defenders: t.army };
        if (att > def) {
            const lost = Math.min(units - 1, Math.round(units * (def / att) * 0.6));
            res.won = true;
            res.attLoss = lost;
            res.defLoss = t.army;
            t.army = units - lost;
            t.ready = 0;
            captureProvince(G, to, id);
        } else {
            const defLoss = Math.min(t.army, Math.round(t.army * (att / def) * 0.5));
            res.won = false;
            res.attLoss = units;
            res.defLoss = defLoss;
            t.army -= defLoss;
            if (t.ready > t.army) {
                t.ready = t.army;
            }
        }
        if (defOwner >= 0) {
            const w = G.wars[key(id, defOwner)];
            if (w) {
                w.battles = (w.battles || 0) + 1;
            }
        }
        return res;
    }

    function captureProvince(G, pid, newOwner) {
        const p = G.provinces[pid];
        const old = p.owner;
        p.owner = newOwner;
        p.build = null;
        G.mapDirty = true;
        p.dev = Math.max(1, p.dev - (p.dev > 2 ? 1 : 0));
        if (p.fort > 0) {
            p.fort--;
        }
        if (old >= 0) {
            // Захваты тревожат остальные страны
            G.nations.forEach(function (m) {
                if (m.alive && m.id !== newOwner && m.id !== old && !allied(G, m.id, newOwner)) {
                    addRel(G, m.id, newOwner, -1);
                }
            });
            const w = G.wars[key(newOwner, old)];
            if (w) {
                w.taken = w.taken || {};
                w.taken[newOwner] = (w.taken[newOwner] || 0) + 1;
                w.taken[old] = (w.taken[old] || 0) - 1;
            }
            const loser = G.nations[old];
            if (loser.capital === pid) {
                loser.stability = Math.max(0, loser.stability - 12);
                const rest = ownedBy(G, old);
                if (rest.length) {
                    rest.sort(function (a, b) { return b.dev - a.dev; });
                    loser.capital = rest[0].id;
                    addLog(G, loser.name + " теряет столицу " + p.name + ". Новая столица: " + rest[0].name + ".", "war", [old, newOwner]);
                }
            }
            if (!ownedBy(G, old).length) {
                eliminate(G, old, newOwner);
            }
        }
    }

    function eliminate(G, id, by) {
        const n = G.nations[id];
        n.alive = false;
        n.capital = -1;
        G.armies = (G.armies || []).filter(function (a) { return a.owner !== id; });
        Object.keys(G.wars).forEach(function (k) {
            const parts = k.split("|").map(Number);
            if (parts[0] === id || parts[1] === id) {
                delete G.wars[k];
            }
        });
        Object.keys(G.allies).forEach(function (k) {
            const parts = k.split("|").map(Number);
            if (parts[0] === id || parts[1] === id) {
                delete G.allies[k];
            }
        });
        G.pending = G.pending.filter(function (r) { return r.from !== id && r.against !== id; });
        addLog(G, n.name + " исчезает с карты" + (by >= 0 ? ": последние земли взяла " + G.nations[by].name : "") + ".", "war", [id, by]);
        if (id === G.player) {
            G.ended = { type: "defeat" };
        }
    }

    /* =====================================================
       ДИПЛОМАТИЯ
       ===================================================== */

    function canDeclareWar(G, a, b) {
        if (a === b || !G.nations[b].alive) {
            return { ok: false, why: "Нельзя." };
        }
        if (atWar(G, a, b)) {
            return { ok: false, why: "Вы уже воюете." };
        }
        if (allied(G, a, b)) {
            return { ok: false, why: "Сначала разорвите союз." };
        }
        return { ok: true, breaksTreaty: napUntil(G, a, b) > G.turn || truceUntil(G, a, b) > G.turn };
    }

    function declareWar(G, a, b) {
        const check = canDeclareWar(G, a, b);
        if (!check.ok) {
            return check;
        }
        const A = G.nations[a];
        const B = G.nations[b];
        if (check.breaksTreaty) {
            // Нарушить договор: позор для всех соседей
            A.stability = Math.max(0, A.stability - 15);
            G.nations.forEach(function (n) {
                if (n.alive && n.id !== a) {
                    addRel(G, a, n.id, -10);
                }
            });
            addRel(G, a, b, -30);
            delete G.naps[key(a, b)];
            delete G.truces[key(a, b)];
            addLog(G, A.name + " нарушает договор с " + B.name + ".", "dip", [a, b]);
        }

        const sideA = [a];
        const sideB = [b];
        const calls = [];

        // Союзники защищающегося вступают сами
        alliesOf(G, b).forEach(function (n) {
            if (n.id === a || allied(G, n.id, a)) {
                return;
            }
            if (n.id === G.player) {
                calls.push({ type: "call", from: b, against: a, ally: n.id, defensive: true });
            } else {
                sideB.push(n.id);
            }
        });
        // Союзники нападающего: соглашаются, если отношения хорошие
        alliesOf(G, a).forEach(function (n) {
            if (n.id === b || allied(G, n.id, b) || sideB.indexOf(n.id) >= 0) {
                return;
            }
            if (n.id === G.player) {
                calls.push({ type: "call", from: a, against: b, ally: n.id, defensive: false });
            } else if (getRel(G, a, n.id) >= 45 && Math.random() < 0.55 + n.aggr * 0.3) {
                sideA.push(n.id);
            } else {
                addRel(G, a, n.id, -15);
            }
        });

        sideA.forEach(function (x) {
            sideB.forEach(function (y) {
                startWar(G, x, y, x === a && y === b);
            });
        });
        addRel(G, a, b, -40);

        let text = A.name + " объявляет войну: " + B.name + ".";
        const joined = sideA.slice(1).concat(sideB.slice(1)).map(function (id) { return G.nations[id].name; });
        if (joined.length) {
            text += " В войну вступают: " + joined.join(", ") + ".";
        }
        addLog(G, text, "war", sideA.concat(sideB));

        calls.forEach(function (c) {
            G.pending.push(c);
        });
        return { ok: true, joined: joined };
    }

    function startWar(G, x, y, main) {
        if (atWar(G, x, y) || x === y) {
            return;
        }
        G.wars[key(x, y)] = { start: G.turn, attacker: x, taken: {}, main: Boolean(main) };
        delete G.naps[key(x, y)];
        delete G.truces[key(x, y)];
    }

    function makePeace(G, a, b) {
        const w = G.wars[key(a, b)];
        if (!w) {
            return { ok: false, why: "Войны нет." };
        }
        delete G.wars[key(a, b)];
        G.truces[key(a, b)] = G.turn + 10;
        addRel(G, a, b, 15);
        addLog(G, "Мир: " + G.nations[a].name + " и " + G.nations[b].name + ". Перемирие на 10 лет.", "peace", [a, b]);
        return { ok: true };
    }

    function warScore(G, a, b) {
        const w = G.wars[key(a, b)];
        if (!w) {
            return 0;
        }
        const taken = (w.taken && w.taken[a]) || 0;
        const sa = strength(G, a);
        const sb = strength(G, b);
        return taken * 15 + Math.round(((sa - sb) / Math.max(10, sa + sb)) * 60);
    }

    // Согласится ли ИИ b на мир с a, и почему
    function aiPeaceAnswer(G, b, a) {
        const w = G.wars[key(a, b)];
        if (!w) {
            return { yes: false, why: "Войны нет." };
        }
        const B = G.nations[b];
        const years = G.turn - w.start;
        const score = warScore(G, b, a);
        if (score < -10) {
            return { yes: true, why: "Они проигрывают и рады миру." };
        }
        if (years > 6 + Math.round(B.aggr * 8)) {
            return { yes: true, why: "Они устали от долгой войны." };
        }
        if (B.stability < 25) {
            return { yes: true, why: "В их стране неспокойно, им не до войны." };
        }
        if (score > 10) {
            return { yes: false, why: "Они побеждают и хотят продолжать." };
        }
        if (years < 3) {
            return { yes: false, why: "Война только началась." };
        }
        return Math.random() < 0.4 + B.caution * 0.3
            ? { yes: true, why: "Они согласны закончить войну." }
            : { yes: false, why: "Пока не готовы мириться." };
    }

    function aiAllianceAnswer(G, b, a) {
        const r = getRel(G, a, b);
        if (atWar(G, a, b)) {
            return { yes: false, why: "Вы воюете." };
        }
        if (allied(G, a, b)) {
            return { yes: false, why: "Вы уже союзники." };
        }
        if (alliesOf(G, b).length >= 3) {
            return { yes: false, why: "У них уже три союзника." };
        }
        const shared = enemiesOf(G, a).some(function (e) { return atWar(G, b, e.id); }) ||
            threatOf(G, b) >= 0 && threatOf(G, b) === threatOf(G, a);
        if (alliesOf(G, b).some(function (n) { return atWar(G, a, n.id); })) {
            return { yes: false, why: "Их союзник воюет с вами." };
        }
        if (r >= 60 || (r >= 35 && shared)) {
            return { yes: true, why: "Союз заключён." };
        }
        return { yes: false, why: "Им нужно больше доверия: отношения " + r + ", а нужно 60 (или 35 при общем враге)." };
    }

    function aiNapAnswer(G, b, a) {
        const r = getRel(G, a, b);
        if (atWar(G, a, b)) {
            return { yes: false, why: "Сначала заключите мир." };
        }
        if (napUntil(G, a, b) > G.turn) {
            return { yes: false, why: "Пакт уже действует." };
        }
        if (r >= 5) {
            return { yes: true, why: "Пакт о ненападении на 15 лет." };
        }
        return { yes: false, why: "Отношения " + r + ", нужно хотя бы 5." };
    }

    function makeAlliance(G, a, b) {
        G.allies[key(a, b)] = { since: G.turn };
        delete G.naps[key(a, b)];
        addRel(G, a, b, 10);
        addLog(G, "Союз: " + G.nations[a].name + " и " + G.nations[b].name + ".", "dip", [a, b]);
    }

    function breakAlliance(G, a, b) {
        if (!allied(G, a, b)) {
            return { ok: false, why: "Союза нет." };
        }
        delete G.allies[key(a, b)];
        addRel(G, a, b, -25);
        addLog(G, G.nations[a].name + " разрывает союз с " + G.nations[b].name + ".", "dip", [a, b]);
        return { ok: true };
    }

    function makeNap(G, a, b) {
        G.naps[key(a, b)] = G.turn + 15;
        addRel(G, a, b, 5);
        addLog(G, "Пакт о ненападении: " + G.nations[a].name + " и " + G.nations[b].name + ".", "dip", [a, b]);
    }

    function gift(G, a, b) {
        const A = G.nations[a];
        const cost = 25;
        if (A.gold < cost) {
            return { ok: false, why: "Подарок стоит 25 монет." };
        }
        A.gold -= cost;
        G.nations[b].gold += cost;
        const before = getRel(G, a, b);
        addRel(G, a, b, before > 50 ? 6 : 12);
        return { ok: true, rel: getRel(G, a, b) };
    }

    // Кто для страны самая большая угроза (сильный недружелюбный сосед)
    function threatOf(G, id) {
        const own = Math.max(5, strength(G, id));
        let best = -1;
        let bestScore = 0;
        G.nations.forEach(function (n) {
            if (!n.alive || n.id === id || allied(G, id, n.id)) {
                return;
            }
            if (!areNeighbors(G, id, n.id)) {
                return;
            }
            const s = strength(G, n.id) / own;
            const r = getRel(G, id, n.id);
            const score = s * (1 - r / 120) * (atWar(G, id, n.id) ? 2 : 1);
            if (s > 1.1 && r < 30 && score > bestScore) {
                bestScore = score;
                best = n.id;
            }
        });
        return best;
    }

    /* =====================================================
       ПРОСЬБЫ К ИГРОКУ
       ===================================================== */

    function answerRequest(G, index, yes) {
        const r = G.pending[index];
        if (!r) {
            return { ok: false };
        }
        G.pending.splice(index, 1);
        const me = G.player;
        if (r.type === "peace") {
            if (yes && atWar(G, me, r.from)) {
                makePeace(G, me, r.from);
            }
        } else if (r.type === "alliance") {
            if (yes && !atWar(G, me, r.from)) {
                makeAlliance(G, me, r.from);
            } else if (!yes) {
                addRel(G, me, r.from, -5);
            }
        } else if (r.type === "nap") {
            if (yes) {
                makeNap(G, me, r.from);
            }
        } else if (r.type === "call") {
            if (!G.nations[r.from].alive || !G.nations[r.against].alive) {
                return { ok: true };
            }
            if (yes) {
                startWar(G, me, r.against, false);
                addRel(G, me, r.from, 10);
                addLog(G, G.nations[me].name + " вступает в войну на стороне " + G.nations[r.from].name + " против " + G.nations[r.against].name + ".", "war", [me, r.from, r.against]);
            } else {
                addRel(G, me, r.from, -25);
                if (r.defensive) {
                    delete G.allies[key(me, r.from)];
                    addLog(G, G.nations[r.from].name + " разрывает союз: вы не пришли на помощь.", "dip", [me, r.from]);
                }
            }
        }
        return { ok: true };
    }

    /* =====================================================
       ИИ СОПЕРНИКОВ
       ===================================================== */

    function aiDiplomacy(G, id) {
        const n = G.nations[id];
        const own = Math.max(5, strength(G, id));
        const wars = enemiesOf(G, id);

        // Мир, если война идёт плохо или затянулась
        wars.forEach(function (e) {
            const ans = aiPeaceAnswer(G, id, e.id);
            if (!ans.yes || Math.random() > 0.6) {
                return;
            }
            if (e.id === G.player) {
                if (!G.pending.some(function (r) { return r.type === "peace" && r.from === id; })) {
                    G.pending.push({ type: "peace", from: id });
                }
            } else if (aiPeaceAnswer(G, e.id, id).yes) {
                makePeace(G, id, e.id);
            }
        });

        // Союзы против угрозы
        const threat = threatOf(G, id);
        if (threat >= 0 && alliesOf(G, id).length < 3 && Math.random() < 0.35) {
            const cands = G.nations.filter(function (m) {
                return m.alive && m.id !== id && m.id !== threat && !allied(G, id, m.id) &&
                    !atWar(G, id, m.id) && !allied(G, m.id, threat) && getRel(G, id, m.id) >= 35;
            }).sort(function (a, b) { return getRel(G, id, b.id) - getRel(G, id, a.id); });
            const c = cands[0];
            if (c) {
                if (c.id === G.player) {
                    if (!G.pending.some(function (r) { return r.type === "alliance" && r.from === id; })) {
                        G.pending.push({ type: "alliance", from: id });
                    }
                } else if (aiAllianceAnswer(G, c.id, id).yes) {
                    makeAlliance(G, id, c.id);
                }
            }
        }

        // Пакт о ненападении с сильным соседом
        if (threat >= 0 && n.caution > 0.5 && getRel(G, id, threat) >= 5 && napUntil(G, id, threat) <= G.turn &&
            !atWar(G, id, threat) && Math.random() < 0.2) {
            if (threat === G.player) {
                if (!G.pending.some(function (r) { return r.type === "nap" && r.from === id; })) {
                    G.pending.push({ type: "nap", from: id });
                }
            } else if (aiNapAnswer(G, threat, id).yes) {
                makeNap(G, id, threat);
            }
        }

        // Ищем друзей против угрозы: подарок тому, с кем почти дружим
        if (threat >= 0 && n.gold > 60 && Math.random() < 0.3) {
            const friend = G.nations.filter(function (m) {
                const r = getRel(G, id, m.id);
                return m.alive && m.id !== id && m.id !== threat && m.id !== G.player &&
                    !allied(G, id, m.id) && !atWar(G, id, m.id) && r >= 10 && r < 40;
            }).sort(function (a, b) { return getRel(G, id, b.id) - getRel(G, id, a.id); })[0];
            if (friend) {
                gift(G, id, friend.id);
            }
        }

        // Дружественный союз и без угрозы
        if (alliesOf(G, id).length < 2 && Math.random() < 0.08) {
            const friend = G.nations.filter(function (m) {
                return m.alive && m.id !== id && !allied(G, id, m.id) && !atWar(G, id, m.id) &&
                    getRel(G, id, m.id) >= 60;
            })[0];
            if (friend) {
                if (friend.id === G.player) {
                    if (!G.pending.some(function (r) { return r.type === "alliance" && r.from === id; })) {
                        G.pending.push({ type: "alliance", from: id });
                    }
                } else if (aiAllianceAnswer(G, friend.id, id).yes) {
                    makeAlliance(G, id, friend.id);
                }
            }
        }

        // Подарок сильному соседу, если страшно
        if (threat >= 0 && n.caution > 0.6 && n.gold > 90 && getRel(G, id, threat) < 20 && Math.random() < 0.25) {
            gift(G, id, threat);
        }

        // Разрыв союза с тем, кто стал врагом в душе
        alliesOf(G, id).forEach(function (m) {
            if (getRel(G, id, m.id) < -10 && Math.random() < 0.3) {
                breakAlliance(G, id, m.id);
            }
        });

        // Новая война: слабый сосед, плохие отношения, нет договоров
        if (wars.length === 0 && n.stability > 30 && G.turn > 2) {
            const cands = G.nations.filter(function (m) {
                if (!m.alive || m.id === id || allied(G, id, m.id)) {
                    return false;
                }
                if (napUntil(G, id, m.id) > G.turn || truceUntil(G, id, m.id) > G.turn) {
                    return false;
                }
                return areNeighbors(G, id, m.id);
            }).map(function (m) {
                let theirs = strength(G, m.id);
                alliesOf(G, m.id).forEach(function (x) {
                    theirs += strength(G, x.id) * 0.5;
                });
                let mine = own;
                alliesOf(G, id).forEach(function (x) {
                    mine += strength(G, x.id) * 0.3;
                });
                return { id: m.id, ratio: mine / Math.max(3, theirs), rel: getRel(G, id, m.id) };
            }).filter(function (c) {
                return c.ratio > 1.5 - n.aggr * 0.3 && c.rel < 5 + n.aggr * 15;
            }).sort(function (a, b) { return (b.ratio - b.rel / 50) - (a.ratio - a.rel / 50); });
            const c = cands[0];
            // Игрока ИИ трогает реже в первые годы, чтобы было время освоиться
            const playerShield = c && c.id === G.player && G.turn < 8;
            if (c && !playerShield && Math.random() < n.aggr * 0.12) {
                declareWar(G, id, c.id);
            }
        }
    }

    function frontDistances(G, id, isTarget) {
        const P = G.provinces;
        const dist = new Int32Array(P.length).fill(-1);
        const queue = [];
        P.forEach(function (p) {
            if (p.owner !== id) {
                return;
            }
            if (p.nb.some(function (q) { return isTarget(P[q]); })) {
                dist[p.id] = 0;
                queue.push(p.id);
            }
        });
        for (let qi = 0; qi < queue.length; qi++) {
            const p = P[queue[qi]];
            p.nb.forEach(function (q) {
                if (P[q].owner === id && dist[q] < 0) {
                    dist[q] = dist[p.id] + 1;
                    queue.push(q);
                }
            });
        }
        return dist;
    }

    function aiEconomy(G, id) {
        const n = G.nations[id];
        const P = G.provinces;
        const own = ownedBy(G, id);
        if (!own.length) {
            return;
        }
        const wars = enemiesOf(G, id);
        const threat = threatOf(G, id);
        const hostile = function (p) {
            return p.owner >= 0 && p.owner !== id && (atWar(G, id, p.owner) || p.owner === threat);
        };
        const dist = frontDistances(G, id, hostile);
        const front = own.filter(function (p) { return dist[p.id] === 0; });
        const dev = sumDev(G, id);
        const army = strength(G, id);
        const wantArmy = dev * (1.2 + n.aggr * 0.8) * (wars.length ? 1.5 : 1);

        // Курс страны
        if (G.turn - n.focusTurn >= 5) {
            let f = "trade";
            if (n.stability < 35) {
                f = "order";
            } else if (wars.length || threat >= 0) {
                f = "army";
            } else if (n.caution > 0.6) {
                f = "growth";
            }
            setFocus(G, id, f);
        }

        // Войско
        const reserve = wars.length ? 5 : 25;
        if (army < wantArmy && n.gold > reserve) {
            const places = front.length ? front : own;
            let guard = 0;
            while (n.gold > reserve + 6 && n.manpower >= 3 && guard++ < 20) {
                const p = places[Math.floor(Math.random() * places.length)];
                const r = recruit(G, id, p.id, Math.min(5, Math.floor((n.gold - reserve) / recruitCost(G, id))));
                if (!r.ok) {
                    break;
                }
                if (strength(G, id) >= wantArmy) {
                    break;
                }
            }
        }

        // Рудники: ресурсы окупаются быстрее всего
        const mineSpot = own.filter(function (p) { return p.res && !p.mine && !p.build; })
            .sort(function (a, b) { return RESOURCES[b.res].income - RESOURCES[a.res].income; })[0];
        if (mineSpot && n.gold > mineCost(mineSpot) + (wars.length ? 30 : 15)) {
            buildMine(G, id, mineSpot.id);
        }

        // Развитие и крепости в мирное время
        if (!wars.length && n.gold > 70) {
            if (threat >= 0 && front.length && Math.random() < 0.4) {
                const f = front.sort(function (a, b) { return b.dev - a.dev; })[0];
                if (f.fort < 2 && !f.build && n.gold > fortCost(f) + 30) {
                    fortify(G, id, f.id);
                }
            }
            const cand = own.filter(function (p) { return p.dev < 6 && !p.build; })
                .sort(function (a, b) { return developCost(G, id, a) - developCost(G, id, b); })[0];
            if (cand && n.gold > developCost(G, id, cand) + 30) {
                develop(G, id, cand.id);
            }
        }
    }

    function aiMilitary(G, id) {
        const n = G.nations[id];
        const P = G.provinces;
        const wars = enemiesOf(G, id);
        const isEnemy = function (p) {
            return p.owner >= 0 && p.owner !== id && atWar(G, id, p.owner);
        };
        const isTarget = function (p) {
            return isEnemy(p) || (p.owner === -1 && (wars.length === 0 || Math.random() < 0.3));
        };
        const threat = threatOf(G, id);
        const danger = function (p) {
            return p.owner >= 0 && p.owner !== id && (atWar(G, id, p.owner) || p.owner === threat);
        };
        const margin = 1.25 - n.aggr * 0.15;
        const sent = incoming(G, id);

        // 1. Атаки на соседние провинции (не больше трёх походов за раз)
        let attacks = 0;
        ownedBy(G, id).sort(function (a, b) { return b.army - a.army; }).forEach(function (p) {
            if (p.army <= 1 || attacks >= 3) {
                return;
            }
            const keep = p.nb.some(function (q) { return danger(P[q]); }) || n.capital === p.id ? Math.max(1, Math.ceil(p.army * 0.3)) : 1;
            const targets = moveOptions(G, p.id).filter(function (o) {
                return o.kind === "attack" && isTarget(P[o.to]) && !sent[o.to] && (!o.sea || wars.length > 0 || n.gold > 60);
            }).map(function (o) {
                const t = P[o.to];
                const def = Math.max(0.5, defenseOf(G, t)) / (o.sea ? 0.7 : 1) / armyBonus(G, id);
                return { o: o, def: def, value: t.dev + (t.res ? 2 : 0) + (t.owner >= 0 && G.nations[t.owner].capital === t.id ? 4 : 0) };
            }).sort(function (a, b) { return (b.value / b.def) - (a.value / a.def); });
            for (let i = 0; i < targets.length; i++) {
                const t = targets[i];
                const avail = p.army - keep;
                if (avail <= 0) {
                    break;
                }
                if (avail > t.def * margin) {
                    const units = Math.min(avail, Math.ceil(t.def * 1.7) + 2);
                    const route = { path: [t.o.to], days: 0, sea: t.o.sea ? [t.o.cost || 1] : [] };
                    if (t.o.sea && n.gold < pathSeaCost(units, route) + 5) {
                        continue;
                    }
                    const r = orderMarch(G, id, p.id, units, t.o.to, route);
                    if (r.ok) {
                        sent[t.o.to] = units;
                        attacks++;
                    }
                    break;
                }
            }
        });

        // 2. Подтягиваем войска к фронту
        const dist = frontDistances(G, id, function (q) { return isTarget(q) || danger(q); });
        ownedBy(G, id).forEach(function (p) {
            if (p.army <= 2 || dist[p.id] <= 0) {
                return;
            }
            let best = -1;
            let bestD = dist[p.id];
            p.nb.forEach(function (q) {
                if (P[q].owner === id && dist[q] >= 0 && dist[q] < bestD) {
                    bestD = dist[q];
                    best = q;
                }
            });
            // Столицу не оставляем совсем без защиты
            const keep = n.capital === p.id ? Math.max(1, Math.ceil(p.army * 0.4)) : 1;
            if (best >= 0 && p.army - keep >= 2) {
                orderMarch(G, id, p.id, p.army - keep, best, { path: [best], days: 0, sea: [] });
            }
        });

        // 3. Если дорог по суше к врагу нет: высадка морем
        if (wars.length && n.gold > 40) {
            const landFront = ownedBy(G, id).some(function (p) { return p.nb.some(function (q) { return isEnemy(P[q]); }); });
            if (!landFront) {
                const coast = ownedBy(G, id).filter(function (p) { return p.coastal && p.army > 3; })
                    .sort(function (a, b) { return b.army - a.army; });
                coast.slice(0, 2).forEach(function (p) {
                    const opts = p.links.filter(function (l) { return isEnemy(P[l.to]) && !sent[l.to]; })
                        .map(function (l) { return { l: l, def: Math.max(0.5, defenseOf(G, P[l.to])) / 0.7 }; })
                        .sort(function (a, b) { return a.def - b.def; });
                    const t = opts[0];
                    if (t && p.army - 1 > t.def * margin) {
                        const units = Math.min(p.army - 1, Math.ceil(t.def * 1.7) + 2);
                        const route = { path: [t.l.to], days: 0, sea: [t.l.cost || 1] };
                        if (n.gold >= pathSeaCost(units, route) + 5) {
                            if (orderMarch(G, id, p.id, units, t.l.to, route).ok) {
                                sent[t.l.to] = units;
                            }
                        }
                    }
                });
            }
        }
    }

    /* =====================================================
       ПОХОДЫ: ВОЙСКА ИДУТ ПО КАРТЕ
       ===================================================== */

    // Сколько дней идти из провинции a в провинцию b
    function edgeDays(G, a, b, sea) {
        const A = G.provinces[a];
        const B = G.provinces[b];
        const d = Math.hypot(A.x - B.x, A.y - B.y);
        if (sea) {
            return Math.max(8, Math.round(d / 2.6 + 6));
        }
        return Math.max(6, Math.round(d / 1.8 * (1 + TERRAIN[B.terrain].def)));
    }

    function canEnter(G, owner, p) {
        return p.owner === owner || p.owner === -1 || atWar(G, owner, p.owner) || (p.owner >= 0 && allied(G, owner, p.owner));
    }

    function canStop(G, owner, p) {
        return p.owner === owner || p.owner === -1 || atWar(G, owner, p.owner);
    }

    // Самый быстрый путь (чужие земли по пути обходятся, если можно)
    function findPath(G, owner, from, to) {
        const P = G.provinces;
        if (from === to) {
            return { path: [], days: 0, sea: [] };
        }
        if (!canStop(G, owner, P[to])) {
            return null;
        }
        const N = P.length;
        const dist = new Float64Array(N).fill(Infinity);
        const prev = new Int32Array(N).fill(-1);
        const done = new Uint8Array(N);
        dist[from] = 0;
        for (;;) {
            let u = -1;
            let best = Infinity;
            for (let i = 0; i < N; i++) {
                if (!done[i] && dist[i] < best) {
                    best = dist[i];
                    u = i;
                }
            }
            if (u < 0 || u === to) {
                break;
            }
            done[u] = 1;
            if (u !== from && P[u].owner !== owner && !(P[u].owner >= 0 && allied(G, owner, P[u].owner))) {
                // Через вражеские и вольные земли идём только с боем; дальше не прокладываем
                if (u !== to) {
                    continue;
                }
            }
            const relax = function (v, sea, cost) {
                if (done[v] || !canEnter(G, owner, P[v])) {
                    return;
                }
                let w = edgeDays(G, u, v, sea);
                if (sea) {
                    w += 6 * (cost || 1);
                }
                if (dist[u] + w < dist[v]) {
                    dist[v] = dist[u] + w;
                    prev[v] = u;
                }
            };
            P[u].nb.forEach(function (v) {
                relax(v, false);
            });
            P[u].links.forEach(function (l) {
                relax(l.to, true, l.cost);
            });
        }
        if (prev[to] < 0) {
            return null;
        }
        const path = [];
        let c = to;
        while (c !== from) {
            path.unshift(c);
            c = prev[c];
        }
        const sea = [];
        let days = 0;
        let at = from;
        path.forEach(function (q) {
            const isSea = P[at].nb.indexOf(q) < 0;
            if (isSea) {
                const l = P[at].links.filter(function (x) { return x.to === q; })[0];
                sea.push(l ? l.cost : 1);
            }
            days += edgeDays(G, at, q, isSea);
            at = q;
        });
        return { path: path, days: days, sea: sea };
    }

    function pathSeaCost(units, route) {
        return route.sea.reduce(function (s, c) { return s + seaCost(units, c); }, 0);
    }

    function startEdge(G, a) {
        if (!a.path.length) {
            return;
        }
        const P = G.provinces;
        a.sea = P[a.at].nb.indexOf(a.path[0]) < 0;
        a.edge = edgeDays(G, a.at, a.path[0], a.sea);
        a.prog = 0;
    }

    // Отправить войско из провинции: путь, дни, плата за море
    function orderMarch(G, owner, from, units, to, route) {
        const P = G.provinces;
        const p = P[from];
        const n = G.nations[owner];
        units = Math.floor(units);
        if (p.owner !== owner) {
            return { ok: false, why: "Это не ваша провинция." };
        }
        if (units <= 0 || units > p.army) {
            return { ok: false, why: "Столько воинов здесь нет." };
        }
        if (!canStop(G, owner, P[to])) {
            return { ok: false, why: noWarText(G, owner, P[to]) };
        }
        const r = route || findPath(G, owner, from, to);
        if (!r || !r.path.length) {
            return { ok: false, why: "Туда не пройти: путь лежит через чужие земли без войны." };
        }
        const gold = pathSeaCost(units, r);
        if (gold > n.gold) {
            return { ok: false, why: "Перевезти войско морем стоит " + gold + " монет." };
        }
        n.gold -= gold;
        p.army -= units;
        const a = { id: G.nextArmy++, owner: owner, units: units, at: from, path: r.path.slice(), prog: 0, edge: 0, sea: false, dest: to };
        startEdge(G, a);
        G.armies.push(a);
        return { ok: true, army: a, days: r.days, gold: gold };
    }

    function noWarText(G, owner, p) {
        if (p.owner >= 0 && allied(G, owner, p.owner)) {
            return "Это земли союзника: по ним можно пройти, но остановиться нельзя.";
        }
        return "С этой страной нет войны. Сначала объявите войну в «Дипломатии».";
    }

    // Новый путь для войска, которое уже идёт
    function redirectArmy(G, armyId, to) {
        const a = G.armies.filter(function (x) { return x.id === armyId; })[0];
        if (!a) {
            return { ok: false, why: "Этого войска уже нет." };
        }
        if (!canStop(G, a.owner, G.provinces[to])) {
            return { ok: false, why: noWarText(G, a.owner, G.provinces[to]) };
        }
        const next = a.path[0];
        const n = G.nations[a.owner];
        let r;
        if (to === next) {
            r = { path: [], days: 0, sea: [] };
        } else if (to === a.at && a.prog < a.edge / 2) {
            // Назад: разворачиваемся на месте
            const back = { path: [a.at], days: Math.max(1, Math.round(a.prog)), sea: [] };
            a.path = [a.at];
            a.at = next;
            a.prog = Math.max(0, a.edge - a.prog);
            a.dest = to;
            return { ok: true, days: back.days, gold: 0 };
        } else {
            r = findPath(G, a.owner, next, to);
        }
        if (!r) {
            return { ok: false, why: "Туда не пройти: путь лежит через чужие земли без войны." };
        }
        const gold = pathSeaCost(a.units, r);
        if (gold > n.gold) {
            return { ok: false, why: "Перевезти войско морем стоит " + gold + " монет." };
        }
        n.gold -= gold;
        a.path = [next].concat(r.path);
        a.dest = to;
        return { ok: true, days: Math.max(0, Math.round(a.edge - a.prog)) + r.days, gold: gold };
    }

    function daysLeft(G, a) {
        let d = Math.max(0, a.edge - a.prog);
        let at = a.path[0];
        for (let i = 1; i < a.path.length; i++) {
            const q = a.path[i];
            d += edgeDays(G, at, q, G.provinces[at].nb.indexOf(q) < 0);
            at = q;
        }
        return Math.round(d);
    }

    // Войску некуда идти: возвращается в ближайшую свою провинцию
    function sendHome(G, a) {
        const P = G.provinces;
        let best = null;
        ownedBy(G, a.owner).forEach(function (p) {
            const d = Math.hypot(p.x - P[a.at].x, p.y - P[a.at].y);
            if (!best || d < best.d) {
                best = { p: p, d: d };
            }
        });
        if (!best) {
            removeArmy(G, a);
            return;
        }
        const r = findPath(G, a.owner, a.at, best.p.id);
        if (r && r.path.length) {
            a.path = r.path;
            a.dest = best.p.id;
            startEdge(G, a);
        } else {
            best.p.army += a.units;
            removeArmy(G, a);
        }
    }

    function removeArmy(G, a) {
        const i = G.armies.indexOf(a);
        if (i >= 0) {
            G.armies.splice(i, 1);
        }
    }

    function arrive(G, a) {
        const P = G.provinces;
        const bySea = a.sea;
        const q = a.path.shift();
        a.at = q;
        a.prog = 0;
        const p = P[q];
        if (p.owner === a.owner) {
            if (!a.path.length) {
                p.army += a.units;
                removeArmy(G, a);
            } else {
                startEdge(G, a);
            }
            return;
        }
        if (p.owner >= 0 && allied(G, a.owner, p.owner)) {
            if (!a.path.length) {
                sendHome(G, a);
            } else {
                startEdge(G, a);
            }
            return;
        }
        if (p.owner === -1 || atWar(G, a.owner, p.owner)) {
            const res = fight(G, a, q, bySea);
            logBattle(G, res);
            if (!res.won) {
                removeArmy(G, a);
                return;
            }
            if (!a.path.length || a.units <= 1) {
                p.army += a.units;
                removeArmy(G, a);
            } else {
                p.army += 1;
                a.units -= 1;
                startEdge(G, a);
            }
            return;
        }
        // Пока шли, война закончилась
        sendHome(G, a);
    }

    function fight(G, a, q, bySea) {
        const p = G.provinces[q];
        const defOwner = p.owner;
        const units = a.units;
        const att = units * (bySea ? 0.7 : 1) * armyBonus(G, a.owner) * (0.85 + Math.random() * 0.3);
        const def = Math.max(0.3, defenseOf(G, p)) * (0.85 + Math.random() * 0.3);
        const res = { ok: true, kind: "battle", from: -1, to: q, attacker: a.owner, defender: defOwner, units: units, defenders: p.army };
        if (att > def) {
            const lost = Math.min(units - 1, Math.round(units * (def / att) * 0.6));
            res.won = true;
            res.attLoss = lost;
            res.defLoss = p.army;
            a.units = units - lost;
            p.army = 0;
            captureProvince(G, q, a.owner);
        } else {
            const defLoss = Math.min(p.army, Math.round(p.army * (att / def) * 0.5));
            res.won = false;
            res.attLoss = units;
            res.defLoss = defLoss;
            p.army -= defLoss;
            a.units = 0;
        }
        if (defOwner >= 0) {
            const w = G.wars[key(a.owner, defOwner)];
            if (w) {
                w.battles = (w.battles || 0) + 1;
            }
        }
        G.events.push({ type: "battle", pid: q, attacker: a.owner, defender: defOwner, won: res.won, attLoss: res.attLoss, defLoss: res.defLoss });
        return res;
    }

    // Куда идут войска страны (чтобы ИИ не слал два отряда в одно место)
    function incoming(G, owner) {
        const m = {};
        G.armies.forEach(function (a) {
            if (a.owner === owner) {
                m[a.dest] = (m[a.dest] || 0) + a.units;
            }
        });
        return m;
    }

    /* =====================================================
       ВРЕМЯ: ДНИ, МЕСЯЦЫ, ГОДЫ
       ===================================================== */

    function advanceDay(G) {
        if (G.ended) {
            return;
        }
        // Войска в пути
        G.armies.slice().forEach(function (a) {
            if (G.armies.indexOf(a) < 0) {
                return;
            }
            if (!a.path.length) {
                sendHome(G, a);
                return;
            }
            a.prog += 1;
            if (a.prog >= a.edge) {
                arrive(G, a);
            }
        });
        // Стройки
        G.provinces.forEach(function (p) {
            if (p.build) {
                p.build.left -= 1;
                if (p.build.left <= 0) {
                    finishBuild(G, p);
                }
            }
        });
        G.day++;
        if (G.day >= 30) {
            G.day = 0;
            G.month++;
            if (G.month >= 12) {
                G.month = 0;
                yearTick(G);
            }
            monthTick(G);
        }
    }

    function monthTick(G) {
        G.nations.forEach(function (n) {
            if (!n.alive) {
                return;
            }
            const eco = economy(G, n.id);
            n.gold = Math.round((n.gold + eco.net / 12) * 100) / 100;
            n.manpower = Math.min(eco.mpCap, n.manpower + eco.mpGain / 12);
            // Казна пуста: часть войска разбегается
            if (n.gold < 0) {
                ownedBy(G, n.id).forEach(function (p) {
                    if (p.army > 1 && Math.random() < 0.3) {
                        p.army--;
                    }
                });
                if (n.id === G.player && G.month % 3 === 0) {
                    addLog(G, "Казна пуста: часть воинов уходит по домам.", "bad", [n.id]);
                }
            }
        });
        // ИИ решает раз в два месяца, дипломатия раз в год, но в разные месяцы
        const order = shuffle(G.nations.filter(function (n) { return n.alive && n.id !== G.player; }).map(function (n) { return n.id; }));
        order.forEach(function (id) {
            if (!G.nations[id].alive) {
                return;
            }
            if (id % 12 === G.month) {
                aiDiplomacy(G, id);
            }
            if ((id + G.month) % 2 === 0) {
                aiEconomy(G, id);
            }
            if ((id + G.month) % 4 === 1) {
                aiMilitary(G, id);
            }
        });
    }

    // Правители стареют, умирают, в республиках выборы
    function rulersTick(G) {
        G.nations.forEach(function (n) {
            if (!n.alive) {
                return;
            }
            if (!n.ruler) {
                n.ruler = makeRuler(G, n, Math.random);
                return;
            }
            const age = G.year - n.ruler.born;
            const chance = age < 45 ? 0.006 : (age - 40) * 0.007;
            const watch = n.id === G.player || (G.player >= 0 && (atWar(G, n.id, G.player) || allied(G, n.id, G.player)));
            const old = n.ruler;
            const title = RULER_TITLE[n.gov];
            if (Math.random() < chance) {
                n.ruler = makeRuler(G, n, Math.random, n.gov === "republic" ? 35 : 16, n.gov === "republic" ? 60 : 40);
                if (n.gov !== "republic") {
                    n.stability = Math.max(0, n.stability - (n.gov === "tribes" ? 8 : 5));
                }
                if (watch) {
                    addLog(G, n.name + ": умер правитель (" + title.toLowerCase() + ") " + old.name + ". Теперь правит " + n.ruler.name + ".", "info", [n.id]);
                }
                G.events.push({ type: "ruler", nation: n.id });
            } else if (n.gov === "republic" && G.year - old.since >= 8) {
                n.ruler = makeRuler(G, n, Math.random, 35, 60);
                if (watch) {
                    addLog(G, n.name + ": выборы. Новый консул: " + n.ruler.name + ".", "info", [n.id]);
                }
                G.events.push({ type: "ruler", nation: n.id });
            }
        });
    }

    // Пропустить год целиком (для проверок и быстрой игры без экрана)
    function simulateYear(G) {
        for (let i = 0; i < 360 && !G.ended; i++) {
            advanceDay(G);
        }
        G.events.length = 0;
    }

    function logBattle(G, res) {
        if (!res || !res.ok || res.kind !== "battle") {
            return;
        }
        const P = G.provinces;
        const A = G.nations[res.attacker];
        const t = P[res.to];
        const defName = res.defender >= 0 ? G.nations[res.defender].name : "вольные племена";
        const about = [res.attacker, res.defender];
        if (res.won) {
            addLog(G, A.name + " берёт " + t.name + " (" + defName + ").", res.defender >= 0 ? "war" : "expand", about);
        } else if (res.defender >= 0) {
            addLog(G, defName + " отбивает атаку на " + t.name + " (напала " + A.name + ").", "war", about);
        }
    }

    /* =====================================================
       КОНЕЦ ГОДА
       ===================================================== */

    function yearTick(G) {
        const P = G.provinces;

        G.nations.forEach(function (n) {
            if (!n.alive) {
                return;
            }

            // Порядок в стране
            const warsN = enemiesOf(G, n.id).length;
            let ds = warsN ? -Math.min(2, warsN) : 1;
            if (n.gov === "monarchy" || n.gov === "theocracy") {
                ds += 1;
            }
            if (n.focus === "order") {
                ds += 2;
            }
            if (n.ruler && n.ruler.trait === "peacemaker") {
                ds += 1;
            }
            // Слишком большую державу трудно удержать
            const count = ownedBy(G, n.id).length;
            if (count > 10) {
                ds -= Math.ceil((count - 10) / 6);
            }
            n.stability = Math.max(0, Math.min(100, n.stability + ds));

            // Мятеж при низком порядке
            if (n.stability < 25 && Math.random() < (25 - n.stability) / 90) {
                revolt(G, n.id);
            }
        });

        // Отношения меняются сами
        const sizes = {};
        let alive = 0;
        let totalSize = 0;
        G.nations.forEach(function (n) {
            if (n.alive) {
                sizes[n.id] = ownedBy(G, n.id).length;
                alive++;
                totalSize += sizes[n.id];
            }
        });
        const avgSize = totalSize / Math.max(1, alive);
        G.nations.forEach(function (a) {
            if (!a.alive) {
                return;
            }
            G.nations.forEach(function (b) {
                if (!b.alive || a.id >= b.id) {
                    return;
                }
                const k = key(a.id, b.id);
                let r = getRel(G, a.id, b.id);
                if (G.wars[k]) {
                    r -= 2;
                } else if (G.allies[k]) {
                    r += 1;
                } else if (r > 0) {
                    r -= 0.5;
                } else if (r < 0) {
                    r += 0.5;
                }
                if (enemiesOf(G, a.id).some(function (e) { return atWar(G, b.id, e.id); })) {
                    r += 1;
                }
                if (a.gov === b.gov && a.gov === "theocracy") {
                    r += 0.5;
                }
                // Соседи боятся слишком больших держав
                if (sizes[a.id] > avgSize * 2 || sizes[b.id] > avgSize * 2) {
                    r -= 1;
                }
                setRel(G, a.id, b.id, r);
            });
        });

        // Сроки договоров
        Object.keys(G.naps).forEach(function (k) {
            if (G.naps[k] <= G.turn + 1) {
                delete G.naps[k];
            }
        });
        Object.keys(G.truces).forEach(function (k) {
            if (G.truces[k] <= G.turn + 1) {
                delete G.truces[k];
            }
        });

        // Вольные земли понемногу собирают ополчение
        P.forEach(function (p) {
            if (p.owner === -1 && p.army < 1 + p.dev && Math.random() < 0.3) {
                p.army++;
            }
            p.ready = p.army;
        });

        G.turn++;
        G.year++;
        rulersTick(G);

        // Просьбы, которые уже не к месту, убираем
        G.pending = G.pending.filter(function (r) {
            if (!G.nations[r.from] || !G.nations[r.from].alive) {
                return false;
            }
            if (r.type === "peace") {
                return atWar(G, G.player, r.from);
            }
            if (r.type === "call") {
                return atWar(G, r.from, r.against) && !atWar(G, G.player, r.against);
            }
            if (r.type === "alliance") {
                return !allied(G, G.player, r.from) && !atWar(G, G.player, r.from);
            }
            return true;
        }).slice(-6);

        checkEnd(G);
    }

    function revolt(G, id) {
        const n = G.nations[id];
        const own = ownedBy(G, id).filter(function (p) { return p.id !== n.capital; });
        if (!own.length) {
            return;
        }
        // Мятеж там, где мало войск
        own.sort(function (a, b) { return a.army - b.army; });
        const p = own[Math.floor(Math.random() * Math.min(3, own.length))];
        const rid = G.nations.length;
        const rebel = makeNation(G, rid, p.name, "republic", Math.random);
        rebel.ruler = makeRuler(G, rebel, Math.random, 25, 45);
        rebel.capital = p.id;
        rebel.gold = 20;
        rebel.stability = 55;
        rebel.aggr = 0.5;
        G.nations.push(rebel);
        p.owner = rid;
        p.build = null;
        G.mapDirty = true;
        p.army = 3 + p.dev * 2;
        p.ready = p.army;
        G.nations.forEach(function (m) {
            if (m.id !== rid) {
                setRel(G, rid, m.id, m.id === id ? -80 : 0);
            }
        });
        startWar(G, rid, id, true);
        n.stability = Math.min(100, n.stability + 10);
        addLog(G, "Мятеж! " + p.name + " отделяется от " + n.name + ": появилась " + rebel.name + ".", "bad", [id, rid]);
    }

    function score(G, id) {
        const own = ownedBy(G, id);
        let dev = 0;
        own.forEach(function (p) {
            dev += p.dev;
        });
        return Math.round(own.length * 5 + dev * 2 + strength(G, id) * 0.5 + Math.max(0, G.nations[id].gold) * 0.1);
    }

    function ranking(G) {
        return G.nations.filter(function (n) { return n.alive; })
            .map(function (n) { return { id: n.id, score: score(G, n.id), provinces: ownedBy(G, n.id).length }; })
            .sort(function (a, b) { return b.score - a.score; });
    }

    function checkEnd(G) {
        if (G.ended) {
            return;
        }
        if (G.player >= 0 && !G.nations[G.player].alive) {
            G.ended = { type: "defeat" };
            return;
        }
        if (G.sandbox) {
            return;
        }
        const total = G.provinces.length;
        if (G.player >= 0 && ownedBy(G, G.player).length >= total * 0.6) {
            G.ended = { type: "victory" };
            return;
        }
        if (!G.century && G.year >= G.startYear + 100) {
            G.century = true;
            G.ended = { type: "century" };
        }
    }

    window.Centuries = {
        SIZES: SIZES,
        RESOURCES: RESOURCES,
        BUILDS: BUILDS,
        RULER_TITLE: RULER_TITLE,
        TRAITS: TRAITS,
        advanceDay: advanceDay,
        simulateYear: simulateYear,
        findPath: findPath,
        orderMarch: orderMarch,
        redirectArmy: redirectArmy,
        daysLeft: daysLeft,
        pathSeaCost: pathSeaCost,
        startBuild: startBuild,
        buildMine: buildMine,
        mineCost: mineCost,
        buildDays: buildDays,
        minesOf: minesOf,
        armyBonus: armyBonus,
        canStop: canStop,
        GOVS: GOVS,
        TERRAIN: TERRAIN,
        FOCUS: FOCUS,
        createGame: createGame,
        serialize: serialize,
        deserialize: deserialize,
        getRel: getRel,
        atWar: atWar,
        allied: allied,
        napUntil: napUntil,
        truceUntil: truceUntil,
        enemiesOf: enemiesOf,
        alliesOf: alliesOf,
        ownedBy: ownedBy,
        strength: strength,
        areNeighbors: areNeighbors,
        economy: economy,
        recruitCost: recruitCost,
        developCost: developCost,
        fortCost: fortCost,
        recruit: recruit,
        develop: develop,
        fortify: fortify,
        setFocus: setFocus,
        defenseOf: defenseOf,
        moveOptions: moveOptions,
        seaCost: seaCost,
        attackOdds: attackOdds,
        oddsLabel: oddsLabel,
        moveArmy: moveArmy,
        logBattle: logBattle,
        canDeclareWar: canDeclareWar,
        declareWar: declareWar,
        makePeace: makePeace,
        aiPeaceAnswer: aiPeaceAnswer,
        aiAllianceAnswer: aiAllianceAnswer,
        aiNapAnswer: aiNapAnswer,
        makeAlliance: makeAlliance,
        breakAlliance: breakAlliance,
        makeNap: makeNap,
        gift: gift,
        warScore: warScore,
        answerRequest: answerRequest,
        endYear: simulateYear,
        addLog: addLog,
        score: score,
        ranking: ranking,
        romanCentury: romanCentury
    };
})();
