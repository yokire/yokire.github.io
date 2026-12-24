/*
    ГЛАВНАЯ В ВИДЕ ПАНЕЛИ УПРАВЛЕНИЯ

    Всё берётся из записей на этом устройстве (или из аккаунта,
    если вошёл через Google, account.js кладёт их сюда же):
    - карточки: myFlashcardDecks, у каждой карточки due — когда повторять;
    - «План ТВ»: plansData.items;
    - ошибки в тестах: testMistakes.
    Финансы и книги закрыты PIN-кодом, поэтому их цифры на главной
    не показываются.
*/

(function () {
    "use strict";

    const DAY = 24 * 60 * 60 * 1000;
    const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    const DAYS_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
    const TYPE_NAMES = { anime: "Аниме", film: "Фильм", series: "Сериал", game: "Игра" };
    const TYPE_CHIPS = { anime: "chip-rose", film: "chip-sky", series: "chip-mint", game: "chip-peach" };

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

    const plans = read("plansData");
    const items = plans && Array.isArray(plans.items) ? plans.items : [];

    const mistakesRaw = read("testMistakes");
    const mistakes = Array.isArray(mistakesRaw)
        ? mistakesRaw.length
        : mistakesRaw && typeof mistakesRaw === "object" ? Object.keys(mistakesRaw).length : 0;

    function isDue(card) {
        return (Number(card.due) || 0) <= now;
    }

    function dueIn(deck) {
        return deck.cards.filter(isDue).length;
    }

    const dueTotal = decks.reduce(function (s, d) { return s + dueIn(d); }, 0);
    const done = items.filter(function (x) { return x.status === "done" || x.status === "dropped"; }).length;
    const planned = items.length - done;

    /* ---------- Приветствие ---------- */

    // Имя из входа через Google, если он есть на этом устройстве
    try {
        const session = read("sb-ynfbaomylyabvsxlskjm-auth-token");
        const meta = session && session.user && session.user.user_metadata;
        const full = meta && (meta.full_name || meta.name);
        if (full) {
            document.getElementById("dashName").textContent = ", " + String(full).split(" ")[0];
        }
    } catch (e) {}

    const dateText = new Date(now).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
    document.getElementById("dashDate").textContent = dateText.charAt(0).toUpperCase() + dateText.slice(1);

    /* ---------- Плитки разделов ---------- */

    document.getElementById("secDue").textContent = dueTotal;
    document.getElementById("secDecks").textContent = decks.length;
    document.getElementById("secMonth").textContent = MONTHS[new Date(now).getMonth()];
    document.getElementById("secPlanned").textContent = planned;
    document.getElementById("secDone").textContent = done;

    /* ---------- Повторения на неделю ---------- */

    (function chart() {
        const box = document.getElementById("dashChart");
        const counts = [];
        for (let i = 0; i < 7; i++) {
            counts.push(0);
        }
        decks.forEach(function (d) {
            d.cards.forEach(function (c) {
                const due = Number(c.due) || 0;
                const day = due <= now ? 0 : Math.floor((startOfDay(due) - today) / DAY);
                if (day >= 0 && day < 7) {
                    counts[day] += 1;
                }
            });
        });
        const max = Math.max.apply(null, counts.concat([1]));
        const total = counts.reduce(function (a, b) { return a + b; }, 0);

        document.getElementById("chartNote").textContent = total
            ? total + " " + plural(total, ["карточка", "карточки", "карточек"]) + " за 7 дней"
            : "На неделе повторять нечего";

        counts.forEach(function (n, i) {
            const col = el("div", "dash-bar" + (i === 0 ? " is-today" : ""));
            const value = el("span", "dash-bar-value", n ? String(n) : "");
            const track = el("span", "dash-bar-track");
            const fill = el("span", "dash-bar-fill");
            fill.style.height = Math.max(n ? 8 : 3, Math.round((n / max) * 100)) + "%";
            track.appendChild(fill);
            const label = el("span", "dash-bar-label", i === 0 ? "Сег" : DAYS_SHORT[new Date(today + i * DAY + DAY / 2).getDay()]);
            col.appendChild(value);
            col.appendChild(track);
            col.appendChild(label);
            col.title = n + " " + plural(n, ["карточка", "карточки", "карточек"]);
            box.appendChild(col);
        });
    })();

    /* ---------- На сегодня ---------- */

    const ICONS = {
        cards: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="14" height="14" rx="2"></rect><path d="M7 2h12a2 2 0 0 1 2 2v12"></path></svg>',
        book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"></path></svg>',
        test: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11l3 3 8-8"></path><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"></path></svg>',
        plan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18l-7-5-7 5z"></path></svg>',
        arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>'
    };

    function todo(icon, chip, title, sub, href) {
        const li = el("li");
        const a = el("a", "dash-todo-item");
        a.href = href;
        const c = el("span", "dash-chip " + chip);
        c.innerHTML = ICONS[icon];
        const text = el("span", "dash-todo-text");
        text.appendChild(el("strong", "", title));
        text.appendChild(el("small", "", sub));
        const go = el("span", "dash-go");
        go.innerHTML = ICONS.arrow;
        a.appendChild(c);
        a.appendChild(text);
        a.appendChild(go);
        li.appendChild(a);
        document.getElementById("dashToday").appendChild(li);
    }

    const nextPlan = items
        .filter(function (x) { return x.status !== "done" && x.status !== "dropped" && !x.upcoming; })
        .sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); })[0];

    todo("cards", "chip-mint", "Повторить карточки",
        dueTotal ? dueTotal + " " + plural(dueTotal, ["карточка", "карточки", "карточек"]) + " ждут" : "Всё повторено", "cards.html");
    todo("book", "chip-peach", "Почитать книгу", "Откроется там, где остановились", "books.html");
    todo("test", "chip-lilac", "Тесты",
        mistakes ? "Ошибок к разбору: " + mistakes : "Пройти тест по теме", "cards.html");
    todo("plan", "chip-rose", nextPlan ? nextPlan.title : "План ТВ",
        nextPlan ? (TYPE_NAMES[nextPlan.type] || "В плане") : "Добавить, что посмотреть", "plans.html");

    /* ---------- Из плана ---------- */

    (function planList() {
        const list = document.getElementById("dashPlans");
        const open = items
            .filter(function (x) { return x.status !== "done" && x.status !== "dropped"; })
            .sort(function (a, b) { return (b.updated || b.added || 0) - (a.updated || a.added || 0); })
            .slice(0, 4);

        if (!open.length) {
            list.appendChild(el("li", "dash-empty", "В плане пока пусто. Добавьте аниме, фильм, сериал или игру в «Плане ТВ»."));
            return;
        }

        open.forEach(function (item) {
            const li = el("li");
            const a = el("a", "dash-row");
            a.href = "plans.html";

            const pic = el("span", "dash-thumb dash-chip " + (TYPE_CHIPS[item.type] || "chip-lilac"));
            if (item.cover && /^(https:|data:image\/)/.test(item.cover)) {
                const img = el("img");
                img.alt = "";
                img.loading = "lazy";
                img.referrerPolicy = "no-referrer";
                img.src = item.cover;
                img.onerror = function () { img.remove(); pic.textContent = (item.title || "?").charAt(0); };
                pic.appendChild(img);
            } else {
                pic.textContent = (item.title || "?").charAt(0);
            }

            const text = el("span", "dash-row-text");
            text.appendChild(el("strong", "", item.title || "Без названия"));
            text.appendChild(el("small", "", [TYPE_NAMES[item.type], item.year].filter(Boolean).join(" · ")));

            // Для частей одной серии показываем, сколько уже просмотрено
            const side = el("span", "dash-row-side");
            if (item.series) {
                const parts = items.filter(function (x) { return x.series === item.series; });
                const seen = parts.filter(function (x) { return x.status === "done"; }).length;
                const pct = Math.round((seen / parts.length) * 100);
                const ring = el("span", "dash-ring");
                ring.style.setProperty("--p", pct);
                side.appendChild(ring);
                side.appendChild(el("b", "", pct + "%"));
            } else {
                side.appendChild(el("span", "dash-badge badge-lilac", "В плане"));
            }

            a.appendChild(pic);
            a.appendChild(text);
            a.appendChild(side);
            li.appendChild(a);
            list.appendChild(li);
        });
    })();

    /* ---------- Колоды ---------- */

    (function deckList() {
        const list = document.getElementById("dashDecks");
        if (!decks.length) {
            list.appendChild(el("li", "dash-empty", "Колод пока нет. Нажмите «+», чтобы создать или добавить готовую."));
            return;
        }
        decks
            .slice()
            .sort(function (a, b) { return dueIn(b) - dueIn(a); })
            .slice(0, 5)
            .forEach(function (d, i) {
                const li = el("li");
                const a = el("a", "dash-row");
                a.href = "cards.html";
                const chips = ["chip-lilac", "chip-mint", "chip-peach", "chip-rose", "chip-sky"];
                const pic = el("span", "dash-thumb dash-chip " + chips[i % chips.length], (d.name || "?").charAt(0).toUpperCase());
                const text = el("span", "dash-row-text");
                text.appendChild(el("strong", "", d.name || "Колода"));
                text.appendChild(el("small", "", d.cards.length + " " + plural(d.cards.length, ["карточка", "карточки", "карточек"])));
                const due = dueIn(d);
                const badge = due
                    ? el("span", "dash-badge badge-lilac", "Повторить " + due)
                    : el("span", "dash-badge badge-lime", "Готово");
                a.appendChild(pic);
                a.appendChild(text);
                a.appendChild(badge);
                li.appendChild(a);
                list.appendChild(li);
            });
    })();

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
                grid.appendChild(el("span", "dash-cal-wd", d));
            });
            const first = new Date(shown);
            const shift = (first.getDay() + 6) % 7;
            const start = new Date(first);
            start.setDate(1 - shift);
            for (let i = 0; i < 42; i++) {
                const d = new Date(start);
                d.setDate(start.getDate() + i);
                const cell = el("span", "dash-cal-day", String(d.getDate()));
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
