/*
    НОВОГОДНЕЕ

    С 1 декабря по 14 января, пока на сайте зима (season.js):
    1. На главной в углу картины красная печать: сколько дней до Нового года.
    2. На телефоне под шапкой гирлянда.

    Выключается в меню времени года. Снег идёт всю зиму, его рисует art.js.
*/

(function () {
    const root = document.documentElement;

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
        note.append(big, small);
        homeHero.appendChild(note);
    }

    /* ---------- Гирлянда ---------- */

    const header = document.querySelector(".gh-header");
    let garland = null;

    function drawGarland() {
        // На компьютере меню стоит сбоку, гирлянде висеть негде
        if (!header || root.getAttribute("data-festive") !== "on" || window.innerWidth > 1011) {
            return;
        }
        if (!garland) {
            garland = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            garland.setAttribute("class", "fx-garland");
            garland.setAttribute("aria-hidden", "true");
            header.appendChild(garland);
        }

        const width = header.clientWidth;
        const step = width < 600 ? 34 : 44;
        const count = Math.max(4, Math.floor(width / step));
        const gap = width / count;

        let wire = "M0 2";
        let bulbs = "";
        for (let i = 0; i < count; i++) {
            const x0 = i * gap;
            const x1 = x0 + gap;
            wire += " Q" + (x0 + gap / 2).toFixed(1) + " 13 " + x1.toFixed(1) + " 2";
            bulbs += '<ellipse class="fx-bulb fx-bulb-' + ((i % 4) + 1) + '" cx="' + (x0 + gap / 2).toFixed(1) +
                '" cy="12.5" rx="3.6" ry="5"></ellipse>';
        }

        garland.setAttribute("viewBox", "0 0 " + width + " 22");
        garland.setAttribute("preserveAspectRatio", "none");
        garland.innerHTML = '<path d="' + wire + '"></path>' + bulbs;
    }

    drawGarland();

    let timer = 0;
    window.addEventListener("resize", function () {
        clearTimeout(timer);
        timer = setTimeout(drawGarland, 150);
    });
    window.addEventListener("seasonchange", drawGarland);
})();
