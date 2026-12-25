/*
    АРЕНА КВИЗА: АВАТАРКИ, ТРИБУНЫ И ЗОНЫ ОТВЕТОВ

    Что тут есть:
    1. Аватарка. Каждый игрок собирает себе человечка: кожа, причёска,
       цвет волос, одежда, глаза и головной убор. Аватарка хранится
       в браузере (ключ quizAvatar), а если вошёл в аккаунт, account.js
       переносит её на другие устройства.
    2. Арена. Сверху большой экран, посередине поле, по бокам и снизу
       трибуны с местами. Пока ждём начала, можно ходить и сидеть
       на трибунах. Во время вопроса на поле загораются зоны ответов
       А, Б, В, Г: чтобы ответить, нужно дойти до своей зоны и постоять
       в ней, пока не заполнится круг под ногами. Ответ уходит в базу
       (quiz_answer), очки и время по-прежнему считает база, поэтому
       у всех честно. После вопроса верная зона светится, над игроками
       видно, кто сколько получил. В конце тройка лучших на пьедестале.
    3. Живая связь. Где стоят другие игроки и как они выглядят, сайт
       узнаёт через Supabase Realtime: канал quiz-arena-КОД. Каждый
       сам сообщает, где стоит его человечек (несколько раз в секунду,
       только пока он идёт). Если живой связи нет, игра всё равно
       работает: остальные игроки сидят на трибунах.

    Управление:
    - компьютер: WASD или стрелки, клик мышкой по полю — идти туда,
      E или пробел — сесть или встать, 1–4 — реплики;
    - телефон: джойстик слева внизу или касание по полю.

    quiz.js пользуется этим так:
        QuizArena.create({ client, code, nick, onAnswer, deadline })
        arena.update(state)       — каждый ответ quiz_state
        arena.goToZone(i)         — нажали вариант на экране
        arena.destroy()           — вышли из турнира
        QuizArena.openEditor(...) — окно «Аватар»
*/

(function () {
    "use strict";

    /* ---------- Аватарка: части и цвета ---------- */

    const AVATAR_KEY = "quizAvatar";

    const SKINS = ["#fde3cc", "#f5c9a3", "#e2a97d", "#c68a52", "#93603a", "#5e3b24"];
    const HAIR_COLORS = ["#2b2118", "#5b3a26", "#a0612f", "#d9b46f", "#f1e2b8", "#b9b9b9", "#c0392b", "#6c5ce7", "#16a085", "#ff7eb6"];
    const SHIRTS = ["#e74c3c", "#e67e22", "#f1c40f", "#2ecc71", "#16a085", "#3498db", "#6c5ce7", "#ff7eb6", "#34495e", "#ecf0f1", "#8e5a3c", "#c0d84a"];
    const HAIR_NAMES = ["Без волос", "Короткая", "Ёжик", "Длинные", "Пучок", "Кудри"];
    const EYE_NAMES = ["Точки", "Улыбка", "Очки", "Тёмные очки", "Сонные"];
    const HAT_NAMES = ["Без шапки", "Кепка", "Каска пожарного", "Корона", "Колпак Деда Мороза", "Наушники", "Шапка с помпоном", "Бантик"];

    // Порядок в аватарке: [кожа, причёска, цвет волос, одежда, глаза, головной убор]
    const SIZES = [SKINS.length, HAIR_NAMES.length, HAIR_COLORS.length, SHIRTS.length, EYE_NAMES.length, HAT_NAMES.length];

    function hash(text) {
        let h = 2166136261;
        const s = String(text || "");
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    // Аватарка по нику: пока человек не собрал свою, у него всё равно
    // свой постоянный вид
    function avatarFor(nick) {
        let h = hash(String(nick || "").toLowerCase());
        return SIZES.map(function (n, i) {
            const v = h % n;
            h = Math.floor(h / n) ^ (i * 2654435761 >>> 0);
            h = h >>> 0;
            return i === 5 ? (v % 3 === 0 ? v : 0) : v;
        });
    }

    function normAvatar(a) {
        if (typeof a === "string") {
            a = a.split(".").map(Number);
        }
        if (!Array.isArray(a) || a.length !== SIZES.length) {
            return null;
        }
        const out = [];
        for (let i = 0; i < SIZES.length; i++) {
            const v = Math.floor(Number(a[i]));
            if (!isFinite(v) || v < 0 || v >= SIZES[i]) {
                return null;
            }
            out.push(v);
        }
        return out;
    }

    function encode(a) {
        return a.join(".");
    }

    function readAvatar() {
        try {
            return normAvatar(localStorage.getItem(AVATAR_KEY));
        } catch (e) {
            return null;
        }
    }

    function saveAvatar(a) {
        try {
            localStorage.setItem(AVATAR_KEY, encode(a));
        } catch (e) {}
    }

    function randomAvatar() {
        return SIZES.map(function (n) { return Math.floor(Math.random() * n); });
    }

    /* ---------- Рисование человечка ---------- */

    function shade(hex, k) {
        const n = parseInt(hex.slice(1), 16);
        let r = (n >> 16) & 255;
        let g = (n >> 8) & 255;
        let b = n & 255;
        if (k < 0) {
            r = Math.round(r * (1 + k));
            g = Math.round(g * (1 + k));
            b = Math.round(b * (1 + k));
        } else {
            r = Math.round(r + (255 - r) * k);
            g = Math.round(g + (255 - g) * k);
            b = Math.round(b + (255 - b) * k);
        }
        return "rgb(" + r + "," + g + "," + b + ")";
    }

    function rrect(c, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        c.beginPath();
        c.moveTo(x + r, y);
        c.arcTo(x + w, y, x + w, y + h, r);
        c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r);
        c.arcTo(x, y, x + w, y, r);
        c.closePath();
    }

    function circle(c, x, y, r) {
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
    }

    const INK = "#2b2430";

    // x, y — где стоят ноги; S — рост человечка.
    // o: { t, walking, sitting, facing (-1 влево, 1 вправо, 0 лицом, 2 спиной),
    //      mood ("win", "sad"), blink, jump, ring }
    function drawAvatar(c, x, y, S, a, o) {
        o = o || {};
        a = normAvatar(a) || avatarFor("");
        const skin = SKINS[a[0]];
        const hs = a[1];
        const hc = HAIR_COLORS[a[2]];
        const shirt = SHIRTS[a[3]];
        const eyes = a[4];
        const hat = a[5];
        const t = o.t || 0;
        const face = o.facing || 0;
        const walkS = o.walking ? Math.sin(t * 13) : 0;
        const bob = o.walking ? Math.abs(Math.sin(t * 13)) * S * 0.035 : Math.sin(t * 2.4) * S * 0.008;
        const jump = o.jump ? Math.abs(Math.sin(t * 9)) * S * 0.16 : 0;
        const sit = !!o.sitting;

        // Тень
        c.fillStyle = "rgba(0,0,0,0.22)";
        c.beginPath();
        c.ellipse(x, y, S * 0.3, S * 0.085, 0, 0, Math.PI * 2);
        c.fill();

        const by = y - bob - jump - (sit ? S * 0.06 : 0);

        // Ноги
        if (!sit) {
            c.fillStyle = "#3a3440";
            c.beginPath();
            c.ellipse(x - S * 0.11, by - S * 0.035 + walkS * S * 0.035, S * 0.075, S * 0.05, 0, 0, Math.PI * 2);
            c.ellipse(x + S * 0.11, by - S * 0.035 - walkS * S * 0.035, S * 0.075, S * 0.05, 0, 0, Math.PI * 2);
            c.fill();
        } else {
            c.fillStyle = "#3a3440";
            rrect(c, x - S * 0.2, by - S * 0.07, S * 0.17, S * 0.08, S * 0.04);
            c.fill();
            rrect(c, x + S * 0.03, by - S * 0.07, S * 0.17, S * 0.08, S * 0.04);
            c.fill();
        }

        // Туловище
        const top = by - S * (sit ? 0.42 : 0.47);
        const bottom = by - S * (sit ? 0.05 : 0.08);
        rrect(c, x - S * 0.23, top, S * 0.46, bottom - top, S * 0.15);
        c.fillStyle = shirt;
        c.fill();
        c.fillStyle = "rgba(0,0,0,0.12)";
        rrect(c, x - S * 0.23, bottom - S * 0.09, S * 0.46, S * 0.09, S * 0.05);
        c.fill();

        // Руки
        c.fillStyle = shade(shirt, -0.18);
        circle(c, x - S * 0.255, top + S * 0.17 + walkS * S * 0.03, S * 0.068);
        c.fill();
        circle(c, x + S * 0.255, top + S * 0.17 - walkS * S * 0.03, S * 0.068);
        c.fill();
        c.fillStyle = skin;
        circle(c, x - S * 0.26, top + S * 0.24 + walkS * S * 0.03, S * 0.045);
        c.fill();
        circle(c, x + S * 0.26, top + S * 0.24 - walkS * S * 0.03, S * 0.045);
        c.fill();

        // Голова
        const r = S * 0.25;
        const hx = x + face * S * 0.012 * (face === 2 ? 0 : 1);
        const hy = top - r * 0.78;

        // Длинные волосы сзади головы
        if (hs === 3) {
            c.fillStyle = hc;
            rrect(c, hx - r * 1.06, hy - r * 0.45, r * 2.12, r * 1.6, r * 0.55);
            c.fill();
        }

        c.fillStyle = skin;
        circle(c, hx, hy, r);
        c.fill();
        c.strokeStyle = "rgba(0,0,0,0.08)";
        c.lineWidth = S * 0.012;
        c.stroke();

        if (face !== 2) {
            drawFace(c, hx, hy, r, eyes, face, o);
        }
        drawHair(c, hx, hy, r, hs, hc, face);
        drawHat(c, hx, hy, r, hat, shirt, face);
    }

    function drawFace(c, hx, hy, r, eyes, face, o) {
        const shift = face === -1 ? -r * 0.18 : face === 1 ? r * 0.18 : 0;
        const ey = hy + r * 0.08;
        const lx = hx - r * 0.38 + shift;
        const rx = hx + r * 0.38 + shift;
        const happy = o.mood === "win";
        const sad = o.mood === "sad";

        // Румянец
        c.fillStyle = "rgba(255,120,140,0.28)";
        c.beginPath();
        c.ellipse(hx - r * 0.62 + shift, hy + r * 0.38, r * 0.17, r * 0.1, 0, 0, Math.PI * 2);
        c.ellipse(hx + r * 0.62 + shift, hy + r * 0.38, r * 0.17, r * 0.1, 0, 0, Math.PI * 2);
        c.fill();

        c.strokeStyle = INK;
        c.fillStyle = INK;
        c.lineCap = "round";
        c.lineWidth = r * 0.1;

        const closed = o.blink && eyes !== 3;
        if (happy || eyes === 1) {
            [lx, rx].forEach(function (ex) {
                c.beginPath();
                c.arc(ex, ey + r * 0.06, r * 0.14, Math.PI * 1.1, Math.PI * 1.9);
                c.stroke();
            });
        } else if (eyes === 3) {
            c.fillStyle = "#1d1b22";
            rrect(c, lx - r * 0.26, ey - r * 0.16, r * 0.52, r * 0.3, r * 0.12);
            c.fill();
            rrect(c, rx - r * 0.26, ey - r * 0.16, r * 0.52, r * 0.3, r * 0.12);
            c.fill();
            c.lineWidth = r * 0.07;
            c.beginPath();
            c.moveTo(lx + r * 0.26, ey - r * 0.06);
            c.lineTo(rx - r * 0.26, ey - r * 0.06);
            c.stroke();
            c.fillStyle = "rgba(255,255,255,0.45)";
            rrect(c, lx - r * 0.18, ey - r * 0.11, r * 0.14, r * 0.07, r * 0.03);
            c.fill();
            rrect(c, rx - r * 0.18, ey - r * 0.11, r * 0.14, r * 0.07, r * 0.03);
            c.fill();
        } else if (closed || eyes === 4) {
            [lx, rx].forEach(function (ex) {
                c.beginPath();
                if (eyes === 4 && !closed) {
                    c.arc(ex, ey - r * 0.04, r * 0.12, Math.PI * 0.15, Math.PI * 0.85);
                } else {
                    c.moveTo(ex - r * 0.11, ey);
                    c.lineTo(ex + r * 0.11, ey);
                }
                c.stroke();
            });
        } else {
            circle(c, lx, ey, r * 0.1);
            c.fill();
            circle(c, rx, ey, r * 0.1);
            c.fill();
            c.fillStyle = "#ffffff";
            circle(c, lx + r * 0.035, ey - r * 0.04, r * 0.035);
            c.fill();
            circle(c, rx + r * 0.035, ey - r * 0.04, r * 0.035);
            c.fill();
        }

        if (eyes === 2) {
            c.strokeStyle = INK;
            c.lineWidth = r * 0.07;
            circle(c, lx, ey, r * 0.24);
            c.stroke();
            circle(c, rx, ey, r * 0.24);
            c.stroke();
            c.beginPath();
            c.moveTo(lx + r * 0.24, ey);
            c.lineTo(rx - r * 0.24, ey);
            c.stroke();
        }

        // Рот
        c.strokeStyle = INK;
        c.lineWidth = r * 0.09;
        const mx = hx + shift * 0.8;
        const my = hy + r * 0.46;
        if (happy) {
            c.fillStyle = "#7a2333";
            c.beginPath();
            c.arc(mx, my - r * 0.05, r * 0.2, 0, Math.PI);
            c.closePath();
            c.fill();
        } else if (sad) {
            c.beginPath();
            c.arc(mx, my + r * 0.14, r * 0.15, Math.PI * 1.2, Math.PI * 1.8);
            c.stroke();
        } else {
            c.beginPath();
            c.arc(mx, my - r * 0.1, r * 0.17, Math.PI * 0.2, Math.PI * 0.8);
            c.stroke();
        }
    }

    function drawHair(c, hx, hy, r, hs, hc, face) {
        if (!hs) {
            return;
        }
        c.fillStyle = hc;
        if (face === 2) {
            circle(c, hx, hy - r * 0.02, r * 1.03);
            c.fill();
            if (hs === 4) {
                circle(c, hx, hy - r * 1.08, r * 0.4);
                c.fill();
            }
            return;
        }
        // Шапочка волос на макушке
        const cap = function (low) {
            c.beginPath();
            c.arc(hx, hy, r * 1.04, Math.PI * 1.0, Math.PI * 2.0);
            c.lineTo(hx + r * 1.02, hy - r * low);
            c.quadraticCurveTo(hx + r * 0.5, hy - r * (low + 0.32), hx, hy - r * (low + 0.08));
            c.quadraticCurveTo(hx - r * 0.5, hy - r * (low + 0.36), hx - r * 1.02, hy - r * low);
            c.closePath();
            c.fill();
        };
        if (hs === 1) {
            cap(0.12);
        } else if (hs === 2) {
            cap(0.2);
            c.beginPath();
            const n = 6;
            for (let i = 0; i <= n; i++) {
                const ang = Math.PI * (1.08 + 0.84 * i / n);
                const px = hx + Math.cos(ang) * r * 0.95;
                const py = hy + Math.sin(ang) * r * 0.95;
                const ox = hx + Math.cos(ang) * r * 1.42;
                const oy = hy + Math.sin(ang) * r * 1.42;
                if (i === 0) {
                    c.moveTo(px, py);
                }
                const nx = hx + Math.cos(ang + Math.PI * 0.07) * r * 0.95;
                const ny = hy + Math.sin(ang + Math.PI * 0.07) * r * 0.95;
                c.lineTo(ox, oy);
                c.lineTo(nx, ny);
            }
            c.closePath();
            c.fill();
        } else if (hs === 3) {
            cap(0.05);
            rrect(c, hx - r * 1.06, hy - r * 0.3, r * 0.3, r * 1.25, r * 0.15);
            c.fill();
            rrect(c, hx + r * 0.76, hy - r * 0.3, r * 0.3, r * 1.25, r * 0.15);
            c.fill();
        } else if (hs === 4) {
            cap(0.18);
            circle(c, hx, hy - r * 1.12, r * 0.42);
            c.fill();
        } else if (hs === 5) {
            cap(0.22);
            for (let i = 0; i < 9; i++) {
                const ang = Math.PI * (0.95 + 1.1 * i / 8);
                circle(c, hx + Math.cos(ang) * r * 0.92, hy + Math.sin(ang) * r * 0.92, r * 0.3);
                c.fill();
            }
        }
    }

    function drawHat(c, hx, hy, r, hat, shirt, face) {
        if (!hat) {
            return;
        }
        const f = face === 2 ? 0 : face;
        if (hat === 1) {
            c.fillStyle = shirt;
            c.beginPath();
            c.arc(hx, hy - r * 0.15, r * 1.06, Math.PI, Math.PI * 2);
            c.closePath();
            c.fill();
            if (face !== 2) {
                c.fillStyle = shade(shirt, -0.22);
                c.beginPath();
                c.ellipse(hx + f * r * 0.55, hy - r * 0.17, r * 0.95, r * 0.22, 0, 0, Math.PI * 2);
                c.fill();
            }
            c.fillStyle = "#ffffff";
            circle(c, hx, hy - r * 1.18, r * 0.12);
            c.fill();
        } else if (hat === 2) {
            c.fillStyle = "#c0392b";
            c.beginPath();
            c.ellipse(hx, hy - r * 0.18, r * 1.42, r * 0.3, 0, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = "#e74c3c";
            c.beginPath();
            c.arc(hx, hy - r * 0.25, r * 1.08, Math.PI, Math.PI * 2);
            c.closePath();
            c.fill();
            c.strokeStyle = "#a93226";
            c.lineWidth = r * 0.12;
            c.beginPath();
            c.moveTo(hx, hy - r * 1.3);
            c.lineTo(hx, hy - r * 0.35);
            c.stroke();
            if (face !== 2) {
                c.fillStyle = "#f4c430";
                c.beginPath();
                c.moveTo(hx, hy - r * 0.95);
                c.lineTo(hx + r * 0.28, hy - r * 0.78);
                c.lineTo(hx + r * 0.2, hy - r * 0.4);
                c.lineTo(hx, hy - r * 0.3);
                c.lineTo(hx - r * 0.2, hy - r * 0.4);
                c.lineTo(hx - r * 0.28, hy - r * 0.78);
                c.closePath();
                c.fill();
            }
        } else if (hat === 3) {
            c.fillStyle = "#f2c94c";
            c.beginPath();
            const b = hy - r * 0.78;
            c.moveTo(hx - r * 0.72, b);
            c.lineTo(hx - r * 0.8, b - r * 0.62);
            c.lineTo(hx - r * 0.38, b - r * 0.3);
            c.lineTo(hx, b - r * 0.78);
            c.lineTo(hx + r * 0.38, b - r * 0.3);
            c.lineTo(hx + r * 0.8, b - r * 0.62);
            c.lineTo(hx + r * 0.72, b);
            c.closePath();
            c.fill();
            c.fillStyle = "#e74c3c";
            circle(c, hx, b - r * 0.16, r * 0.1);
            c.fill();
            c.fillStyle = "#3498db";
            circle(c, hx - r * 0.42, b - r * 0.12, r * 0.07);
            c.fill();
            circle(c, hx + r * 0.42, b - r * 0.12, r * 0.07);
            c.fill();
        } else if (hat === 4) {
            c.fillStyle = "#d63031";
            c.beginPath();
            c.moveTo(hx - r * 0.98, hy - r * 0.45);
            c.quadraticCurveTo(hx - r * 0.2, hy - r * 1.9, hx + r * 1.05, hy - r * 1.55);
            c.quadraticCurveTo(hx + r * 0.6, hy - r * 1.05, hx + r * 0.98, hy - r * 0.45);
            c.closePath();
            c.fill();
            c.fillStyle = "#ffffff";
            rrect(c, hx - r * 1.08, hy - r * 0.68, r * 2.16, r * 0.34, r * 0.17);
            c.fill();
            circle(c, hx + r * 1.08, hy - r * 1.55, r * 0.2);
            c.fill();
        } else if (hat === 5) {
            c.strokeStyle = "#2d3436";
            c.lineWidth = r * 0.17;
            c.beginPath();
            c.arc(hx, hy - r * 0.05, r * 1.12, Math.PI * 1.05, Math.PI * 1.95);
            c.stroke();
            c.fillStyle = shirt;
            rrect(c, hx - r * 1.28, hy - r * 0.32, r * 0.36, r * 0.62, r * 0.14);
            c.fill();
            rrect(c, hx + r * 0.92, hy - r * 0.32, r * 0.36, r * 0.62, r * 0.14);
            c.fill();
        } else if (hat === 6) {
            const col = shade(shirt, 0.25);
            c.fillStyle = col;
            c.beginPath();
            c.arc(hx, hy - r * 0.28, r * 1.05, Math.PI, Math.PI * 2);
            c.closePath();
            c.fill();
            c.fillStyle = shade(shirt, -0.1);
            rrect(c, hx - r * 1.1, hy - r * 0.48, r * 2.2, r * 0.36, r * 0.16);
            c.fill();
            c.fillStyle = "#ffffff";
            circle(c, hx, hy - r * 1.38, r * 0.22);
            c.fill();
        } else if (hat === 7) {
            c.fillStyle = "#ff6fa5";
            const bx = hx + r * 0.58;
            const byy = hy - r * 0.85;
            c.beginPath();
            c.moveTo(bx, byy);
            c.lineTo(bx - r * 0.42, byy - r * 0.26);
            c.lineTo(bx - r * 0.42, byy + r * 0.26);
            c.closePath();
            c.moveTo(bx, byy);
            c.lineTo(bx + r * 0.42, byy - r * 0.26);
            c.lineTo(bx + r * 0.42, byy + r * 0.26);
            c.closePath();
            c.fill();
            c.fillStyle = "#e84393";
            circle(c, bx, byy, r * 0.12);
            c.fill();
        }
    }

    /* ---------- Окно «Аватар» ---------- */

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) {
            e.className = cls;
        }
        if (text !== undefined && text !== null) {
            e.textContent = text;
        }
        return e;
    }

    function button(cls, text, onClick, label) {
        const b = el("button", cls, text);
        b.type = "button";
        if (label) {
            b.setAttribute("aria-label", label);
        }
        if (onClick) {
            b.addEventListener("click", onClick);
        }
        return b;
    }

    let editorOpen = null;

    // opts: { nick, first, onDone(avatar) }
    function openEditor(opts) {
        opts = opts || {};
        if (editorOpen) {
            editorOpen.remove();
        }
        let av = (readAvatar() || avatarFor(opts.nick)).slice();
        const back = document.activeElement;

        const modal = el("div", "qa-modal");
        const card = el("div", "qa-card");
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-modal", "true");
        card.setAttribute("aria-labelledby", "qaEditTitle");
        modal.appendChild(card);
        editorOpen = modal;

        const title = el("h2", null, opts.first ? "Собери свою аватарку" : "Аватарка");
        title.id = "qaEditTitle";
        card.appendChild(title);
        card.appendChild(el("p", "qa-muted", "Её увидят другие игроки на арене. Потом её можно поменять."));

        const body = el("div", "qa-ed");
        const stage = el("div", "qa-stage");
        const canvas = el("canvas", "qa-preview");
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", "Как выглядит аватарка");
        stage.appendChild(canvas);
        if (opts.nick) {
            stage.appendChild(el("strong", "qa-stage-nick", opts.nick));
        }
        body.appendChild(stage);

        const parts = el("div", "qa-parts");
        body.appendChild(parts);
        card.appendChild(body);

        function stepRow(label, idx, names) {
            const row = el("div", "qa-row");
            row.appendChild(el("span", "qa-label", label));
            const ctl = el("div", "qa-step");
            const value = el("span", "qa-value");
            const set = function (d) {
                av[idx] = (av[idx] + d + SIZES[idx]) % SIZES[idx];
                value.textContent = names[av[idx]];
            };
            ctl.appendChild(button("qa-arrow", "‹", function () { set(-1); }, label + ": назад"));
            ctl.appendChild(value);
            ctl.appendChild(button("qa-arrow", "›", function () { set(1); }, label + ": дальше"));
            value.textContent = names[av[idx]];
            row.appendChild(ctl);
            row._refresh = function () { value.textContent = names[av[idx]]; };
            return row;
        }

        function colorRow(label, idx, colors) {
            const row = el("div", "qa-row");
            row.appendChild(el("span", "qa-label", label));
            const sw = el("div", "qa-swatches");
            sw.setAttribute("role", "radiogroup");
            sw.setAttribute("aria-label", label);
            colors.forEach(function (col, i) {
                const b = button("qa-swatch", null, function () {
                    av[idx] = i;
                    mark();
                }, label + " " + (i + 1));
                b.style.background = col;
                b.setAttribute("role", "radio");
                sw.appendChild(b);
            });
            const mark = function () {
                Array.prototype.forEach.call(sw.children, function (b, i) {
                    b.setAttribute("aria-checked", i === av[idx] ? "true" : "false");
                });
            };
            mark();
            row.appendChild(sw);
            row._refresh = mark;
            return row;
        }

        const rows = [
            colorRow("Кожа", 0, SKINS),
            stepRow("Причёска", 1, HAIR_NAMES),
            colorRow("Цвет волос", 2, HAIR_COLORS),
            colorRow("Одежда", 3, SHIRTS),
            stepRow("Глаза", 4, EYE_NAMES),
            stepRow("На голове", 5, HAT_NAMES)
        ];
        rows.forEach(function (r) { parts.appendChild(r); });

        const actions = el("div", "qa-actions");
        actions.appendChild(button("secondary-button", "Случайная", function () {
            av = randomAvatar();
            rows.forEach(function (r) { r._refresh(); });
        }));
        const save = button("primary-button", opts.first ? "Готово, дальше" : "Сохранить", function () {
            saveAvatar(av);
            close();
            if (opts.onDone) {
                opts.onDone(av.slice());
            }
        });
        actions.appendChild(save);
        if (!opts.first) {
            actions.appendChild(button("secondary-button", "Отмена", close));
        }
        card.appendChild(actions);

        let raf = 0;
        let blinkAt = performance.now() + 2500;
        function frame(now) {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = canvas.clientWidth || 160;
            const h = canvas.clientHeight || 180;
            if (canvas.width !== Math.round(w * dpr)) {
                canvas.width = Math.round(w * dpr);
                canvas.height = Math.round(h * dpr);
            }
            const c = canvas.getContext("2d");
            c.setTransform(dpr, 0, 0, dpr, 0, 0);
            c.clearRect(0, 0, w, h);
            const blink = now > blinkAt && now < blinkAt + 140;
            if (now > blinkAt + 140) {
                blinkAt = now + 2200 + Math.random() * 2500;
            }
            drawAvatar(c, w / 2, h * 0.9, h * 0.78, av, { t: now / 1000, blink: blink });
            raf = requestAnimationFrame(frame);
        }

        function close() {
            cancelAnimationFrame(raf);
            modal.remove();
            editorOpen = null;
            document.removeEventListener("keydown", onKey);
            if (back && back.focus) {
                back.focus();
            }
        }

        function onKey(e) {
            if (e.key === "Escape" && !opts.first) {
                close();
            }
        }

        modal.addEventListener("click", function (e) {
            if (e.target === modal && !opts.first) {
                close();
            }
        });
        document.addEventListener("keydown", onKey);
        document.body.appendChild(modal);
        raf = requestAnimationFrame(frame);
        save.focus();
    }

    // Маленькая картинка аватарки для списков и шапок
    function avatarImage(av, size) {
        const canvas = el("canvas", "qa-mini");
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(size * dpr);
        canvas.height = Math.round(size * dpr);
        canvas.style.width = size + "px";
        canvas.style.height = size + "px";
        const c = canvas.getContext("2d");
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        // Только голова и плечи: человечек крупнее и ниже рамки
        drawAvatar(c, size / 2, size * 1.25, size * 1.25, av, { t: 0 });
        canvas.setAttribute("aria-hidden", "true");
        return canvas;
    }

    /* ---------- Арена: план ---------- */

    const W = 1200;
    const H = 860;
    const S = 64;                 // рост человечка на арене
    const SPEED = 300;            // шагов в секунду
    const HOLD = 700;             // сколько стоять в зоне, чтобы ответ ушёл
    const BOUNDS = { x0: 24, y0: 172, x1: 1176, y1: 846 };
    const FIELD = { x: 300, y: 196, w: 600, h: 404 };
    const SCREEN = { x: 370, y: 22, w: 460, h: 128 };
    const SPAWN = { x: 600, y: 808 };
    const ZONE_COLORS = ["#ff6b5b", "#3d8bfd", "#f4c430", "#9b6bff", "#1abc9c", "#ff9f43", "#ff6fa5", "#8e9aaf"];
    const LETTERS = "АБВГДЕЖЗ";
    const REACTIONS = ["Ура!", "Хм…", "Ого!", "Удачи!"];

    const SEATS = (function () {
        const s = [];
        [75, 142, 209].forEach(function (x) {
            for (let r = 0; r < 8; r++) {
                s.push({ x: x, y: 236 + r * 70 });
            }
        });
        [991, 1058, 1125].forEach(function (x) {
            for (let r = 0; r < 8; r++) {
                s.push({ x: x, y: 236 + r * 70 });
            }
        });
        [322, 386, 450, 514, 686, 750, 814, 878].forEach(function (x) {
            s.push({ x: x, y: 684 });
            s.push({ x: x, y: 752 });
        });
        return s;
    })();

    const PODIUM = [
        { x: 600, y: 360, w: 120, h: 120, label: "1" },
        { x: 480, y: 392, w: 120, h: 88, label: "2" },
        { x: 720, y: 418, w: 120, h: 62, label: "3" }
    ];

    // Зоны ответов на поле: сетка под число вариантов
    function zonesFor(n) {
        if (!n) {
            return [];
        }
        const cols = n <= 4 ? 2 : n <= 6 ? 3 : 4;
        const rows = Math.ceil(n / cols);
        const gap = 18;
        const zw = (FIELD.w - gap * (cols - 1)) / cols;
        const zh = (FIELD.h - gap * (rows - 1)) / rows;
        const out = [];
        for (let i = 0; i < n; i++) {
            const row = Math.floor(i / cols);
            const inRow = Math.min(cols, n - row * cols);
            const col = i % cols;
            const shift = (cols - inRow) * (zw + gap) / 2;
            out.push({
                i: i,
                x: FIELD.x + shift + col * (zw + gap),
                y: FIELD.y + row * (zh + gap),
                w: zw,
                h: zh,
                color: ZONE_COLORS[i % ZONE_COLORS.length]
            });
        }
        return out;
    }

    function zoneAt(zones, x, y) {
        for (let i = 0; i < zones.length; i++) {
            const z = zones[i];
            if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) {
                return i;
            }
        }
        return -1;
    }

    function clamp(v, a, b) {
        return v < a ? a : v > b ? b : v;
    }

    function readColors() {
        const cs = getComputedStyle(document.documentElement);
        const v = function (name, fb) {
            const x = cs.getPropertyValue(name).trim();
            return x || fb;
        };
        return {
            ink: v("--ink", "#143c31"),
            inkSoft: v("--ink-soft", "#245144"),
            inkText: v("--ink-text", "#b9cdc5"),
            grass: v("--grass", "#d7ec5f"),
            seal: v("--seal", "#c0402d"),
            font: getComputedStyle(document.body).fontFamily || "sans-serif"
        };
    }

    /* ---------- Арена ---------- */

    // opts: { client, code, nick, onAnswer(i) -> Promise, deadline() -> ms }
    function create(opts) {
        const nick = opts.nick;
        const myKey = String(nick).toLowerCase();
        let colors = readColors();

        const node = el("section", "qa-arena");
        node.setAttribute("aria-label", "Арена");
        const view = el("div", "qa-view");
        const canvas = el("canvas", "qa-canvas");
        canvas.setAttribute("tabindex", "0");
        canvas.setAttribute("role", "application");
        canvas.setAttribute("aria-label", "Арена. Ходить стрелками или WASD, клик по полю — идти туда, E — сесть.");
        view.appendChild(canvas);

        const stick = el("div", "qa-stick");
        stick.setAttribute("aria-hidden", "true");
        const knob = el("div", "qa-knob");
        stick.appendChild(knob);
        view.appendChild(stick);

        const hint = el("div", "qa-hint");
        view.appendChild(hint);
        node.appendChild(view);

        const bar = el("div", "qa-bar");
        const reacts = el("div", "qa-reacts");
        REACTIONS.forEach(function (t, i) {
            reacts.appendChild(button("qa-react", t, function () { react(i); }, "Сказать: " + t));
        });
        bar.appendChild(reacts);
        const sitBtn = button("secondary-button small-button qa-sit", "Сесть", function () { toggleSit(); });
        bar.appendChild(sitBtn);
        bar.appendChild(button("secondary-button small-button qa-edit", "Аватарка", function () {
            openEditor({
                nick: nick,
                onDone: function (a) {
                    me.av = a;
                    track();
                }
            });
        }));
        const online = el("span", "qa-online");
        bar.appendChild(online);
        node.appendChild(bar);

        const me = {
            key: myKey,
            nick: nick,
            av: readAvatar() || avatarFor(nick),
            x: SPAWN.x + (Math.random() * 120 - 60),
            y: SPAWN.y - Math.random() * 30,
            facing: 0,
            walking: false,
            seat: -1,
            target: null,          // { x, y, seat, zone }
            mood: null,
            moodUntil: 0,
            bubble: null,
            popup: null,
            lastMoveAt: 0
        };

        const others = new Map();  // key -> { nick, av, x, y, tx, ty, facing, seat, walking, seen, bubble, popup }
        let players = [];          // из quiz_state
        let s = null;              // последний quiz_state
        let zones = [];
        let qKey = "";             // какой вопрос сейчас: "idx"
        let armed = false;         // двинулся ли игрок после начала вопроса
        let holdZone = -1;
        let holdSince = 0;
        let pending = false;       // ответ отправлен, ждём базу
        let locked = -1;           // мой принятый ответ
        let revealKey = "";
        let finalDone = false;
        let confetti = [];
        let alive = true;
        let visible = true;
        let lastSent = 0;
        let lastSentX = 0;
        let lastSentY = 0;
        let lastSentSeat = -2;
        let heartbeat = 0;
        let channel = null;
        let live = "off";          // "off", "wait", "on"
        const keys = new Set();
        const joy = { on: false, id: null, dx: 0, dy: 0 };
        let blinkAt = performance.now() + 3000;

        /* --- Живая связь --- */

        function setOnline() {
            const n = others.size + 1;
            if (live === "on") {
                online.textContent = "На арене: " + n;
                online.title = "";
            } else if (live === "wait") {
                online.textContent = "Подключаюсь…";
            } else {
                online.textContent = "Без живой связи";
                online.title = "Других игроков видно на трибунах, но не видно, как они ходят";
            }
        }

        function track() {
            if (channel && live === "on") {
                channel.track({ n: nick, a: encode(me.av) }).catch(function () {});
                sendMove(true);
            }
        }

        function sendMove(force) {
            if (!channel || live !== "on") {
                return;
            }
            const now = performance.now();
            const moved = Math.abs(me.x - lastSentX) + Math.abs(me.y - lastSentY) > 1.5 || me.seat !== lastSentSeat;
            if (!force && (!moved || now - lastSent < 220) && now - heartbeat < 3000) {
                return;
            }
            lastSent = now;
            heartbeat = now;
            lastSentX = me.x;
            lastSentY = me.y;
            lastSentSeat = me.seat;
            channel.send({
                type: "broadcast",
                event: "mv",
                payload: { k: myKey, x: Math.round(me.x), y: Math.round(me.y), f: me.facing, s: me.seat, w: me.walking ? 1 : 0 }
            }).catch(function () {});
        }

        function other(key) {
            let o = others.get(key);
            if (!o) {
                o = { nick: key, av: avatarFor(key), x: SPAWN.x, y: SPAWN.y, tx: SPAWN.x, ty: SPAWN.y, facing: 0, seat: -1, walking: false, seen: 0, fresh: true };
                others.set(key, o);
            }
            return o;
        }

        function connect() {
            const client = opts.client;
            if (!client || typeof client.channel !== "function") {
                live = "off";
                setOnline();
                return;
            }
            live = "wait";
            setOnline();
            try {
                channel = client.channel("quiz-arena-" + opts.code, {
                    config: { broadcast: { self: false }, presence: { key: myKey } }
                });
            } catch (e) {
                channel = null;
                live = "off";
                setOnline();
                return;
            }
            channel.on("broadcast", { event: "mv" }, function (msg) {
                const p = msg && msg.payload;
                if (!p || typeof p.k !== "string" || p.k === myKey) {
                    return;
                }
                const o = other(p.k);
                const x = clamp(Number(p.x) || 0, BOUNDS.x0, BOUNDS.x1);
                const y = clamp(Number(p.y) || 0, BOUNDS.y0, BOUNDS.y1);
                if (o.fresh) {
                    o.x = x;
                    o.y = y;
                    o.fresh = false;
                }
                o.tx = x;
                o.ty = y;
                o.facing = [-1, 0, 1, 2].indexOf(p.f) >= 0 ? p.f : 0;
                o.seat = Number.isInteger(p.s) && p.s >= 0 && p.s < SEATS.length ? p.s : -1;
                o.walking = !!p.w;
                o.seen = performance.now();
            });
            channel.on("broadcast", { event: "re" }, function (msg) {
                const p = msg && msg.payload;
                if (!p || typeof p.k !== "string" || p.k === myKey) {
                    return;
                }
                const t = REACTIONS[p.t];
                if (t) {
                    other(p.k).bubble = { text: t, until: performance.now() + 2600 };
                }
            });
            channel.on("broadcast", { event: "hi" }, function () {
                sendMove(true);
            });
            channel.on("presence", { event: "sync" }, function () {
                const st = channel.presenceState();
                const here = new Set();
                Object.keys(st).forEach(function (key) {
                    if (key === myKey) {
                        return;
                    }
                    const metas = st[key];
                    const meta = metas && metas[metas.length - 1];
                    if (!meta) {
                        return;
                    }
                    here.add(key);
                    const o = other(key);
                    o.nick = typeof meta.n === "string" ? meta.n.slice(0, 20) : key;
                    o.av = normAvatar(meta.a) || avatarFor(key);
                });
                Array.from(others.keys()).forEach(function (k) {
                    if (!here.has(k)) {
                        others.delete(k);
                    }
                });
                setOnline();
            });
            channel.subscribe(function (status) {
                if (!alive) {
                    return;
                }
                if (status === "SUBSCRIBED") {
                    live = "on";
                    setOnline();
                    track();
                    channel.send({ type: "broadcast", event: "hi", payload: { k: myKey } }).catch(function () {});
                } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
                    live = "off";
                    others.clear();
                    setOnline();
                }
            });
        }

        function react(i) {
            me.bubble = { text: REACTIONS[i], until: performance.now() + 2600 };
            if (channel && live === "on") {
                channel.send({ type: "broadcast", event: "re", payload: { k: myKey, t: i } }).catch(function () {});
            }
        }

        /* --- Места на трибунах --- */

        function takenSeats() {
            const t = new Set();
            others.forEach(function (o) {
                if (o.seat >= 0) {
                    t.add(o.seat);
                }
            });
            ghosts().forEach(function (g) { t.add(g.seat); });
            return t;
        }

        function nearestSeat(x, y, maxD) {
            const taken = takenSeats();
            let best = -1;
            let bd = maxD * maxD;
            SEATS.forEach(function (p, i) {
                if (taken.has(i) && i !== me.seat) {
                    return;
                }
                const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
                if (d < bd) {
                    bd = d;
                    best = i;
                }
            });
            return best;
        }

        function standUp() {
            if (me.seat >= 0) {
                me.seat = -1;
                me.y = clamp(me.y + 26, BOUNDS.y0, BOUNDS.y1);
                sendMove(true);
            }
        }

        function toggleSit() {
            if (me.seat >= 0) {
                standUp();
                armed = true;
            } else {
                const i = nearestSeat(me.x, me.y, 2000);
                if (i >= 0) {
                    me.target = { x: SEATS[i].x, y: SEATS[i].y, seat: i };
                }
            }
            sitLabel();
        }

        function sitLabel() {
            sitBtn.textContent = me.seat >= 0 ? "Встать" : "Сесть";
        }

        // Игроки турнира без живой связи: сидят на трибунах по порядку с конца
        let ghostCache = { key: "", list: [] };
        function ghosts() {
            const liveKeys = Array.from(others.keys()).join(",");
            const key = players.map(function (p) { return p.nick; }).join(",") + "|" + liveKeys;
            if (ghostCache.key === key) {
                return ghostCache.list;
            }
            const list = [];
            let seat = SEATS.length - 1;
            const used = new Set();
            others.forEach(function (o) {
                if (o.seat >= 0) {
                    used.add(o.seat);
                }
            });
            players.forEach(function (p) {
                const k = String(p.nick).toLowerCase();
                if (k === myKey || others.has(k)) {
                    return;
                }
                while (seat >= 0 && used.has(seat)) {
                    seat--;
                }
                if (seat < 0) {
                    return;
                }
                used.add(seat);
                list.push({ key: k, nick: p.nick, av: avatarFor(k), seat: seat, x: SEATS[seat].x, y: SEATS[seat].y });
                seat--;
            });
            ghostCache = { key: key, list: list };
            return list;
        }

        /* --- Состояние турнира --- */

        function playerBy(key) {
            for (let i = 0; i < players.length; i++) {
                if (String(players[i].nick).toLowerCase() === key) {
                    return players[i];
                }
            }
            return null;
        }

        function popupFor(key, text, good) {
            const o = key === myKey ? me : others.get(key);
            const g = !o ? ghosts().find(function (x) { return x.key === key; }) : null;
            const target = o || g;
            if (target) {
                target.popup = { text: text, good: good, until: performance.now() + 2200 };
            }
        }

        function burst(x, y, n) {
            if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                return;
            }
            for (let i = 0; i < n; i++) {
                const ang = Math.random() * Math.PI * 2;
                const sp = 120 + Math.random() * 260;
                confetti.push({
                    x: x, y: y,
                    vx: Math.cos(ang) * sp,
                    vy: Math.sin(ang) * sp - 220,
                    life: 1.4 + Math.random() * 0.8,
                    color: ZONE_COLORS[i % ZONE_COLORS.length],
                    r: 4 + Math.random() * 4
                });
            }
        }

        function update(state) {
            s = state;
            players = Array.isArray(state.players) ? state.players : [];
            const phase = state.phase;
            const n = state.question && Array.isArray(state.question.options) ? state.question.options.length : 0;
            zones = phase === "question" || phase === "reveal" ? zonesFor(n) : [];

            if (phase === "question") {
                const k = String(state.idx);
                if (k !== qKey) {
                    qKey = k;
                    armed = false;
                    holdZone = -1;
                    pending = false;
                    locked = -1;
                    me.mood = null;
                }
                if (state.my && Number.isInteger(state.my.choice)) {
                    locked = state.my.choice;
                    pending = false;
                }
            } else if (phase === "reveal") {
                const rk = String(state.idx);
                if (rk !== revealKey) {
                    revealKey = rk;
                    holdZone = -1;
                    pending = false;
                    // Кто сколько получил: числа над головами
                    players.forEach(function (p) {
                        const key = String(p.nick).toLowerCase();
                        if (p.last) {
                            popupFor(key, p.last.right ? "+" + p.last.points : "Мимо", !!p.last.right);
                        }
                    });
                    const mine = state.my;
                    if (mine && mine.right) {
                        me.mood = "win";
                        me.moodUntil = performance.now() + 4200;
                        burst(me.x, me.y - S, 26);
                    } else {
                        me.mood = "sad";
                        me.moodUntil = performance.now() + 3500;
                    }
                }
            } else if (phase === "finished" && !finalDone) {
                finalDone = true;
                const place = players.findIndex(function (p) { return p.me; });
                if (place >= 0 && place < 3 && players.length > 1) {
                    const pd = PODIUM[place];
                    me.seat = -1;
                    me.target = { x: pd.x, y: pd.y - 6, podium: true };
                    if (place === 0) {
                        setTimeout(function () { burst(PODIUM[0].x, PODIUM[0].y - S * 1.4, 60); }, 1400);
                    }
                    me.mood = "win";
                    me.moodUntil = performance.now() + 60000;
                } else if (me.seat < 0) {
                    const i = nearestSeat(me.x, me.y, 4000);
                    if (i >= 0) {
                        me.target = { x: SEATS[i].x, y: SEATS[i].y, seat: i };
                    }
                }
            }
            if (phase === "countdown" && me.seat >= 0) {
                // Скоро вопрос: встаём с трибуны
                standUp();
                sitLabel();
            }
            setHint();
        }

        function setHint() {
            const ph = s ? s.phase : "lobby";
            let t = "";
            if (ph === "lobby") {
                t = "Пока ждём начала, можно ходить и сесть на трибуну.";
            } else if (ph === "countdown") {
                t = "Сейчас вопрос: выходи на поле.";
            } else if (ph === "question") {
                if (locked >= 0) {
                    t = "Ответ " + LETTERS.charAt(locked) + " принят.";
                } else if (pending) {
                    t = "Отправляю ответ…";
                } else {
                    t = "Встань в зону своего ответа и постой, пока не заполнится круг.";
                }
            } else if (ph === "reveal") {
                t = s && s.right !== undefined && s.right !== null ? "Верный ответ: " + LETTERS.charAt(s.right) + "." : "";
            } else if (ph === "finished") {
                t = "Турнир окончен.";
            }
            hint.textContent = t;
        }

        /* --- Ответ: стоим в зоне --- */

        function holdUpdate(now) {
            if (!s || s.phase !== "question" || locked >= 0 || pending || !armed || me.seat >= 0) {
                holdZone = -1;
                return;
            }
            const z = zoneAt(zones, me.x, me.y);
            if (z !== holdZone) {
                holdZone = z;
                holdSince = now;
                return;
            }
            if (z >= 0 && now - holdSince >= HOLD) {
                pending = true;
                setHint();
                const idx = s.idx;
                Promise.resolve(opts.onAnswer ? opts.onAnswer(z) : null).then(function (r) {
                    if (!s || s.idx !== idx) {
                        return;
                    }
                    if (r && r.ok) {
                        locked = z;
                        pending = false;
                    } else if (r && r.error === "again") {
                        locked = z;
                        pending = false;
                    } else {
                        pending = false;
                        holdZone = -1;
                    }
                    setHint();
                }).catch(function () {
                    pending = false;
                    holdZone = -1;
                    setHint();
                });
            }
        }

        function goToZone(i) {
            const z = zones[i];
            if (!z) {
                return;
            }
            standUp();
            sitLabel();
            armed = true;
            me.target = { x: z.x + z.w / 2 + (Math.random() * 40 - 20), y: z.y + z.h / 2 + (Math.random() * 30 - 10), zone: i };
        }

        /* --- Управление --- */

        function inputVector() {
            let dx = 0;
            let dy = 0;
            if (keys.has("left")) {
                dx -= 1;
            }
            if (keys.has("right")) {
                dx += 1;
            }
            if (keys.has("up")) {
                dy -= 1;
            }
            if (keys.has("down")) {
                dy += 1;
            }
            if (joy.on) {
                dx += joy.dx;
                dy += joy.dy;
            }
            const len = Math.hypot(dx, dy);
            if (len > 1) {
                dx /= len;
                dy /= len;
            }
            return { dx: dx, dy: dy, len: Math.min(1, len) };
        }

        function typing() {
            const a = document.activeElement;
            return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable);
        }

        function onScreen() {
            const r = node.getBoundingClientRect();
            return r.bottom > 60 && r.top < window.innerHeight - 60 && node.isConnected;
        }

        const KEYMAP = {
            ArrowLeft: "left", KeyA: "left",
            ArrowRight: "right", KeyD: "right",
            ArrowUp: "up", KeyW: "up",
            ArrowDown: "down", KeyS: "down"
        };

        function onKeyDown(e) {
            if (!alive || typing() || !onScreen() || document.querySelector(".qa-modal, .acc-modal")) {
                return;
            }
            const k = KEYMAP[e.code];
            if (k) {
                keys.add(k);
                me.target = null;
                e.preventDefault();
                return;
            }
            if (e.code === "KeyE" || (e.code === "Space" && document.activeElement === canvas)) {
                toggleSit();
                e.preventDefault();
                return;
            }
            const d = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code);
            if (d >= 0) {
                react(d);
            }
        }

        function onKeyUp(e) {
            const k = KEYMAP[e.code];
            if (k) {
                keys.delete(k);
            }
        }

        function onBlur() {
            keys.clear();
            joy.on = false;
            knob.style.transform = "";
        }

        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("keyup", onKeyUp);
        window.addEventListener("blur", onBlur);

        // Касание или клик по арене: идти в эту точку
        let cam = { x: 0, y: 0, scale: 1, follow: false };
        function toWorld(px, py) {
            return { x: px / cam.scale + cam.x, y: py / cam.scale + cam.y };
        }

        canvas.addEventListener("pointerdown", function (e) {
            if (e.pointerType === "touch" && joy.id === e.pointerId) {
                return;
            }
            const r = canvas.getBoundingClientRect();
            const p = toWorld(e.clientX - r.left, e.clientY - r.top);
            const wx = clamp(p.x, BOUNDS.x0, BOUNDS.x1);
            const wy = clamp(p.y, BOUNDS.y0, BOUNDS.y1);
            armed = true;
            // Нажали на свободное место: идём и садимся
            const seat = nearestSeat(wx, wy, 26);
            if (seat >= 0 && (!s || s.phase !== "question")) {
                me.target = { x: SEATS[seat].x, y: SEATS[seat].y, seat: seat };
            } else {
                if (me.seat >= 0) {
                    standUp();
                    sitLabel();
                }
                me.target = { x: wx, y: wy };
            }
        });

        // Джойстик для телефона
        function joyMove(e) {
            const r = stick.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const max = r.width / 2;
            let dx = (e.clientX - cx) / max;
            let dy = (e.clientY - cy) / max;
            const len = Math.hypot(dx, dy);
            if (len > 1) {
                dx /= len;
                dy /= len;
            }
            joy.dx = Math.abs(dx) < 0.12 ? 0 : dx;
            joy.dy = Math.abs(dy) < 0.12 ? 0 : dy;
            knob.style.transform = "translate(" + (dx * max * 0.55) + "px," + (dy * max * 0.55) + "px)";
        }
        stick.addEventListener("pointerdown", function (e) {
            joy.on = true;
            joy.id = e.pointerId;
            me.target = null;
            armed = true;
            if (me.seat >= 0) {
                standUp();
                sitLabel();
            }
            stick.setPointerCapture(e.pointerId);
            joyMove(e);
            e.preventDefault();
        });
        stick.addEventListener("pointermove", function (e) {
            if (joy.on && e.pointerId === joy.id) {
                joyMove(e);
            }
        });
        const joyEnd = function (e) {
            if (e.pointerId === joy.id) {
                joy.on = false;
                joy.dx = 0;
                joy.dy = 0;
                knob.style.transform = "";
            }
        };
        stick.addEventListener("pointerup", joyEnd);
        stick.addEventListener("pointercancel", joyEnd);

        /* --- Движение --- */

        function moveMe(dt, now) {
            const v = inputVector();
            let dx = v.dx;
            let dy = v.dy;
            let speed = SPEED;
            if (v.len > 0) {
                me.target = null;
                if (me.seat >= 0) {
                    standUp();
                    sitLabel();
                }
                armed = true;
            } else if (me.target) {
                const tx = me.target.x - me.x;
                const ty = me.target.y - me.y;
                const d = Math.hypot(tx, ty);
                if (d < 4) {
                    me.x = me.target.x;
                    me.y = me.target.y;
                    if (me.target.seat !== undefined && me.target.seat >= 0) {
                        const taken = takenSeats();
                        if (!taken.has(me.target.seat)) {
                            me.seat = me.target.seat;
                            sitLabel();
                        }
                    }
                    me.target = null;
                    dx = 0;
                    dy = 0;
                } else {
                    dx = tx / d;
                    dy = ty / d;
                    speed = Math.min(SPEED, d / dt);
                }
            }
            const moving = Math.abs(dx) + Math.abs(dy) > 0.01 && me.seat < 0;
            if (moving) {
                me.x = clamp(me.x + dx * speed * dt, BOUNDS.x0, BOUNDS.x1);
                me.y = clamp(me.y + dy * speed * dt, BOUNDS.y0, BOUNDS.y1);
                if (Math.abs(dx) > Math.abs(dy) * 0.6) {
                    me.facing = dx < 0 ? -1 : 1;
                } else {
                    me.facing = dy < 0 ? 2 : 0;
                }
                me.lastMoveAt = now;
            } else if (now - me.lastMoveAt > 400 && me.facing === 2) {
                me.facing = 0;
            }
            me.walking = moving;
            if (me.seat >= 0) {
                me.x = SEATS[me.seat].x;
                me.y = SEATS[me.seat].y;
                me.facing = 0;
            }
            sendMove(false);
        }

        function moveOthers(dt) {
            const now = performance.now();
            others.forEach(function (o) {
                const k = 1 - Math.pow(0.0006, dt);
                o.x += (o.tx - o.x) * k;
                o.y += (o.ty - o.y) * k;
                if (o.seat >= 0) {
                    o.x = SEATS[o.seat].x;
                    o.y = SEATS[o.seat].y;
                }
                if (now - o.seen > 900) {
                    o.walking = false;
                }
            });
        }

        /* --- Рисование --- */

        let cssW = 0;
        let cssH = 0;
        let dpr = 1;

        function resize() {
            const w = view.clientWidth || 600;
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            const fit = w / W;
            let h;
            if (fit >= 0.45) {
                cam.scale = fit;
                cam.follow = false;
                h = Math.round(H * fit);
            } else {
                cam.scale = 0.56;
                cam.follow = true;
                h = Math.round(Math.min(window.innerHeight * 0.62, w * 1.12));
            }
            cssW = w;
            cssH = h;
            canvas.style.height = h + "px";
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            node.classList.toggle("is-phone", cam.follow);
        }

        function camera(dt) {
            if (!cam.follow) {
                cam.x = 0;
                cam.y = 0;
                return;
            }
            const vw = cssW / cam.scale;
            const vh = cssH / cam.scale;
            let fx = me.x;
            let fy = me.y - S * 0.5;
            const inField = me.x > FIELD.x - 40 && me.x < FIELD.x + FIELD.w + 40 && me.y > FIELD.y - 40 && me.y < FIELD.y + FIELD.h + 60;
            if (s && (s.phase === "question" || s.phase === "reveal") && inField) {
                fx = FIELD.x + FIELD.w / 2;
                fy = FIELD.y + FIELD.h / 2 + 10;
            }
            const tx = clamp(fx - vw / 2, 0, Math.max(0, W - vw));
            const ty = clamp(fy - vh / 2, 0, Math.max(0, H - vh));
            const k = 1 - Math.pow(0.002, dt);
            cam.x += (tx - cam.x) * k;
            cam.y += (ty - cam.y) * k;
        }

        function drawArena(c, now) {
            // Пол и стены
            c.fillStyle = colors.ink;
            c.fillRect(0, 0, W, H);

            // Свет с потолка
            const glow = c.createRadialGradient(W / 2, 380, 60, W / 2, 380, 720);
            glow.addColorStop(0, "rgba(255,255,255,0.10)");
            glow.addColorStop(1, "rgba(255,255,255,0)");
            c.fillStyle = glow;
            c.fillRect(0, 0, W, H);

            // Трибуны
            c.fillStyle = "rgba(0,0,0,0.22)";
            rrect(c, 36, 196, 214, 600, 22);
            c.fill();
            rrect(c, 950, 196, 214, 600, 22);
            c.fill();
            rrect(c, 292, 648, 260, 140, 22);
            c.fill();
            rrect(c, 648, 648, 260, 140, 22);
            c.fill();

            // Места
            SEATS.forEach(function (p) {
                c.fillStyle = colors.inkSoft;
                rrect(c, p.x - 26, p.y - 30, 52, 34, 10);
                c.fill();
                c.fillStyle = "rgba(255,255,255,0.07)";
                rrect(c, p.x - 26, p.y - 30, 52, 10, 6);
                c.fill();
            });

            // Поле
            c.save();
            rrect(c, FIELD.x - 14, FIELD.y - 14, FIELD.w + 28, FIELD.h + 28, 26);
            c.fillStyle = "rgba(255,255,255,0.05)";
            c.fill();
            c.lineWidth = 3;
            c.strokeStyle = "rgba(255,255,255,0.14)";
            c.stroke();
            c.restore();

            // Вход
            c.fillStyle = "rgba(255,255,255,0.08)";
            rrect(c, 560, 800, 80, 46, 12);
            c.fill();

            drawScreen(c, now);

            const ph = s ? s.phase : "lobby";
            if (ph === "question" || ph === "reveal") {
                drawZones(c, now, ph === "reveal");
            } else if (ph === "finished") {
                drawPodium(c);
            } else {
                drawEmblem(c, now);
            }
        }

        function drawScreen(c, now) {
            const r = SCREEN;
            c.fillStyle = "#0b0d12";
            rrect(c, r.x - 10, r.y - 8, r.w + 20, r.h + 16, 18);
            c.fill();
            c.fillStyle = "#11151d";
            rrect(c, r.x, r.y, r.w, r.h, 12);
            c.fill();
            // Ножки экрана
            c.fillStyle = "#0b0d12";
            c.fillRect(r.x + 60, r.y + r.h + 6, 14, 24);
            c.fillRect(r.x + r.w - 74, r.y + r.h + 6, 14, 24);

            const ph = s ? s.phase : "lobby";
            const left = Math.max(0, (opts.deadline ? opts.deadline() : 0) - Date.now());
            c.textAlign = "center";
            c.textBaseline = "middle";
            c.fillStyle = "#ffffff";
            let top = "";
            let big = "";
            if (ph === "lobby") {
                top = "КОД ТУРНИРА";
                big = opts.code;
            } else if (ph === "countdown") {
                top = "ПРИГОТОВИЛИСЬ";
                big = String(Math.max(1, Math.ceil(left / 1000)));
            } else if (ph === "question") {
                top = "ВОПРОС " + (s.idx + 1) + " ИЗ " + s.n;
                big = String(Math.ceil(left / 1000));
            } else if (ph === "reveal") {
                top = "ВЕРНЫЙ ОТВЕТ";
                big = s.right !== null && s.right !== undefined ? LETTERS.charAt(s.right) : "";
            } else {
                top = "ИТОГИ";
                big = players[0] ? String(players[0].nick).toUpperCase() : "";
            }
            c.font = "700 17px " + colors.font;
            c.globalAlpha = 0.75;
            c.fillText(top, r.x + r.w / 2, r.y + 30);
            c.globalAlpha = 1;
            c.font = "800 " + (big.length > 8 ? 38 : 56) + "px " + colors.font;
            c.fillStyle = ph === "reveal" && s.right !== null ? ZONE_COLORS[s.right % ZONE_COLORS.length] : colors.grass;
            c.fillText(big.slice(0, 14), r.x + r.w / 2, r.y + 80);

            if (ph === "question" && s.secs) {
                const k = clamp(left / (s.secs * 1000), 0, 1);
                c.fillStyle = "rgba(255,255,255,0.12)";
                rrect(c, r.x + 20, r.y + r.h - 16, r.w - 40, 7, 4);
                c.fill();
                c.fillStyle = left < 4000 ? colors.seal : colors.grass;
                rrect(c, r.x + 20, r.y + r.h - 16, (r.w - 40) * k, 7, 4);
                c.fill();
            }
        }

        function drawEmblem(c, now) {
            const cx = FIELD.x + FIELD.w / 2;
            const cy = FIELD.y + FIELD.h / 2;
            c.strokeStyle = "rgba(255,255,255,0.16)";
            c.lineWidth = 4;
            circle(c, cx, cy, 120);
            c.stroke();
            circle(c, cx, cy, 8);
            c.fillStyle = "rgba(255,255,255,0.2)";
            c.fill();
            c.beginPath();
            c.moveTo(FIELD.x, cy);
            c.lineTo(FIELD.x + FIELD.w, cy);
            c.stroke();
            c.font = "800 44px " + colors.font;
            c.textAlign = "center";
            c.textBaseline = "middle";
            c.fillStyle = "rgba(255,255,255,0.2)";
            c.fillText("КВИЗ", cx, cy - 60 + Math.sin(now / 900) * 3);
        }

        function drawZones(c, now, reveal) {
            const right = s ? s.right : null;
            zones.forEach(function (z) {
                const isRight = reveal && z.i === right;
                const dim = reveal && !isRight;
                c.save();
                c.globalAlpha = dim ? 0.25 : 0.92;
                rrect(c, z.x, z.y, z.w, z.h, 22);
                c.fillStyle = z.color;
                c.fill();
                c.globalAlpha = 1;
                // Полосы на полу
                c.globalAlpha = dim ? 0.06 : 0.14;
                c.fillStyle = "#ffffff";
                rrect(c, z.x + 10, z.y + 10, z.w - 20, (z.h - 20) * 0.35, 16);
                c.fill();
                c.restore();
                if (isRight) {
                    c.lineWidth = 8 + Math.sin(now / 120) * 2;
                    c.strokeStyle = "#ffffff";
                    rrect(c, z.x - 4, z.y - 4, z.w + 8, z.h + 8, 26);
                    c.stroke();
                }
                if (locked === z.i && !reveal) {
                    c.lineWidth = 6;
                    c.strokeStyle = "rgba(255,255,255,0.9)";
                    c.setLineDash([16, 12]);
                    rrect(c, z.x + 4, z.y + 4, z.w - 8, z.h - 8, 20);
                    c.stroke();
                    c.setLineDash([]);
                }
                c.textAlign = "center";
                c.textBaseline = "middle";
                c.font = "800 " + Math.round(Math.min(z.w, z.h) * 0.42) + "px " + colors.font;
                c.fillStyle = dim ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.85)";
                c.fillText(LETTERS.charAt(z.i), z.x + z.w / 2, z.y + z.h / 2);
            });
        }

        function drawPodium(c) {
            PODIUM.forEach(function (p, i) {
                const col = ["#f2c94c", "#c9d3dc", "#d9a072"][i];
                c.fillStyle = col;
                rrect(c, p.x - p.w / 2, p.y, p.w, p.h, 12);
                c.fill();
                c.fillStyle = "rgba(0,0,0,0.12)";
                rrect(c, p.x - p.w / 2, p.y + p.h - 18, p.w, 18, 8);
                c.fill();
                c.fillStyle = "rgba(0,0,0,0.45)";
                c.font = "800 40px " + colors.font;
                c.textAlign = "center";
                c.textBaseline = "middle";
                c.fillText(p.label, p.x, p.y + p.h / 2);
            });
        }

        function drawHold(c, now) {
            if (holdZone < 0 || locked >= 0 || pending || !s || s.phase !== "question") {
                return;
            }
            const k = clamp((now - holdSince) / HOLD, 0, 1);
            c.lineWidth = 7;
            c.strokeStyle = "rgba(255,255,255,0.3)";
            c.beginPath();
            c.ellipse(me.x, me.y, S * 0.55, S * 0.2, 0, 0, Math.PI * 2);
            c.stroke();
            c.strokeStyle = "#ffffff";
            c.beginPath();
            c.ellipse(me.x, me.y, S * 0.55, S * 0.2, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
            c.stroke();
        }

        function figures() {
            const list = [];
            ghosts().forEach(function (g) {
                list.push({ key: g.key, nick: g.nick, av: g.av, x: g.x, y: g.y, sitting: true, facing: 0, walking: false, ghost: true, bubble: g.bubble, popup: g.popup, ref: g });
            });
            others.forEach(function (o, key) {
                list.push({ key: key, nick: o.nick, av: o.av, x: o.x, y: o.y, sitting: o.seat >= 0, facing: o.facing, walking: o.walking, bubble: o.bubble, popup: o.popup, ref: o });
            });
            list.push({ key: myKey, nick: nick, av: me.av, x: me.x, y: me.y, sitting: me.seat >= 0, facing: me.facing, walking: me.walking, me: true, bubble: me.bubble, popup: me.popup, ref: me });
            list.sort(function (a, b) { return a.y - b.y; });
            return list;
        }

        function moodOf(f, now) {
            if (f.me) {
                return me.mood && now < me.moodUntil ? me.mood : null;
            }
            if (s && s.phase === "reveal") {
                const p = playerBy(f.key);
                if (p && p.last) {
                    return p.last.right ? "win" : "sad";
                }
            }
            if (s && s.phase === "finished") {
                const i = players.findIndex(function (p) { return String(p.nick).toLowerCase() === f.key; });
                if (i >= 0 && i < 3) {
                    return "win";
                }
            }
            return null;
        }

        function drawFigures(c, now, list) {
            const t = now / 1000;
            const blink = now > blinkAt && now < blinkAt + 130;
            if (now > blinkAt + 130) {
                blinkAt = now + 2500 + Math.random() * 3000;
            }
            list.forEach(function (f) {
                if (f.me) {
                    c.strokeStyle = colors.grass;
                    c.lineWidth = 4;
                    c.beginPath();
                    c.ellipse(f.x, f.y, S * 0.42, S * 0.14, 0, 0, Math.PI * 2);
                    c.stroke();
                }
                const mood = moodOf(f, now);
                drawAvatar(c, f.x, f.y, S, f.av, {
                    t: t + (hash(f.key) % 100) / 10,
                    walking: f.walking,
                    sitting: f.sitting,
                    facing: f.facing,
                    mood: mood,
                    blink: blink && !f.me ? (hash(f.key) % 3 === 0) : blink,
                    jump: mood === "win" && (!s || s.phase === "reveal")
                });
            });
        }

        // Ники, реплики и очки рисуются поверх, обычными пикселями,
        // чтобы на телефоне текст не становился мелким
        function drawLabels(c, now, list) {
            const sc = cam.scale;
            const fs = 12;
            c.font = "700 " + fs + "px " + colors.font;
            c.textAlign = "center";
            c.textBaseline = "middle";
            list.forEach(function (f) {
                const sx = (f.x - cam.x) * sc;
                const sy = (f.y - cam.y) * sc;
                const headTop = sy - S * (f.sitting ? 1.02 : 1.12) * sc;
                if (sx < -60 || sx > cssW + 60 || sy < -40 || sy > cssH + 80) {
                    return;
                }
                const p = playerBy(f.key);
                let label = f.nick;
                if (label.length > 14) {
                    label = label.slice(0, 13) + "…";
                }
                const w = c.measureText(label).width + 16;
                const ly = headTop - 12;
                c.fillStyle = f.me ? colors.grass : "rgba(10,12,16,0.72)";
                rrect(c, sx - w / 2, ly - 10, w, 20, 10);
                c.fill();
                c.fillStyle = f.me ? colors.ink : "#ffffff";
                c.fillText(label, sx, ly + 0.5);
                if (p && p.host) {
                    c.fillStyle = "#f2c94c";
                    c.beginPath();
                    const cx = sx - w / 2 - 2;
                    c.moveTo(cx - 7, ly + 4);
                    c.lineTo(cx - 8, ly - 5);
                    c.lineTo(cx - 3.5, ly - 1);
                    c.lineTo(cx, ly - 7);
                    c.lineTo(cx + 3.5, ly - 1);
                    c.lineTo(cx + 8, ly - 5);
                    c.lineTo(cx + 7, ly + 4);
                    c.closePath();
                    c.fill();
                }
                if (s && s.phase === "question" && p && p.answered && !f.me) {
                    c.fillStyle = "#2ecc71";
                    circle(c, sx + w / 2 + 2, ly - 7, 5);
                    c.fill();
                }
                if (f.me && locked >= 0 && s && s.phase === "question") {
                    const z = ZONE_COLORS[locked % ZONE_COLORS.length];
                    c.fillStyle = z;
                    rrect(c, sx - 13, ly - 40, 26, 26, 8);
                    c.fill();
                    c.fillStyle = "#ffffff";
                    c.font = "800 15px " + colors.font;
                    c.fillText(LETTERS.charAt(locked), sx, ly - 27);
                    c.font = "700 " + fs + "px " + colors.font;
                }
                const b = f.ref && f.ref.bubble;
                if (b && now < b.until) {
                    const bw = c.measureText(b.text).width + 20;
                    const by = ly - 36;
                    c.fillStyle = "#ffffff";
                    rrect(c, sx - bw / 2, by - 13, bw, 26, 13);
                    c.fill();
                    c.beginPath();
                    c.moveTo(sx - 6, by + 12);
                    c.lineTo(sx, by + 19);
                    c.lineTo(sx + 6, by + 12);
                    c.fill();
                    c.fillStyle = "#1d1b22";
                    c.fillText(b.text, sx, by);
                }
                const pop = f.ref && f.ref.popup;
                if (pop && now < pop.until) {
                    const k = 1 - (pop.until - now) / 2200;
                    c.globalAlpha = clamp(1.4 - k * 1.4, 0, 1);
                    c.font = "800 18px " + colors.font;
                    c.fillStyle = pop.good ? "#2ecc71" : "#ff7675";
                    c.strokeStyle = "rgba(0,0,0,0.6)";
                    c.lineWidth = 4;
                    const py = ly - 30 - k * 34;
                    c.strokeText(pop.text, sx, py);
                    c.fillText(pop.text, sx, py);
                    c.globalAlpha = 1;
                    c.font = "700 " + fs + "px " + colors.font;
                }
            });
        }

        function drawConfetti(c, dt) {
            confetti = confetti.filter(function (p) {
                p.life -= dt;
                p.vy += 520 * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                if (p.life <= 0) {
                    return false;
                }
                c.globalAlpha = clamp(p.life, 0, 1);
                c.fillStyle = p.color;
                c.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r * 0.6);
                return true;
            });
            c.globalAlpha = 1;
        }

        let last = performance.now();
        let raf = 0;

        function frame(now) {
            if (!alive) {
                return;
            }
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (!node.isConnected || !visible) {
                raf = requestAnimationFrame(frame);
                return;
            }
            if ((view.clientWidth || 0) !== cssW) {
                resize();
            }
            moveMe(dt, now);
            moveOthers(dt);
            holdUpdate(now);
            camera(dt);

            const c = canvas.getContext("2d");
            c.setTransform(dpr * cam.scale, 0, 0, dpr * cam.scale, -cam.x * dpr * cam.scale, -cam.y * dpr * cam.scale);
            drawArena(c, now);
            const list = figures();
            drawHold(c, now);
            drawFigures(c, now, list);
            drawConfetti(c, dt);
            c.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawLabels(c, now, list);
            raf = requestAnimationFrame(frame);
        }

        function onVisibility() {
            visible = !document.hidden;
            if (visible) {
                last = performance.now();
                sendMove(true);
            }
        }
        document.addEventListener("visibilitychange", onVisibility);

        // Сменили тему или время года: перекрашиваем арену
        const observer = new MutationObserver(function () { colors = readColors(); });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-season"] });

        function onResize() {
            cssW = 0;
        }
        window.addEventListener("resize", onResize);

        connect();
        sitLabel();
        setOnline();
        setHint();
        raf = requestAnimationFrame(frame);

        // Как выглядит игрок с этим ником: живая аватарка или по нику
        function avatarOf(name) {
            const k = String(name || "").toLowerCase();
            if (k === myKey) {
                return me.av;
            }
            const o = others.get(k);
            return o ? o.av : avatarFor(k);
        }

        return {
            node: node,
            update: update,
            goToZone: goToZone,
            avatarOf: avatarOf,
            destroy: function () {
                alive = false;
                cancelAnimationFrame(raf);
                window.removeEventListener("keydown", onKeyDown);
                window.removeEventListener("keyup", onKeyUp);
                window.removeEventListener("blur", onBlur);
                window.removeEventListener("resize", onResize);
                document.removeEventListener("visibilitychange", onVisibility);
                observer.disconnect();
                if (channel) {
                    try {
                        Promise.resolve(channel.untrack()).catch(function () {});
                    } catch (e) {}
                    try {
                        if (opts.client && opts.client.removeChannel) {
                            opts.client.removeChannel(channel);
                        } else {
                            channel.unsubscribe();
                        }
                    } catch (e) {}
                    channel = null;
                }
                node.remove();
            }
        };
    }

    window.QuizArena = {
        create: create,
        openEditor: openEditor,
        readAvatar: readAvatar,
        avatarFor: avatarFor,
        avatarImage: avatarImage,
        drawAvatar: drawAvatar,
        letters: LETTERS,
        colors: ZONE_COLORS
    };
})();
