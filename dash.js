/*
    ГЛАВНАЯ

    Всё берётся из записей на этом устройстве (или из аккаунта,
    account.js кладёт их сюда же):
    - карточки: myFlashcardDecks, у каждой карточки due — когда повторять;
    - игра «Дорога Токайдо»: roadGame.mem, последнее число — когда повторять;
    - «План ТВ»: plansData.items;
    - ошибки в тестах: testMistakes.
    Финансы и книги закрыты PIN-кодом, поэтому их цифр здесь нет.
*/

(function () {
    "use strict";

    const DAY = 24 * 60 * 60 * 1000;
    const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    const DAYS_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
    const HELLO = { morning: "Доброе утро", day: "Добрый день", evening: "Добрый вечер", night: "Доброй ночи" };
    const CARDS = ["карточка", "карточки", "карточек"];

    function read(key) {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch (e) {
            return null;
        }
    }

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

    function plural(n, forms) {
        const a = Math.abs(n) % 100;
        const b = a % 10;
        if (a > 10 && a < 20) {
            return forms[2];
        }
        if (b > 1 && b < 5) {
            return forms[1];
        }
        return b === 1 ? forms[0] : forms[2];
    }

    function startOfDay(t) {
        const d = new Date(t);
        d.setHours(0, 0, 0, 0);
        return d.getTime();
    }

    const now = Date.now();
    const today = startOfDay(now);

    /* ---------- Данные ---------- */

    const decksRaw = read("myFlashcardDecks");
    const decks = Array.isArray(decksRaw) ? decksRaw.filter(function (d) { return d && Array.isArray(d.cards); }) : [];

    // Когда пора повторить каждое слово из игры
    const road = read("roadGame");
    const roadDue = road && road.mem ? Object.keys(road.mem).map(function (w) { return Number(road.mem[w][4]) || 0; }) : [];

    const plans = read("plansData");
    const items = plans && Array.isArray(plans.items) ? plans.items : [];

    const mistakesRaw = read("testMistakes");
    const mistakes = mistakesRaw && typeof mistakesRaw === "object" ? Object.keys(mistakesRaw).length : 0;

    function dueIn(deck) {
        return deck.cards.filter(function (c) { return (Number(c.due) || 0) <= now; }).length;
    }

    const dueTotal = decks.reduce(function (s, d) { return s + dueIn(d); }, 0) +
        roadDue.filter(function (t) { return t <= now; }).length;

    /* ---------- Приветствие на картине ---------- */

    let name = "";
    try {
        const session = read("sb-ynfbaomylyabvsxlskjm-auth-token");
        const meta = session && session.user && session.user.user_metadata;
        const full = meta && (meta.full_name || meta.name);
        name = full ? ", " + String(full).split(" ")[0] : "";
    } catch (e) {}
    document.getElementById("dashHello").textContent = HELLO[window.season.part] + name;

    const dateText = new Date(now).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
    document.getElementById("dashDate").textContent = dateText.charAt(0).toUpperCase() + dateText.slice(1);

    // Кнопки ведут сразу к делу: повторять карточки, разбирать ошибки
    (function heroButtons() {
        const box = document.getElementById("heroTools");

        function link(cls, text, href) {
            const a = el("a", cls, text);
            a.href = href;
            box.appendChild(a);
        }

        if (dueTotal) {
            link("primary-button", "Повторить " + dueTotal + " " + plural(dueTotal, ["карточку", "карточки", "карточек"]), "cards.html#play");
        } else {
            link("primary-button", "В путь", "cards.html#play");
        }
        if (mistakes) {
            link("glass-button", "Разобрать " + mistakes + " " + plural(mistakes, ["ошибку", "ошибки", "ошибок"]), "cards.html#tests");
        }
    })();

    /* ---------- Печать на картине «Карточки» ---------- */

    const stamp = document.getElementById("secDue");
    stamp.hidden = !dueTotal;
    stamp.textContent = dueTotal;
    stamp.title = "Пора повторить";

    /* ---------- Повторения на неделю ---------- */

    (function chart() {
        const box = document.getElementById("dashChart");
        const counts = [0, 0, 0, 0, 0, 0, 0];
        const all = decks.reduce(function (list, d) {
            return list.concat(d.cards.map(function (c) { return Number(c.due) || 0; }));
        }, roadDue);
        all.forEach(function (due) {
            const day = due <= now ? 0 : Math.round((startOfDay(due) - today) / DAY);
            if (day >= 0 && day < 7) {
                counts[day] += 1;
            }
        });
        const max = Math.max.apply(null, counts.concat([1]));

        counts.forEach(function (n, i) {
            const col = el("div", "week-day" + (i === 0 ? " is-today" : ""));
            col.style.setProperty("--h", (n / max).toFixed(3));
            col.style.setProperty("--i", i);
            col.title = n + " " + plural(n, CARDS);
            col.appendChild(el("span", "week-num", n || ""));
            col.appendChild(el("span", "week-bar"));
            col.appendChild(el("span", "week-name", i === 0 ? "Сегодня" : DAYS_SHORT[new Date(today + i * DAY + DAY / 2).getDay()]));
            box.appendChild(col);
        });
    })();

    /* ---------- Колоды: нажатие сразу начинает игру этой колодой ---------- */

    (function deckList() {
        const list = document.getElementById("dashDecks");
        if (!decks.length) {
            const li = el("li");
            const a = el("a", "secondary-button", "Создать колоду");
            a.href = "cards.html";
            li.appendChild(a);
            list.appendChild(li);
            return;
        }
        decks
            .slice()
            .sort(function (a, b) { return dueIn(b) - dueIn(a); })
            .slice(0, 5)
            .forEach(function (d) {
                const due = dueIn(d);
                const li = el("li");
                const a = el("a", "deck-row");
                a.href = "cards.html#" + (due ? "play=" : "deck=") + encodeURIComponent(d.id);
                const text = el("span", "deck-row-text");
                text.appendChild(el("strong", "", d.name || "Колода"));
                text.appendChild(el("small", "", d.cards.length + " " + plural(d.cards.length, CARDS)));
                a.appendChild(text);
                a.appendChild(due ? el("span", "stamp", due) : el("span", "deck-done", "✓"));
                li.appendChild(a);
                list.appendChild(li);
            });
    })();

    /* ---------- Из плана: постеры ---------- */

    (function planList() {
        const box = document.getElementById("dashPlans");
        const open = items
            .filter(function (x) { return x.status !== "done" && x.status !== "dropped"; })
            .sort(function (a, b) { return (b.updated || b.added || 0) - (a.updated || a.added || 0); })
            .slice(0, 8);

        open.forEach(function (item) {
            const a = el("a", "poster");
            a.href = "plans.html#" + encodeURIComponent(item.id);
            const pic = el("span", "poster-pic");
            pic.appendChild(cover(item));
            a.appendChild(pic);
            a.appendChild(el("span", "poster-name", item.title || "Без названия"));
            box.appendChild(a);
        });

        const add = el("a", "poster poster-add");
        add.href = "plans.html#add";
        add.setAttribute("aria-label", "Добавить в план");
        const plus = el("span", "poster-pic");
        plus.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>';
        add.appendChild(plus);
        box.appendChild(add);
    })();

    // Обложка записи. Если её нет или она не открылась, берём кусочек гравюры
    function cover(item) {
        const img = el("img");
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        const spare = window.artCover(item.title);
        if (item.cover && /^(https:|data:image\/)/.test(item.cover)) {
            img.referrerPolicy = "no-referrer";
            img.onerror = function () {
                img.onerror = null;
                img.src = spare;
            };
            img.src = item.cover;
        } else {
            img.src = spare;
        }
        return img;
    }

    /* ---------- Календарь ---------- */

    (function calendar() {
        const grid = document.getElementById("calGrid");
        const title = document.getElementById("calTitle");
        const shown = new Date(now);
        shown.setDate(1);

        function draw() {
            grid.textContent = "";
            title.textContent = MONTHS[shown.getMonth()] + " " + shown.getFullYear();
            ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].forEach(function (d) {
                grid.appendChild(el("span", "cal-wd", d));
            });
            const start = new Date(shown);
            start.setDate(1 - (shown.getDay() + 6) % 7);
            for (let i = 0; i < 42; i++) {
                const d = new Date(start);
                d.setDate(start.getDate() + i);
                const cell = el("span", "cal-day", String(d.getDate()));
                if (d.getMonth() !== shown.getMonth()) {
                    cell.classList.add("is-other");
                }
                if (startOfDay(d.getTime()) === today) {
                    cell.classList.add("is-today");
                    cell.setAttribute("aria-current", "date");
                }
                grid.appendChild(cell);
            }
        }

        document.getElementById("calPrev").addEventListener("click", function () {
            shown.setMonth(shown.getMonth() - 1);
            draw();
        });
        document.getElementById("calNext").addEventListener("click", function () {
            shown.setMonth(shown.getMonth() + 1);
            draw();
        });
        draw();
    })();
})();
