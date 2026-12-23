/*
    ДВИЖЕНИЕ И НОВОГОДНЕЕ НАСТРОЕНИЕ

    1. Кнопка со снежинкой в шапке включает и выключает новогоднее.
       Выбор запоминается (localStorage, ключ siteFestive).
       Если кнопку не трогать, новогоднее само включено с 1 декабря
       по 14 января.
    2. Гирлянда под шапкой.
    3. Снег на холсте. Его мало, он не мешает нажимать,
       и останавливается, когда вкладка спрятана.
    4. Блоки с классом fx-reveal плавно появляются при прокрутке.

    Если в настройках устройства выключена анимация, снег не идёт,
    а блоки сразу видны.
*/

(function () {
    const root = document.documentElement;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    /* ---------- Включено ли новогоднее ---------- */

    function seasonDefault() {
        const now = new Date();
        const m = now.getMonth();
        const d = now.getDate();
        return (m === 11 && d >= 1) || (m === 0 && d <= 14) ? "on" : "off";
    }

    function festiveState() {
        try {
            const saved = localStorage.getItem("siteFestive");
            if (saved === "on" || saved === "off") {
                return saved;
            }
        } catch (e) {}
        return seasonDefault();
    }

    function isOn() {
        return root.getAttribute("data-festive") === "on";
    }

    root.setAttribute("data-festive", festiveState());

    /* ---------- Кнопка со снежинкой ---------- */

    const actions = document.querySelector(".gh-header-actions");
    let toggle = null;

    if (actions) {
        toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "fx-toggle";
        toggle.id = "festiveToggle";
        toggle.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true">' +
            '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"></path>' +
            '<path d="M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5"></path>' +
            '<path d="M4.2 10.3l3.4-.9-.9-3.4M19.8 13.7l-3.4.9.9 3.4"></path>' +
            '<path d="M4.2 13.7l3.4.9-.9 3.4M19.8 10.3l-3.4-.9.9-3.4"></path>' +
            "</svg>";

        const theme = document.getElementById("themeToggle");
        actions.insertBefore(toggle, theme || null);

        toggle.addEventListener("click", function () {
            const next = isOn() ? "off" : "on";
            root.setAttribute("data-festive", next);
            try {
                localStorage.setItem("siteFestive", next);
            } catch (e) {}
            refresh();
        });
    }

    function updateToggle() {
        if (!toggle) {
            return;
        }
        const on = isOn();
        toggle.setAttribute("aria-pressed", on ? "true" : "false");
        toggle.setAttribute("aria-label", on ? "Выключить новогоднее оформление" : "Включить новогоднее оформление");
        toggle.title = on ? "Новогоднее оформление: включено" : "Новогоднее оформление: выключено";
    }

    /* ---------- Полоска с поздравлением ---------- */

    // Сколько полных дней осталось до полуночи 1 января
    function daysToNewYear() {
        const now = new Date();
        const next = new Date(now.getFullYear() + 1, 0, 1);
        return Math.floor((next - now) / 86400000);
    }

    function daysWord(n) {
        const last = n % 10;
        const lastTwo = n % 100;
        if (last === 1 && lastTwo !== 11) {
            return "день";
        }
        if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) {
            return "дня";
        }
        return "дней";
    }

    function barText() {
        const now = new Date();
        const icon =
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.9H22l-6 4.6 2.3 7L12 16.2 5.7 20.5 8 13.5 2 8.9h7.6z"></path></svg>';

        if (now.getMonth() === 0) {
            return icon + "<span>С Новым <strong>" + now.getFullYear() + "</strong> годом!</span>" + icon;
        }

        const days = daysToNewYear();
        const year = now.getFullYear() + 1;
        if (days === 0) {
            return icon + "<span>Сегодня последний день года. С наступающим <strong>" + year + "</strong>!</span>" + icon;
        }
        return (
            icon +
            "<span>С наступающим <strong>" + year + "</strong> годом! До праздника <strong>" +
            days + " " + daysWord(days) + "</strong></span>" +
            icon
        );
    }

    const bar = document.createElement("div");
    bar.className = "fx-bar";
    bar.setAttribute("role", "note");
    bar.innerHTML = barText();
    document.body.insertBefore(bar, document.body.firstChild);

    /* ---------- Гирлянда ---------- */

    const header = document.querySelector(".gh-header");
    let garland = null;

    function drawGarland() {
        if (!header) {
            return;
        }
        if (!garland) {
            garland = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            garland.setAttribute("class", "fx-garland");
            garland.setAttribute("aria-hidden", "true");
            header.appendChild(garland);
        }

        const width = header.clientWidth || window.innerWidth;
        const step = width < 600 ? 34 : 44;
        const count = Math.max(4, Math.floor(width / step));
        const gap = width / count;

        let wire = "M0 2";
        let bulbs = "";
        for (let i = 0; i < count; i++) {
            const x0 = i * gap;
            const x1 = x0 + gap;
            wire += " Q" + (x0 + gap / 2).toFixed(1) + " 13 " + x1.toFixed(1) + " 2";

            const cx = (x0 + gap / 2).toFixed(1);
            bulbs +=
                '<ellipse class="fx-bulb fx-bulb-' + ((i % 4) + 1) + '" cx="' + cx +
                '" cy="12.5" rx="3.6" ry="5"></ellipse>';
        }

        garland.setAttribute("viewBox", "0 0 " + width + " 22");
        garland.setAttribute("preserveAspectRatio", "none");
        garland.innerHTML = '<path d="' + wire + '"></path>' + bulbs;
    }

    /* ---------- Снег ---------- */

    const canvas = document.createElement("canvas");
    canvas.className = "fx-snow";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);

    const ctx = canvas.getContext ? canvas.getContext("2d") : null;
    let flakes = [];
    let running = false;
    let frame = 0;
    let last = 0;
    let w = 0;
    let h = 0;

    function resizeSnow() {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        w = window.innerWidth;
        h = window.innerHeight;
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
        if (ctx) {
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        }

        // Меньше снежинок на телефоне
        const want = w < 600 ? 38 : 80;
        while (flakes.length < want) {
            flakes.push(makeFlake(true));
        }
        flakes.length = want;
    }

    function makeFlake(anywhere) {
        return {
            x: Math.random() * w,
            y: anywhere ? Math.random() * h : -10,
            r: 1 + Math.random() * 2.4,
            speed: 18 + Math.random() * 34,
            drift: Math.random() * Math.PI * 2,
            sway: 8 + Math.random() * 18,
            alpha: 0.35 + Math.random() * 0.5
        };
    }

    function snowColor() {
        return root.getAttribute("data-theme") === "light" ? "150, 175, 215" : "255, 255, 255";
    }

    function tick(time) {
        if (!running) {
            return;
        }
        const dt = Math.min((time - last) / 1000, 0.05);
        last = time;

        ctx.clearRect(0, 0, w, h);
        const color = snowColor();
        const light = root.getAttribute("data-theme") === "light";

        for (let i = 0; i < flakes.length; i++) {
            const f = flakes[i];
            f.y += f.speed * dt;
            f.drift += dt * 0.8;
            const x = f.x + Math.sin(f.drift) * f.sway;

            if (f.y > h + 10) {
                flakes[i] = makeFlake(false);
                continue;
            }

            ctx.beginPath();
            ctx.fillStyle = "rgba(" + color + ", " + (light ? f.alpha * 0.7 : f.alpha) + ")";
            ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
        }

        frame = requestAnimationFrame(tick);
    }

    function startSnow() {
        if (running || !ctx) {
            return;
        }
        running = true;
        last = performance.now();
        frame = requestAnimationFrame(tick);
    }

    function stopSnow() {
        running = false;
        cancelAnimationFrame(frame);
        if (ctx) {
            ctx.clearRect(0, 0, w, h);
        }
    }

    function snowWanted() {
        return isOn() && !reduceMotion.matches && !document.hidden;
    }

    /* ---------- Обновить всё новогоднее ---------- */

    function refresh() {
        updateToggle();
        if (isOn()) {
            drawGarland();
        }
        if (snowWanted()) {
            startSnow();
        } else {
            stopSnow();
        }
    }

    resizeSnow();
    refresh();

    let resizeTimer = 0;
    window.addEventListener("resize", function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            resizeSnow();
            if (isOn()) {
                drawGarland();
            }
        }, 150);
    });

    document.addEventListener("visibilitychange", refresh);
    if (reduceMotion.addEventListener) {
        reduceMotion.addEventListener("change", refresh);
    }

    /* ---------- Блоки появляются при прокрутке ---------- */

    const reveal = document.querySelectorAll(".fx-reveal");

    if (reveal.length && "IntersectionObserver" in window && !reduceMotion.matches) {
        root.classList.add("fx-reveal-ready");

        const observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting) {
                    const el = entry.target;
                    observer.unobserve(el);
                    // Пока идёт заставка, блоки ждут её конца
                    const wait = root.classList.contains("fx-intro") ? 950 - performance.now() : 0;
                    setTimeout(function () {
                        el.classList.add("is-shown");
                    }, Math.max(0, wait));
                }
            });
        }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });

        reveal.forEach(function (el) {
            observer.observe(el);
        });
    }

    // Для проверок
    window.__festive = { refresh: refresh, isOn: isOn };
})();
