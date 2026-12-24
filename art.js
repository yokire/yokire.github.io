/*
    ЖИВЫЕ ГРАВЮРЫ

    В шапке каждой страницы японская гравюра. Этот файл её оживляет:
    1. Картина чуть сдвигается за мышкой и при прокрутке, появляется глубина.
    2. У каждой картины своя погода на прозрачном холсте поверх неё:
         листы бумаги и листья на ветру  — «Карточки» (Эдзири, Хокусай)
         свет луны и туман                — «Книги» (Исияма, Хиросигэ) и ночь на главной
         птицы                            — «Финансы» (лавка Мицуи, Хокусай), утро и вечер на главной
         морские брызги                   — «План ТВ» (дворец дракона, Куниёси) и день на главной
       Снег в новогоднем виде рисует festive.js.

    Сами картины в папке art, они в общественном достоянии
    (фотографии музея Метрополитен, открытый доступ).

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


(function () {
    "use strict";

    const hero = document.querySelector(".page-hero");
    const box = hero && hero.querySelector(".art");
    const mover = box && box.querySelector(".art-move");
    const img = mover && mover.querySelector("img");
    if (!img) {
        return;
    }

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const hover = window.matchMedia("(hover: hover)");

    // Луна: где она на картине (доли ширины и высоты) и её радиус
    const SCENES = {
        ishiyama: { moon: [0.683, 0.088, 0.034] },
        nagakubo: { moon: [0.362, 0.136, 0.052] },
        ejiri: { sheets: true },
        mitsui: { birds: true },
        redfuji: { birds: true },
        ryogoku: { birds: true },
        wave: { spray: true },
        dragon: { spray: true }
    };

    /* ---------- Холст ---------- */

    const canvas = document.createElement("canvas");
    canvas.className = "art-weather";
    mover.after(canvas);
    const ctx = canvas.getContext("2d");

    let w = 0;
    let h = 0;
    let scene = {};
    let things = [];
    let wind = 1;
    let visible = true;
    let frame = 0;
    let last = 0;

    function rand(a, b) {
        return a + Math.random() * (b - a);
    }

    function setup() {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        w = box.clientWidth;
        h = box.clientHeight;
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

        scene = SCENES[hero.getAttribute("data-scene")] || {};
        const small = w < 600;
        things = [];
        if (scene.sheets) {
            for (let i = 0; i < (small ? 6 : 11); i++) {
                things.push(newSheet(true));
            }
            for (let i = 0; i < (small ? 10 : 22); i++) {
                things.push(newLeaf(true));
            }
        }
        if (scene.birds) {
            const y = rand(0.14, 0.34) * h;
            for (let i = 0; i < (small ? 4 : 7); i++) {
                things.push({
                    kind: "bird", x: w * 0.35 + i * rand(24, 46), y: y + rand(-22, 22),
                    size: rand(5, 9), beat: rand(0, 6), speed: rand(15, 19)
                });
            }
        }
        if (scene.spray) {
            for (let i = 0; i < (small ? 18 : 42); i++) {
                things.push(newDrop());
            }
        }
        if (scene.moon) {
            for (let i = 0; i < 4; i++) {
                things.push({
                    kind: "mist", x: rand(-0.2, 0.9) * w, y: rand(0.5, 0.85) * h,
                    rx: rand(0.22, 0.42) * w, ry: rand(10, 24), speed: rand(5, 11)
                });
            }
        }
    }

    /* ---------- Что летает ---------- */

    function newSheet(anywhere) {
        const far = Math.random();
        return {
            kind: "sheet",
            x: anywhere ? rand(0, w) : -40,
            y: rand(0.06, 0.8) * h,
            size: 9 + far * 15,
            speed: 34 + far * 62,
            turn: rand(0, 6.28),
            spin: rand(-0.8, 0.8),
            flip: rand(0, 6.28),
            flipSpeed: rand(0.9, 2.2),
            wave: rand(0, 6.28)
        };
    }

    function newLeaf(anywhere) {
        return {
            kind: "leaf",
            x: anywhere ? rand(0, w) : -10,
            y: rand(0.02, 0.7) * h,
            size: rand(1.6, 3.4),
            speed: rand(50, 110),
            turn: rand(0, 6.28),
            wave: rand(0, 6.28)
        };
    }

    function newDrop() {
        return {
            kind: "drop",
            x: rand(0, w),
            y: rand(0.2, 1.02) * h,
            size: rand(0.8, 2.5),
            rise: rand(10, 34),
            drift: rand(-5, 15),
            life: rand(2, 6),
            age: rand(0, 5)
        };
    }

    const DRAW = {
        // Лист бумаги: четырёхугольник, который переворачивается на ветру
        sheet: function (s, dt) {
            s.x += s.speed * wind * dt;
            s.wave += dt * 1.6;
            s.flip += s.flipSpeed * wind * dt;
            s.turn += s.spin * wind * dt;
            const y = s.y + Math.sin(s.wave) * 12;
            if (s.x > w + 40) {
                Object.assign(s, newSheet(false));
                return;
            }
            const tilt = Math.sin(s.flip);
            const a = s.size;
            ctx.save();
            ctx.translate(s.x, y);
            ctx.rotate(s.turn * 0.35 - 0.2);
            ctx.scale(1, 0.25 + Math.abs(tilt) * 0.6);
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
            ctx.restore();
        },

        leaf: function (s, dt) {
            s.x += s.speed * wind * dt;
            s.wave += dt * 3;
            s.turn += dt * 2 * wind;
            if (s.x > w + 10) {
                Object.assign(s, newLeaf(false));
                return;
            }
            ctx.save();
            ctx.translate(s.x, s.y + Math.sin(s.wave) * 7);
            ctx.rotate(s.turn);
            ctx.beginPath();
            ctx.moveTo(-s.size, 0);
            ctx.lineTo(s.size * 0.6, -s.size);
            ctx.lineTo(s.size, s.size * 0.8);
            ctx.closePath();
            ctx.fillStyle = "#33526f";
            ctx.fill();
            ctx.restore();
        },

        // Птица: два взмаха кистью
        bird: function (s, dt) {
            s.x += s.speed * dt;
            s.beat += dt * 5.5;
            if (s.x > w + 60) {
                s.x = -rand(60, 260);
            }
            const up = Math.sin(s.beat) * s.size * 0.7;
            ctx.beginPath();
            ctx.moveTo(s.x - s.size, s.y - up);
            ctx.quadraticCurveTo(s.x - s.size * 0.4, s.y - up * 0.4 - 2, s.x, s.y);
            ctx.quadraticCurveTo(s.x + s.size * 0.4, s.y - up * 0.4 - 2, s.x + s.size, s.y - up);
            ctx.lineWidth = 1.7;
            ctx.lineCap = "round";
            ctx.strokeStyle = "rgba(20, 42, 68, 0.85)";
            ctx.stroke();
        },

        drop: function (s, dt) {
            s.age += dt;
            s.x += s.drift * dt;
            s.y -= s.rise * dt;
            if (s.age > s.life) {
                Object.assign(s, newDrop(), { age: 0, y: rand(0.45, 1.02) * h });
            }
            const alpha = Math.sin(Math.min(1, s.age / s.life) * Math.PI) * 0.85;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size, 0, 6.283);
            ctx.fillStyle = "rgba(255, 248, 230, " + alpha.toFixed(3) + ")";
            ctx.fill();
        },

        mist: function (s, dt) {
            s.x += s.speed * dt;
            if (s.x - s.rx > w) {
                s.x = -s.rx;
            }
            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.scale(1, s.ry / s.rx);
            const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s.rx);
            g.addColorStop(0, "rgba(255, 246, 226, 0.2)");
            g.addColorStop(1, "rgba(255, 246, 226, 0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(0, 0, s.rx, 0, 6.283);
            ctx.fill();
            ctx.restore();
        }
    };

    // Свет вокруг луны медленно «дышит». Картина обрезана по краям,
    // поэтому сначала считаем, где луна оказалась на экране
    function drawMoon(time) {
        const iw = img.naturalWidth;
        const ih = img.naturalHeight;
        if (!iw) {
            return;
        }
        const pic = img.getBoundingClientRect();
        const here = canvas.getBoundingClientRect();
        const k = Math.max(pic.width / iw, pic.height / ih);
        const focus = getComputedStyle(img).objectPosition.split(" ").map(function (v) { return parseFloat(v) / 100; });
        const x = pic.left - here.left + (pic.width - iw * k) * focus[0] + scene.moon[0] * iw * k;
        const y = pic.top - here.top + (pic.height - ih * k) * focus[1] + scene.moon[1] * ih * k;
        const r = scene.moon[2] * iw * k;
        const glow = 0.34 + Math.sin(time / 1700) * 0.12;
        const g = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 4.4);
        g.addColorStop(0, "rgba(255, 240, 200, " + glow.toFixed(3) + ")");
        g.addColorStop(1, "rgba(255, 240, 200, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 4.4, 0, 6.283);
        ctx.fill();
    }

    /* ---------- Движение картины за мышкой и прокруткой ---------- */

    let aimX = 0;
    let aimY = 0;
    let x = 0;
    let y = 0;

    if (hover.matches) {
        hero.addEventListener("pointermove", function (e) {
            const r = hero.getBoundingClientRect();
            aimX = ((e.clientX - r.left) / r.width - 0.5) * -18;
            aimY = ((e.clientY - r.top) / r.height - 0.5) * -10;
        });
        hero.addEventListener("pointerleave", function () {
            aimX = 0;
            aimY = 0;
        });
    }

    function tick(time) {
        frame = requestAnimationFrame(tick);
        // Тридцати кадров в секунду хватает, а слабый компьютер отдыхает
        if (time - last < 30) {
            return;
        }
        const dt = Math.min((time - last) / 1000, 0.06);
        last = time;

        x += (aimX - x) * 0.09;
        y += (aimY - y) * 0.09;
        const down = Math.min(window.scrollY, h) * 0.16;
        mover.style.transform = "translate3d(" + x.toFixed(2) + "px, " + (y + down).toFixed(2) + "px, 0)";

        wind += (1 - wind) * 0.03;
        ctx.clearRect(0, 0, w, h);
        if (scene.moon) {
            drawMoon(time);
        }
        for (let i = 0; i < things.length; i++) {
            DRAW[things[i].kind](things[i], dt);
        }
    }

    function refresh() {
        cancelAnimationFrame(frame);
        frame = 0;
        if (reduce.matches || document.hidden || !visible) {
            return;
        }
        last = performance.now();
        frame = requestAnimationFrame(tick);
    }

    setup();
    refresh();

    let timer = 0;
    new ResizeObserver(function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
            if (box.clientWidth !== w || box.clientHeight !== h) {
                setup();
            }
        }, 120);
    }).observe(box);

    new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        refresh();
    }).observe(hero);

    document.addEventListener("visibilitychange", refresh);
    reduce.addEventListener("change", function () {
        ctx.clearRect(0, 0, w, h);
        refresh();
    });

    // Для других файлов: порыв ветра (карточка улетает) и смена картины
    window.artWeather = {
        gust: function () {
            wind = 5;
        },
        refresh: setup
    };
})();
