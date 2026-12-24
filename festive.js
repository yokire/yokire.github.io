/*
    НОВОГОДНЕЕ НАСТРОЕНИЕ

    1. Кнопка со снежинкой включает и выключает новогоднее.
       Выбор запоминается (localStorage, ключ siteFestive).
       Если кнопку не трогать, новогоднее само включено с 1 декабря
       по 14 января.
    2. Гирлянда под шапкой на телефоне.
    3. Снег идёт внутри картины в шапке страницы, поэтому не мешает
       читать. Останавливается, когда картины не видно.
    4. На главной в новогоднем виде зимние гравюры и счёт дней
       до Нового года.

    Если в настройках устройства выключена анимация, снег не идёт.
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

    /* ---------- Сколько дней до Нового года ---------- */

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

    // Табличка на картине главной страницы
    const homeHero = document.getElementById("homeHero");
    if (homeHero) {
        const now = new Date();
        const note = document.createElement("p");
        note.className = "hero-note";
        const big = document.createElement("strong");
        const small = document.createElement("span");
        if (now.getMonth() === 0) {
            big.textContent = String(now.getFullYear());
            small.textContent = "С Новым годом!";
        } else {
            const days = Math.floor((new Date(now.getFullYear() + 1, 0, 1) - now) / 86400000);
            big.textContent = days ? String(days) : "0:00";
            small.textContent = days ? daysWord(days) + " до Нового года" : "Новый год сегодня";
        }
        note.appendChild(big);
        note.appendChild(small);
        homeHero.appendChild(note);
    }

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

    // Снег живёт внутри картины. Если картины на странице нет, его тоже нет
    const host = document.querySelector(".page-hero .art");
    const canvas = document.createElement("canvas");
    canvas.className = "fx-snow";
    canvas.setAttribute("aria-hidden", "true");
    if (host) {
        host.appendChild(canvas);
    }

    const ctx = host && canvas.getContext ? canvas.getContext("2d") : null;
    let flakes = [];
    let running = false;
    let seen = true;
    let frame = 0;
    let last = 0;
    let w = 0;
    let h = 0;

    function resizeSnow() {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        w = host ? host.clientWidth : 0;
        h = host ? host.clientHeight : 0;
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
        if (ctx) {
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        }

        // Меньше снежинок на телефоне
        const want = w < 600 ? 46 : 110;
        while (flakes.length < want) {
            flakes.push(makeFlake(true));
        }
        flakes.length = want;
    }

    function makeFlake(anywhere) {
        return {
            x: Math.random() * w,
            y: anywhere ? Math.random() * h : -10,
            r: 0.9 + Math.random() * 2.3,
            speed: 16 + Math.random() * 30,
            drift: Math.random() * Math.PI * 2,
            sway: 8 + Math.random() * 18,
            alpha: 0.45 + Math.random() * 0.5
        };
    }

    function tick(time) {
        if (!running) {
            return;
        }
        const dt = Math.min((time - last) / 1000, 0.05);
        last = time;

        ctx.clearRect(0, 0, w, h);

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
            ctx.fillStyle = "rgba(255, 252, 244, " + f.alpha + ")";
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
        return isOn() && !reduceMotion.matches && !document.hidden && seen;
    }

    /* ---------- Обновить всё новогоднее ---------- */

    function refresh() {
        updateToggle();
        // На главной вместе с новогодним видом меняется и картина
        if (window.setHomeArt) {
            const before = homeHero.getAttribute("data-scene");
            window.setHomeArt();
            if (window.artWeather && homeHero.getAttribute("data-scene") !== before) {
                window.artWeather.refresh();
            }
        }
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
    function onResize() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            resizeSnow();
            if (isOn()) {
                drawGarland();
            }
        }, 150);
    }
    window.addEventListener("resize", onResize);

    if (host) {
        new ResizeObserver(onResize).observe(host);
        new IntersectionObserver(function (entries) {
            seen = entries[entries.length - 1].isIntersecting;
            if (snowWanted()) {
                startSnow();
            } else {
                stopSnow();
            }
        }).observe(host);
    }

    document.addEventListener("visibilitychange", refresh);
    if (reduceMotion.addEventListener) {
        reduceMotion.addEventListener("change", refresh);
    }

    // Для проверок
    window.__festive = { refresh: refresh, isOn: isOn };
})();
