/*
    ЖИВЫЕ ГРАВЮРЫ

    В шапке каждой страницы японская гравюра, и на ней своя погода:
      весна  — лепестки сакуры, журавли
      лето   — брызги, дождь, чайки, стрекозы, ночью салют над рекой
      осень  — кленовые листья, луна и туман, дикие гуси, буря
      зима   — снег
    Что летает на какой картине, написано в списке SCENES.
    Сами картины выбирает season.js, они лежат в папке art.

    Чтобы двигалось плавно:
    - каждый кадр рисуется тогда, когда его ждёт экран;
    - лепестки, листья и снежинки нарисованы один раз заранее,
      дальше только переставляются;
    - если устройство не успевает, летящего становится меньше.

    Когда картины не видно, вкладка спрятана или на устройстве
    выключена анимация, ничего не рисуется.
*/

// Обложка для книги, фильма или игры без своей картинки: кусочек гравюры.
// Одно и то же название всегда получает одну и ту же картинку
window.artCover = function (title) {
    const text = String(title || "");
    let hash = 7;
    for (let i = 0; i < text.length; i++) {
        hash = (hash * 31 + text.charCodeAt(i)) % 100003;
    }
    return "art/c" + (hash % 14 + 1) + ".webp";
};


/*
    artLive(место) оживляет картину. Обычно это шапка страницы, а в игре
    ещё и готовая гравюра. Название картины берётся из data-scene.
    Обратно приходит пульт: gust, puff, pause, stop.
*/
window.artLive = function (hero) {
    "use strict";

    // В шапке внутри лежит сама картина, поверх гравюры в игре — только погода
    const box = hero.querySelector(".art") || hero;
    const mover = box.querySelector(".art-move") || box;
    const img = mover.querySelector("img");

    /*
        Сколько чего летает на картине размером с ноутбучный экран.
        wind — какой ветер, 1 обычный. moon — где луна (доли ширины
        и высоты картины) и её радиус.
    */
    const SCENES = {
        yoshino: { petal: 50 },
        arashiyama: { petal: 56 },
        gotenyama: { petal: 46 },
        umezawa: { petal: 26, crane: 3 },
        mitsui: { petal: 30 },
        rider: { petal: 54, wind: 2.4 },

        redfuji: { bird: 6 },
        wave: { drop: 48 },
        ryogoku: { bird: 7 },
        ryogokunight: { firework: 1 },
        karasaki: { rain: 180, wind: 0.25 },
        kazusa: { bird: 5, drop: 16 },
        onden: { dragonfly: 4, drop: 14 },
        dragon: { drop: 44 },

        tatsuta: { maple: 30 },
        mii: { maple: 16, bird: 5 },
        nagakubo: { mist: 4, maple: 7, moon: [0.362, 0.136, 0.052] },
        ishiyama: { mist: 4, moon: [0.683, 0.088, 0.034] },
        ejiri: { sheet: 11, leaf: 24, wind: 1.5 },
        nihonbashi: { goose: 9, maple: 12 },
        daimotsu: { rain: 90, drop: 34, wind: 3 },

        kameyama: { snow: 60 },
        kanbara: { snow: 170 },
        koishikawa: { snow: 110 },
        gion: { snow: 160 },
        hira: { snow: 120 },
        ronin: { snow: 150 },

        // Станции дороги Токайдо (game.js)
        "road-0": { bird: 4 }, "road-1": { bird: 5 }, "road-2": { bird: 4 }, "road-3": { bird: 5 }, "road-4": { leaf: 12 },
        "road-5": { dragonfly: 2 }, "road-6": { bird: 5 }, "road-7": { bird: 4 }, "road-8": { rain: 120, wind: 0.8 }, "road-9": { bird: 5 },
        "road-10": { mist: 3 }, "road-11": { mist: 5 }, "road-12": { mist: 3 }, "road-13": { crane: 3 }, "road-14": { leaf: 14 },
        "road-15": { snow: 170 }, "road-16": { bird: 6 }, "road-17": { drop: 14 }, "road-18": { bird: 7 }, "road-19": { drop: 20 },
        "road-20": { petal: 30 }, "road-21": { maple: 18 }, "road-22": { leaf: 8 }, "road-23": { bird: 5 }, "road-24": { goose: 9 },
        "road-25": { leaf: 12 }, "road-26": { leaf: 30, wind: 2.2 }, "road-27": { mist: 3 }, "road-28": { mist: 4 }, "road-29": { mist: 3 },
        "road-30": { bird: 6, drop: 14 }, "road-31": { bird: 5 }, "road-32": { petal: 20 }, "road-33": { goose: 7 }, "road-34": { bird: 5 },
        "road-35": { mist: 3 }, "road-36": { dragonfly: 2 }, "road-37": { goose: 7 }, "road-38": { bird: 5 }, "road-39": { dragonfly: 4 },
        "road-40": { bird: 4 }, "road-41": { leaf: 8 }, "road-42": { drop: 34 }, "road-43": { leaf: 34, wind: 2.8 }, "road-44": { bird: 5 },
        "road-45": { rain: 190, wind: 2.6 }, "road-46": { snow: 70 }, "road-47": { mist: 3 }, "road-48": { mist: 3, petal: 14 }, "road-49": { rain: 140, wind: 0.3 },
        "road-50": { dragonfly: 4 }, "road-51": { bird: 5 }, "road-52": { leaf: 8 }, "road-53": { petal: 16 }, "road-54": { bird: 7 }
    };

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    const canvas = document.createElement("canvas");
    canvas.className = "art-weather";
    if (img) {
        mover.after(canvas);
    } else {
        box.appendChild(canvas);
    }
    const ctx = canvas.getContext("2d");

    let w = 0;
    let h = 0;
    let ratio = 1;
    let scene = {};
    let things = [];
    let quality = 1;      // меньше единицы, если устройство не успевает

    function rand(a, b) {
        return a + Math.random() * (b - a);
    }

    function pick(list) {
        return list[Math.floor(Math.random() * list.length)];
    }


    /* =====================================================
       ЗАГОТОВКИ. Рисуются один раз, потом только копируются
       ===================================================== */

    // Холст размером size × size точек, начало координат в середине
    function stampOf(size, blur, draw) {
        const c = document.createElement("canvas");
        const pad = Math.ceil(blur * 3) + 2;
        c.width = c.height = Math.ceil((size + pad * 2) * 2);
        const k = c.getContext("2d");
        k.scale(2, 2);
        k.translate(size / 2 + pad, size / 2 + pad);
        if (blur && "filter" in k) {
            k.filter = "blur(" + blur * 2 + "px)";
        }
        draw(k, size / 2);
        c.half = size / 2 + pad;
        return c;
    }

    function petalShape(k, s) {
        k.beginPath();
        k.moveTo(0, s);
        k.bezierCurveTo(-s * 0.95, s * 0.4, -s * 0.8, -s * 0.72, -s * 0.18, -s * 0.94);
        k.lineTo(0, -s * 0.66);
        k.lineTo(s * 0.18, -s * 0.94);
        k.bezierCurveTo(s * 0.8, -s * 0.72, s * 0.95, s * 0.4, 0, s);
        k.closePath();
    }

    function petal(from, to, blur) {
        return stampOf(28, blur, function (k, s) {
            const g = k.createLinearGradient(0, s, 0, -s);
            g.addColorStop(0, to);
            g.addColorStop(0.75, from);
            petalShape(k, s);
            k.fillStyle = g;
            k.fill();
            k.lineWidth = 1;
            k.strokeStyle = "rgba(150, 72, 88, 0.4)";
            k.stroke();
        });
    }

    // Кленовый лист: семь острых лучей и черешок
    function maple(color, blur) {
        const rays = [[-90, 1], [-42, 0.94], [-138, 0.94], [4, 0.78], [176, 0.78], [48, 0.44], [132, 0.44]]
            .sort(function (a, b) { return a[0] - b[0]; });
        return stampOf(44, blur, function (k, s) {
            const at = function (deg, r) {
                const a = deg * Math.PI / 180;
                return [Math.cos(a) * r * s, Math.sin(a) * r * s - s * 0.06];
            };
            k.beginPath();
            rays.forEach(function (ray, i) {
                const next = rays[(i + 1) % rays.length];
                const gap = i === rays.length - 1 ? 90 : (ray[0] + next[0]) / 2;
                const first = at(ray[0] - 13, ray[1] * 0.62);
                if (i === 0) {
                    k.moveTo(first[0], first[1]);
                } else {
                    k.lineTo(first[0], first[1]);
                }
                k.lineTo.apply(k, at(ray[0], ray[1]));
                k.lineTo.apply(k, at(ray[0] + 13, ray[1] * 0.62));
                k.lineTo.apply(k, at(gap, i === rays.length - 1 ? 0.2 : 0.38));
            });
            k.closePath();
            k.fillStyle = color;
            k.fill();
            k.lineWidth = 0.9;
            k.strokeStyle = "rgba(70, 22, 18, 0.45)";
            k.stroke();
            k.beginPath();
            k.moveTo(0, s * 0.02);
            k.quadraticCurveTo(s * 0.05, s * 0.5, s * 0.16, s * 0.92);
            k.lineWidth = 1.8;
            k.strokeStyle = "rgba(92, 34, 26, 0.9)";
            k.stroke();
        });
    }

    function dot(r, edge, color) {
        return stampOf(r * 2, 0, function (k, s) {
            const g = k.createRadialGradient(0, 0, s * edge, 0, 0, s);
            g.addColorStop(0, "rgba(" + color + ", 1)");
            g.addColorStop(1, "rgba(" + color + ", 0)");
            k.fillStyle = g;
            k.beginPath();
            k.arc(0, 0, s, 0, 6.283);
            k.fill();
        });
    }

    // Снежинка. Едва заметная тень, чтобы её было видно и на светлом небе
    function flake(r) {
        return stampOf(r * 3.2, 0, function (k) {
            const shade = k.createRadialGradient(0, r * 0.16, r * 0.5, 0, r * 0.16, r * 1.5);
            shade.addColorStop(0, "rgba(58, 78, 108, 0.42)");
            shade.addColorStop(1, "rgba(58, 78, 108, 0)");
            k.fillStyle = shade;
            k.fillRect(-r * 1.6, -r * 1.6, r * 3.2, r * 3.2);
            k.beginPath();
            k.arc(0, 0, r * 0.82, 0, 6.283);
            k.fillStyle = "#fffdf7";
            k.fill();
        });
    }

    const made = {};
    function stamps(kind) {
        if (!made[kind]) {
            made[kind] = {
                petal: function () {
                    return {
                        sharp: [petal("#fff1ee", "#f8c4cb", 0), petal("#fde3e1", "#f2a9b6", 0), petal("#fff7f2", "#fbd5d3", 0)],
                        soft: [petal("#ffeae8", "#f8bcc6", 1.3)]
                    };
                },
                maple: function () {
                    return {
                        sharp: [maple("#c43f26", 0), maple("#dc6a28", 0), maple("#e8a137", 0), maple("#a52f22", 0)],
                        soft: [maple("#cc4a28", 1.5), maple("#e08a30", 1.5)]
                    };
                },
                snow: function () {
                    return { sharp: [flake(6)], soft: [dot(14, 0.05, "255, 253, 247")] };
                },
                drop: function () {
                    return { sharp: [dot(6, 0.5, "255, 250, 236")] };
                },
                glow: function () {
                    return { sharp: [dot(128, 0, "255, 240, 200")] };
                },
                mist: function () {
                    return { sharp: [dot(128, 0, "255, 246, 226")] };
                },
                flash: function () {
                    return { sharp: [dot(128, 0, "255, 196, 128")] };
                }
            }[kind]();
        }
        return made[kind];
    }

    // Поставить заготовку: место, размер по двум осям, поворот, прозрачность
    function put(pic, x, y, sx, sy, turn, alpha) {
        const c = Math.cos(turn) * ratio;
        const s = Math.sin(turn) * ratio;
        ctx.globalAlpha = alpha;
        ctx.setTransform(c * sx, s * sx, -s * sy, c * sy, x * ratio, y * ratio);
        ctx.drawImage(pic, -pic.half, -pic.half, pic.half * 2, pic.half * 2);
    }

    function plain() {
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.globalAlpha = 1;
    }


    /* =====================================================
       ВЕТЕР. Сам то сильнее, то слабее. Мышка и палец тоже
       гонят его: листья разлетаются от движения по картине
       ===================================================== */

    let time = 0;
    let gust = 0;
    let wind = 1;
    const hand = { x: -999, y: -999, vx: 0, vy: 0 };

    function blow(t, dt) {
        // Возле руки воздух толкает сильнее
        const dx = t.x - hand.x;
        const dy = t.y - hand.y;
        const near = 1 - (dx * dx + dy * dy) / 22000;
        if (near > 0) {
            t.vx += hand.vx * near * dt * 5;
            t.vy += hand.vy * near * dt * 5;
        }
        const calm = Math.exp(-dt * 1.7);
        t.vx *= calm;
        t.vy *= calm;
    }

    // Лепесток, лист и снежинка летят по одному закону, только с разным весом
    function newFloat(kind, anywhere) {
        const near = Math.random();
        const f = {
            petal: { size: [0.38, 0.92], fall: [18, 46], side: [26, 64], sway: 16, flip: [1.1, 2.6], spin: 0.7 },
            maple: { size: [0.42, 1.02], fall: [24, 58], side: [18, 46], sway: 26, flip: [0.7, 1.7], spin: 0.9 },
            snow: { size: [0.26, 0.78], fall: [20, 62], side: [5, 15], sway: 13, flip: [0, 0], spin: 0 }
        }[kind];
        const mix = function (r) { return r[0] + (r[1] - r[0]) * near; };
        const set = stamps(kind);
        // Самые близкие чуть размыты: появляется глубина
        const soft = near > 0.9;
        const t = {
            kind: kind,
            near: near,
            pic: pick(soft ? set.soft : set.sharp),
            size: mix(f.size) * (soft ? (kind === "snow" ? 0.62 : 1.25) : 1),
            fall: mix(f.fall) * rand(0.85, 1.15),
            side: mix(f.side) * rand(0.85, 1.15),
            sway: f.sway * rand(0.6, 1.3),
            pace: rand(0.6, 1.5),
            phase: rand(0, 6.283),
            flip: rand(0, 6.283),
            flipPace: rand(f.flip[0], f.flip[1]),
            turn: rand(0, 6.283),
            spin: rand(-f.spin, f.spin),
            alpha: kind === "snow" ? rand(0.55, 0.95) * (soft ? 0.6 : 1) : 0.8 + near * 0.2,
            vx: 0,
            vy: 0
        };
        place(t, anywhere);
        return t;
    }

    // Новые появляются сверху и с той стороны, откуда дует
    function place(t, anywhere) {
        if (anywhere) {
            t.x = rand(-20, w + 20);
            t.y = rand(-20, h);
            return;
        }
        const side = Math.abs(t.side * wind) * h;
        const top = t.fall * w;
        if (Math.random() < side / (side + top)) {
            t.x = -26;
            t.y = rand(-0.1, 0.9) * h;
        } else {
            t.x = rand(-0.1, 1) * w;
            t.y = -26;
        }
    }

    function moveFloat(t, dt) {
        blow(t, dt);
        t.phase += t.pace * dt;
        t.x += (t.side * wind + Math.cos(t.phase) * t.sway + t.vx) * dt;
        t.y += (t.fall + Math.sin(t.phase * 1.7) * t.sway * 0.35 + t.vy) * dt;
        t.flip += t.flipPace * (0.6 + wind * 0.4) * dt;
        t.turn += (t.spin + t.vx * 0.012) * dt;
        const out = t.y > h + 30 || t.x > w + 40 || t.x < -60 || t.y < -80;
        if (out) {
            if (t.once) {
                return false;
            }
            place(t, false);
        }
        if (t.kind === "snow") {
            put(t.pic, t.x, t.y, t.size, t.size, 0, t.alpha);
        } else {
            // Переворачивается в воздухе: видна то плашмя, то ребром
            const c = Math.cos(t.flip);
            put(t.pic, t.x, t.y, t.size, t.size * (Math.abs(c) < 0.14 ? 0.14 : c), t.turn, t.alpha);
        }
        return true;
    }


    /* =====================================================
       ОСТАЛЬНЫЕ ЖИТЕЛИ КАРТИН
       ===================================================== */

    const NEW = {
        petal: function (any) { return newFloat("petal", any); },
        maple: function (any) { return newFloat("maple", any); },
        snow: function (any) { return newFloat("snow", any); },

        // Морские брызги поднимаются и тают
        drop: function () {
            const t = { kind: "drop", pic: pick(stamps("drop").sharp), vx: 0, vy: 0 };
            freshDrop(t);
            t.age = rand(0, t.life);
            return t;
        },

        // Лист бумаги из дорожной пачки, как у Хокусая
        sheet: function (any) {
            const far = Math.random();
            return {
                kind: "sheet",
                x: any ? rand(0, w) : -40, y: rand(0.06, 0.8) * h,
                size: 9 + far * 15, speed: 30 + far * 48,
                turn: rand(0, 6.283), spin: rand(-0.8, 0.8),
                flip: rand(0, 6.283), flipPace: rand(0.8, 1.9),
                phase: rand(0, 6.283), vx: 0, vy: 0
            };
        },

        // Мелкие листочки, которые несёт ветер
        leaf: function (any) {
            return {
                kind: "leaf",
                x: any ? rand(0, w) : -10, y: rand(0.02, 0.7) * h,
                size: rand(1.6, 3.4), speed: rand(40, 86),
                turn: rand(0, 6.283), phase: rand(0, 6.283), vx: 0, vy: 0
            };
        },

        mist: function () {
            return {
                kind: "mist", x: rand(-0.2, 0.9) * w, y: rand(0.5, 0.85) * h,
                rx: rand(0.24, 0.44) * w, ry: rand(12, 26), speed: rand(5, 11)
            };
        },

        rain: function () {
            const near = Math.random();
            return {
                kind: "rain", layer: near > 0.75 ? 2 : near > 0.4 ? 1 : 0,
                x: rand(-0.1, 1.1) * w, y: rand(-0.2, 1) * h,
                long: 18 + near * 46, speed: 520 + near * 620
            };
        },

        dragonfly: function () {
            return {
                kind: "dragonfly", x: rand(0.2, 0.9) * w, y: rand(0.2, 0.7) * h,
                toX: rand(0.2, 0.9) * w, toY: rand(0.2, 0.6) * h, rest: rand(0, 1.5),
                vx: 0, vy: 0, turn: 0, size: rand(12, 17), color: pick(["#b8391f", "#c9661f", "#27557a"])
            };
        }
    };

    function freshDrop(t) {
        t.x = rand(0, w);
        t.y = rand(0.42, 1.04) * h;
        t.size = rand(0.14, 0.42);
        t.rise = rand(10, 36);
        t.drift = rand(-4, 16);
        t.life = rand(2, 5.5);
        t.age = 0;
    }

    const MOVE = {
        petal: moveFloat,
        maple: moveFloat,
        snow: moveFloat,

        drop: function (t, dt) {
            blow(t, dt);
            t.age += dt;
            t.x += (t.drift * wind + t.vx) * dt;
            t.y -= (t.rise - t.vy) * dt;
            if (t.age > t.life) {
                if (t.once) {
                    return false;
                }
                freshDrop(t);
            }
            put(t.pic, t.x, t.y, t.size, t.size, 0, Math.sin(t.age / t.life * Math.PI) * 0.9);
            return true;
        },

        sheet: function (t, dt) {
            blow(t, dt);
            t.x += (t.speed * wind + t.vx) * dt;
            t.y += t.vy * dt;
            t.phase += dt * 1.5;
            t.flip += t.flipPace * wind * dt;
            t.turn += t.spin * wind * dt;
            if (t.x > w + 40 || t.y < -60 || t.y > h + 60) {
                if (t.once) {
                    return false;
                }
                Object.assign(t, NEW.sheet(false));
            }
            const tilt = Math.sin(t.flip);
            const a = t.size;
            const c = Math.cos(t.turn * 0.35 - 0.2) * ratio;
            const s = Math.sin(t.turn * 0.35 - 0.2) * ratio;
            const flat = 0.25 + Math.abs(tilt) * 0.6;
            ctx.globalAlpha = 1;
            ctx.setTransform(c, s, -s * flat, c * flat, t.x * ratio, (t.y + Math.sin(t.phase) * 12) * ratio);
            ctx.beginPath();
            ctx.moveTo(-a, -a * 0.5);
            ctx.quadraticCurveTo(0, -a * (0.9 + tilt * 0.3), a, -a * 0.6);
            ctx.lineTo(a * 0.86, a * 0.6);
            ctx.quadraticCurveTo(0, a * (0.3 - tilt * 0.3), -a * 0.92, a * 0.66);
            ctx.closePath();
            ctx.fillStyle = tilt > 0 ? "#fbf1d9" : "#ecdcb8";
            ctx.fill();
            ctx.lineWidth = 1.1;
            ctx.strokeStyle = "#2c4c6e";
            ctx.stroke();
            return true;
        },

        leaf: function (t, dt) {
            blow(t, dt);
            t.x += (t.speed * wind + t.vx) * dt;
            t.y += t.vy * dt;
            t.phase += dt * 2.8;
            t.turn += dt * 2 * wind;
            if (t.x > w + 10 || t.y < -30 || t.y > h + 30) {
                Object.assign(t, NEW.leaf(false));
            }
            const c = Math.cos(t.turn) * ratio;
            const s = Math.sin(t.turn) * ratio;
            ctx.globalAlpha = 1;
            ctx.setTransform(c, s, -s, c, t.x * ratio, (t.y + Math.sin(t.phase) * 7) * ratio);
            ctx.beginPath();
            ctx.moveTo(-t.size, 0);
            ctx.lineTo(t.size * 0.6, -t.size);
            ctx.lineTo(t.size, t.size * 0.8);
            ctx.closePath();
            ctx.fillStyle = "#33526f";
            ctx.fill();
            return true;
        },

        mist: function (t, dt) {
            t.x += t.speed * dt;
            if (t.x - t.rx > w) {
                t.x = -t.rx;
            }
            const pic = stamps("mist").sharp[0];
            put(pic, t.x, t.y, t.rx / 128, t.ry / 128, 0, 0.22);
            return true;
        },

        // Капли двигаются здесь, а рисуются все сразу в drawRain
        rain: function (t, dt) {
            const slant = rainSlant();
            t.y += t.speed * dt;
            t.x += t.speed * slant * dt;
            if (t.y - t.long > h || t.x > w * 1.25) {
                t.y = -rand(0, 0.3) * h;
                t.x = rand(-0.15 - slant, 1.05) * w;
            }
            return true;
        },

        dragonfly: function (t, dt) {
            blow(t, dt);
            t.rest -= dt;
            if (t.rest < 0) {
                t.toX = rand(0.12, 0.92) * w;
                t.toY = rand(0.14, 0.66) * h;
                t.rest = rand(1.1, 3.2);
            }
            // Рывок к новому месту, потом висит в воздухе
            t.vx += (t.toX - t.x) * 9 * dt;
            t.vy += (t.toY - t.y) * 9 * dt;
            const slow = Math.exp(-dt * 3.4);
            t.vx *= slow;
            t.vy *= slow;
            t.x += t.vx * dt;
            t.y += (t.vy + Math.sin(time * 5 + t.size) * 5) * dt;
            const want = Math.max(-0.5, Math.min(0.5, t.vy * 0.004));
            t.turn += (want - t.turn) * Math.min(1, dt * 6);
            t.face = Math.abs(t.vx) > 12 ? Math.sign(t.vx) : t.face || 1;

            const a = t.size;
            const c = Math.cos(t.turn) * ratio;
            const s = Math.sin(t.turn) * ratio;
            ctx.setTransform(c * t.face, s, -s * t.face, c, t.x * ratio, t.y * ratio);
            const beat = 0.7 + Math.sin(time * 70 + t.size * 9) * 0.3;
            ctx.globalAlpha = 0.62;
            ctx.fillStyle = "#fffaf0";
            ctx.strokeStyle = "rgba(24, 42, 62, 0.75)";
            ctx.lineWidth = 0.7;
            [[0.25, -0.35], [-0.1, -0.5]].forEach(function (wing) {
                ctx.beginPath();
                ctx.ellipse(a * wing[0], -a * 0.62 * beat, a * 0.16, a * 0.68 * beat, wing[1], 0, 6.283);
                ctx.fill();
                ctx.stroke();
            });
            ctx.globalAlpha = 1;
            ctx.strokeStyle = t.color;
            ctx.lineCap = "round";
            ctx.lineWidth = a * 0.15;
            ctx.beginPath();
            ctx.moveTo(-a * 1.25, a * 0.1);
            ctx.lineTo(a * 0.1, 0);
            ctx.stroke();
            ctx.lineWidth = a * 0.27;
            ctx.beginPath();
            ctx.moveTo(a * 0.05, 0);
            ctx.lineTo(a * 0.36, -a * 0.03);
            ctx.stroke();
            ctx.fillStyle = "#1b2c40";
            ctx.beginPath();
            ctx.arc(a * 0.56, -a * 0.04, a * 0.14, 0, 6.283);
            ctx.fill();
            return true;
        }
    };

    function rainSlant() {
        return 0.03 + wind * 0.1;
    }

    // Три слоя дождя тремя прикосновениями кисти: так быстрее всего
    const RAIN = {
        karasaki: ["rgba(44, 44, 54, 0.26)", "rgba(44, 44, 54, 0.38)", "rgba(36, 38, 50, 0.52)"],
        daimotsu: ["rgba(222, 232, 242, 0.16)", "rgba(222, 232, 242, 0.24)", "rgba(232, 240, 248, 0.36)"]
    };

    function drawRain(name) {
        const slant = rainSlant();
        const colors = RAIN[name] || RAIN.karasaki;
        plain();
        for (let layer = 0; layer < 3; layer++) {
            ctx.beginPath();
            for (let i = 0; i < things.length; i++) {
                const t = things[i];
                if (t.kind === "rain" && t.layer === layer) {
                    ctx.moveTo(t.x, t.y);
                    ctx.lineTo(t.x - t.long * slant, t.y - t.long);
                }
            }
            ctx.lineWidth = 0.9 + layer * 0.35;
            ctx.strokeStyle = colors[layer];
            ctx.stroke();
        }
    }


    /* ---------- Стаи: птицы, дикие гуси, журавли ---------- */

    // Стая летит вместе, каждый держит своё место и машет в своём темпе
    let flock = null;

    function newFlock(kind, count) {
        const goose = kind === "goose";
        const gap = kind === "crane" ? 92 : goose ? 27 : 34;
        const birds = [];
        for (let i = 0; i < count; i++) {
            // Гуси летят клином, остальные россыпью
            const row = Math.ceil(i / 2);
            const side = i % 2 ? 1 : -1;
            birds.push({
                dx: goose ? -row * gap : -i * gap * rand(0.7, 1.2),
                dy: goose ? row * 13 * side - row * 3 : rand(-26, 26),
                size: kind === "crane" ? rand(0.8, 1.08) : goose ? rand(7, 8.5) : rand(5, 9),
                beat: rand(0, 6.283),
                pace: kind === "crane" ? rand(2.3, 2.9) : rand(5, 7),
                soar: rand(0, 6.283)
            });
        }
        return {
            kind: kind, birds: birds,
            x: rand(0.25, 0.65) * w,
            y: (kind === "crane" ? rand(0.2, 0.32) : rand(0.14, 0.3)) * h,
            speed: kind === "crane" ? 26 : goose ? 24 : 17
        };
    }

    function moveFlock(dt) {
        const f = flock;
        f.x += f.speed * (0.8 + wind * 0.2) * dt;
        const tail = f.birds.reduce(function (m, b) { return Math.min(m, b.dx); }, 0);
        if (f.x + tail > w + 60) {
            f.x = -60;
            f.y = (f.kind === "crane" ? rand(0.16, 0.34) : rand(0.12, 0.32)) * h;
        }
        f.birds.forEach(function (b) {
            b.beat += b.pace * dt;
            b.soar += dt * 0.4;
            // То машет, то парит с раскрытыми крыльями
            const work = Math.min(1, Math.max(0, Math.sin(b.soar) * 2 + 1.1));
            const up = Math.sin(b.beat) * work + (1 - work) * 0.35;
            const x = f.x + b.dx + Math.sin(b.soar * 1.3) * 5;
            const y = f.y + b.dy + Math.sin(b.soar) * 6 - up * 1.4;
            (f.kind === "crane" ? drawCrane : drawBird)(x, y, b.size, up);
        });
    }

    // Птица вдалеке: два взмаха кистью
    function drawBird(x, y, a, up) {
        plain();
        const lift = up * a * 0.72;
        ctx.beginPath();
        ctx.moveTo(x - a, y - lift);
        ctx.quadraticCurveTo(x - a * 0.4, y - lift * 0.45 - a * 0.26, x, y);
        ctx.quadraticCurveTo(x + a * 0.4, y - lift * 0.45 - a * 0.26, x + a, y - lift);
        ctx.lineWidth = Math.max(1.3, a * 0.21);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(20, 38, 60, 0.88)";
        ctx.stroke();
    }

    // Журавль: белый, с тёмными концами крыльев и красной шапочкой
    function drawCrane(x, y, k, up) {
        ctx.globalAlpha = 1;
        ctx.setTransform(k * ratio, -0.06 * k * ratio, 0.06 * k * ratio, k * ratio, x * ratio, y * ratio);
        const ink = "#1f3c5c";
        const white = "#fbf4e4";
        ctx.lineJoin = ctx.lineCap = "round";
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = ink;

        function wing(root0, root1, far) {
            const tipX = -13 - up * 5 - far * 4;
            const tipY = -up * 27 - 3;
            ctx.beginPath();
            ctx.moveTo(root1, -3);
            ctx.quadraticCurveTo(root1 + 2, tipY * 0.62 - 3, tipX + 7, tipY - 2);
            ctx.lineTo(tipX - 6, tipY + 3);
            ctx.quadraticCurveTo(root0 - 10, tipY * 0.46, root0, -1);
            ctx.closePath();
            ctx.fillStyle = white;
            ctx.fill();
            ctx.stroke();
            // Тёмные маховые перья
            ctx.beginPath();
            ctx.moveTo(tipX + 7, tipY - 2);
            ctx.lineTo(tipX - 6, tipY + 3);
            ctx.quadraticCurveTo(root0 - 11, tipY * 0.5, root0 - 5, tipY * 0.18);
            ctx.quadraticCurveTo(root0 - 3, tipY * 0.55, tipX + 7, tipY - 2);
            ctx.closePath();
            ctx.fillStyle = ink;
            ctx.fill();
        }

        wing(-3, 11, 1);
        // Ноги
        ctx.beginPath();
        ctx.moveTo(-15, 0);
        ctx.lineTo(-37, 4);
        ctx.moveTo(-15, 1);
        ctx.lineTo(-36, 6.5);
        ctx.stroke();
        // Тело с длинной шеей
        ctx.beginPath();
        ctx.moveTo(-19, 1);
        ctx.bezierCurveTo(-12, -6, 4, -7, 13, -3);
        ctx.bezierCurveTo(20, -1.5, 27, -5, 36, -8);
        ctx.lineTo(37, -5);
        ctx.bezierCurveTo(28, -1.5, 20, 2.5, 10, 4);
        ctx.bezierCurveTo(-2, 6.5, -12, 5, -19, 1);
        ctx.closePath();
        ctx.fillStyle = white;
        ctx.fill();
        ctx.stroke();
        // Голова, клюв, шапочка
        ctx.beginPath();
        ctx.moveTo(33, -8.5);
        ctx.lineTo(47, -9.5);
        ctx.lineTo(36, -4.5);
        ctx.closePath();
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(35.5, -8.2, 1.9, 0, 6.283);
        ctx.fillStyle = "#c0402d";
        ctx.fill();
        wing(-8, 7, 0);
    }


    /* ---------- Салют над мостом Рёгоку. Летом его пускают там с 1733 года ---------- */

    let shells = [];
    let sparks = [];
    let nextShell = 0.6;

    const FIRE = [["255, 190, 112", "255, 232, 190"], ["255, 138, 92", "255, 214, 160"], ["255, 214, 150", "255, 246, 224"], ["246, 158, 170", "255, 226, 214"]];

    function launch(x, y) {
        shells.push({ x: x, y: h * 0.86, toY: y, from: h * 0.86, age: 0, life: rand(0.75, 1.05), sway: rand(-14, 14), color: pick(FIRE), big: rand(0.75, 1.2) });
    }

    // Залп раскрывается шаром, как хризантема. Каждый третий — «ива»:
    // искры горят дольше и стекают вниз
    function burst(s) {
        const willow = Math.random() < 0.34;
        const count = Math.round((w < 600 ? 74 : 128) * s.big * quality);
        const speed = Math.min(w * 0.5, h) * (willow ? 0.92 : 1.12) * s.big;
        for (let i = 0; i < count; i++) {
            const a = rand(0, 6.283);
            const flat = Math.sqrt(1 - Math.pow(rand(0, 1), 2));
            const v = speed * (0.12 + flat * 0.88) * rand(0.9, 1.05);
            sparks.push({
                x: s.x, y: s.y, tx: s.x, ty: s.y,
                vx: Math.cos(a) * v, vy: Math.sin(a) * v,
                age: 0, life: willow ? rand(2, 3) : rand(1.3, 2),
                color: s.color[flat < 0.6 ? 1 : 0],
                fall: willow ? 74 : 40
            });
        }
        shells.push({ flash: true, x: s.x, y: s.y, age: 0, life: 1.1, big: s.big });
    }

    function moveFire(dt) {
        nextShell -= dt;
        if (nextShell < 0) {
            nextShell = rand(1.5, 3.3);
            launch(rand(0.24, 0.94) * w, rand(0.12, 0.36) * h);
        }
        ctx.globalCompositeOperation = "lighter";
        shells = shells.filter(function (s) {
            s.age += dt;
            const k = s.age / s.life;
            if (s.flash) {
                const pic = stamps("flash").sharp[0];
                const glow = Math.max(0, 1 - k);
                const size = 1.7 * s.big;
                put(pic, s.x, s.y, size, size, 0, glow * 0.75);
                // Отсвет на воде
                put(pic, s.x, h * 0.78, size * 0.9, size * 0.2, 0, glow * 0.4);
                return k < 1;
            }
            const ease = 1 - Math.pow(1 - Math.min(1, k), 2.4);
            s.y = s.from + (s.toY - s.from) * ease;
            const x = s.x + Math.sin(k * 5) * s.sway * (1 - k);
            plain();
            ctx.beginPath();
            ctx.moveTo(x, s.y);
            ctx.lineTo(x, s.y + 20 * (1 - k) + 3);
            ctx.lineWidth = 1.8;
            ctx.lineCap = "round";
            ctx.strokeStyle = "rgba(255, 220, 170, " + (0.85 - k * 0.5).toFixed(2) + ")";
            ctx.stroke();
            if (k >= 1) {
                burst(s);
                return false;
            }
            return true;
        });
        plain();
        ctx.lineCap = "round";
        const drag = Math.exp(-dt * 2.6);
        const follow = 1 - Math.exp(-dt * 4.2);
        sparks = sparks.filter(function (s) {
            s.age += dt;
            const k = s.age / s.life;
            if (k >= 1) {
                return false;
            }
            s.vx *= drag;
            s.vy = s.vy * drag + s.fall * dt;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            // Хвост догоняет искру
            s.tx += (s.x - s.tx) * follow;
            s.ty += (s.y - s.ty) * follow;
            // К концу искра мерцает
            const light = Math.min(1, (1 - k) * 1.5) * (k > 0.65 ? rand(0.4, 1) : 1);
            ctx.beginPath();
            ctx.moveTo(s.tx, s.ty);
            ctx.lineTo(s.x, s.y);
            ctx.lineWidth = 1.3;
            ctx.strokeStyle = "rgba(" + s.color + ", " + (light * 0.55).toFixed(2) + ")";
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(s.x, s.y, 1.5, 0, 6.283);
            ctx.fillStyle = "rgba(255, 244, 220, " + light.toFixed(2) + ")";
            ctx.fill();
            return true;
        });
        ctx.globalCompositeOperation = "source-over";
    }


    /* ---------- Луна. Свет вокруг неё медленно «дышит» ---------- */

    let moon = null;

    // Картина обрезана по краям, поэтому считаем, где луна оказалась на экране
    function findMoon() {
        moon = null;
        if (!scene.moon || !img || !img.naturalWidth) {
            return;
        }
        const pw = mover.offsetWidth;
        const ph = mover.offsetHeight;
        const k = Math.max(pw / img.naturalWidth, ph / img.naturalHeight);
        const iw = img.naturalWidth * k;
        const ih = img.naturalHeight * k;
        const focus = getComputedStyle(img).objectPosition.split(" ").map(function (v) { return parseFloat(v) / 100; });
        moon = {
            x: mover.offsetLeft + (pw - iw) * focus[0] + scene.moon[0] * iw,
            y: mover.offsetTop + (ph - ih) * focus[1] + scene.moon[1] * ih,
            size: scene.moon[2] * iw * 4.6 / 128
        };
    }


    /* =====================================================
       РАССТАВИТЬ ВСЁ ПО МЕСТАМ
       ===================================================== */

    let sceneName = "";

    function setup() {
        w = box.clientWidth;
        h = box.clientHeight;
        if (!w || !h) {
            return;
        }
        // Чёткость по экрану, но не больше, чем успевает рисовать устройство
        ratio = Math.min(window.devicePixelRatio || 1, quality < 1 ? 1.25 : 2, Math.sqrt(2600000 / (w * h)));
        ratio = Math.max(0.75, ratio);
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);

        sceneName = hero.getAttribute("data-scene");
        scene = SCENES[sceneName] || {};
        things = [];
        flock = null;
        shells = [];
        sparks = [];
        nextShell = 0.5;

        // На маленькой картине меньше летает
        const area = Math.max(0.34, Math.min(1.7, w * h / 480000)) * quality;
        Object.keys(scene).forEach(function (kind) {
            if (kind === "bird" || kind === "goose" || kind === "crane") {
                flock = newFlock(kind, w < 600 ? Math.max(2, Math.round(scene[kind] * 0.7)) : scene[kind]);
            } else if (NEW[kind]) {
                const fixed = kind === "mist" || kind === "dragonfly";
                const count = fixed ? Math.round(scene[kind] * (w < 600 ? 0.75 : 1)) : Math.max(3, Math.round(scene[kind] * area));
                for (let i = 0; i < count; i++) {
                    things.push(NEW[kind](true));
                }
            }
        });
        // Дальние рисуются раньше ближних
        things.sort(function (a, b) { return (a.near || 0) - (b.near || 0); });
        findMoon();
    }

    if (img) {
        img.addEventListener("load", findMoon);
    }


    /* =====================================================
       КАДР ЗА КАДРОМ
       ===================================================== */

    // Картина чуть сдвигается за мышкой, появляется глубина.
    // При прокрутке её двигает сам браузер (раздел 5 в dashboard.css)
    let aimX = 0;
    let aimY = 0;
    let shiftX = 0;
    let shiftY = 0;

    let frame = 0;
    let last = 0;
    let visible = true;
    let paused = false;

    function tick(stamp) {
        frame = requestAnimationFrame(tick);
        const real = (stamp - last) / 1000;
        last = stamp;
        const dt = Math.min(Math.max(real, 0.001), 0.05);
        watchSpeed(real);
        time += dt;

        const soft = 1 - Math.exp(-dt * 4);
        const nx = shiftX + (aimX - shiftX) * soft;
        const ny = shiftY + (aimY - shiftY) * soft;
        if (img && (Math.abs(nx - shiftX) > 0.004 || Math.abs(ny - shiftY) > 0.004)) {
            mover.style.transform = "translate3d(" + nx.toFixed(2) + "px, " + ny.toFixed(2) + "px, 0)";
        }
        shiftX = nx;
        shiftY = ny;

        // Ветер дышит, порыв быстро налетает и медленно стихает
        gust *= Math.exp(-dt * 1.25);
        const calm = Math.exp(-dt * 6);
        hand.vx *= calm;
        hand.vy *= calm;
        const breath = 1 + Math.sin(time * 0.31) * 0.3 + Math.sin(time * 0.83 + 1) * 0.16;
        wind += ((scene.wind || 1) * breath + gust - wind) * Math.min(1, dt * 5);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (moon) {
            const glow = 0.42 + Math.sin(time * 0.75) * 0.13;
            put(stamps("glow").sharp[0], moon.x + shiftX, moon.y + shiftY, moon.size, moon.size, 0, glow);
        }
        if (flock) {
            moveFlock(dt);
        }
        if (scene.firework) {
            moveFire(dt);
        }
        let gone = false;
        for (let i = 0; i < things.length; i++) {
            if (!MOVE[things[i].kind](things[i], dt)) {
                things[i].dead = gone = true;
            }
        }
        if (gone) {
            things = things.filter(function (t) { return !t.dead; });
        }
        if (scene.rain) {
            drawRain(sceneName);
        }
    }

    // Если кадры опаздывают, один или два раза убавляем летящее и чёткость
    let slow = 0;
    let seen = 0;
    function watchSpeed(real) {
        if (quality < 0.5 || real > 0.25) {
            return;
        }
        seen += 1;
        slow += real > 0.027 ? 1 : 0;
        if (seen === 100) {
            if (slow > 45) {
                quality *= 0.62;
                setup();
            }
            seen = slow = 0;
        }
    }

    function refresh() {
        cancelAnimationFrame(frame);
        frame = 0;
        if (reduce.matches || document.hidden || !visible || paused) {
            return;
        }
        last = performance.now();
        frame = requestAnimationFrame(tick);
    }

    setup();
    refresh();


    /* ---------- Мышка и палец ---------- */

    let lastMove = 0;
    hero.addEventListener("pointermove", function (e) {
        const r = hero.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        const dt = Math.max(8, e.timeStamp - lastMove);
        if (dt < 120) {
            hand.vx = hand.vx * 0.6 + (x - hand.x) / dt * 1000 * 0.4;
            hand.vy = hand.vy * 0.6 + (y - hand.y) / dt * 1000 * 0.4;
        }
        hand.x = x;
        hand.y = y;
        lastMove = e.timeStamp;
        if (e.pointerType === "mouse") {
            aimX = (x / r.width - 0.5) * -20;
            aimY = (y / r.height - 0.5) * -12;
        }
    }, { passive: true });

    hero.addEventListener("pointerleave", function () {
        aimX = aimY = 0;
        hand.x = hand.y = -999;
    });

    // Нажали на картину: порыв ветра, а летней ночью ещё один залп
    hero.addEventListener("click", function (e) {
        if (e.target.closest("a, button, input")) {
            return;
        }
        const r = hero.getBoundingClientRect();
        if (scene.firework) {
            launch(e.clientX - r.left, Math.min(e.clientY - r.top, h * 0.5));
        } else {
            gust = 3.2;
        }
    });


    /* ---------- Размер, видимость, время года ---------- */

    let timer = 0;
    const sizes = new ResizeObserver(function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
            if (box.clientWidth !== w || box.clientHeight !== h) {
                setup();
            }
        }, 60);
    });
    sizes.observe(box);

    const sight = new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        refresh();
    });
    sight.observe(hero);

    document.addEventListener("visibilitychange", refresh);
    reduce.addEventListener("change", function () {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        refresh();
    });
    window.addEventListener("seasonchange", setup);


    // Для карточек: порыв ветра и горсть лепестков, листьев или снега
    // из-под карточки. x и y — точка на экране
    return {
        // На время игры погода в шапке отдыхает
        pause: function (yes) {
            paused = yes;
            refresh();
        },
        stop: function () {
            paused = true;
            refresh();
            sizes.disconnect();
            sight.disconnect();
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener("seasonchange", setup);
            canvas.remove();
        },
        gust: function (power) {
            gust = power || 3.4;
        },
        puff: function (x, y) {
            if (reduce.matches) {
                return;
            }
            const r = box.getBoundingClientRect();
            const kind = ["petal", "maple", "snow", "sheet", "drop"].find(function (k) { return scene[k]; }) || "drop";
            for (let i = 0; i < Math.round(18 * quality); i++) {
                const t = NEW[kind](false);
                const a = rand(-3.1, 0.15);
                const v = rand(120, 420);
                t.once = true;
                t.x = x - r.left + rand(-60, 60);
                t.y = y - r.top + rand(-40, 40);
                t.vx = Math.cos(a) * v;
                t.vy = Math.sin(a) * v;
                things.push(t);
            }
        }
    };
};

(function () {
    const hero = document.querySelector(".page-hero");
    if (hero && hero.querySelector(".art-move img")) {
        window.artWeather = window.artLive(hero);
    }
})();
