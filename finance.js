/*
    ФИНАНСОВЫЙ РАСЧЁТ

    Список месяцев с декабря 2026 по декабрь 2027.
    Внутри месяца таблица как в Excel: строки — дни месяца,
    столбцы — категории расходов, в клетках суммы в тенге.
    Снизу итоги по категориям и отдельно крупно итог месяца,
    ниже графики: расходы по дням и по категориям.

    Всё хранится в этом браузере (localStorage, ключ financeData).
    В клетки можно писать только цифры и плюс: «500+1200»
    превратится в 1700. Буквы и другие знаки не вводятся.

    Раздел закрыт PIN-кодом (ключ financePin). Хранится не сам код,
    а его отпечаток SHA-256 с солью. Открытый раздел остаётся открытым,
    пока не закроют вкладку или не нажмут «Закрыть на PIN».
*/

(function () {
    const STORAGE_KEY = "financeData";

    // Месяцы раздела: декабрь 2026 и весь 2027 год
    const MONTHS = [{ year: 2026, month: 11 }];
    for (let m = 0; m < 12; m++) {
        MONTHS.push({ year: 2027, month: m });
    }

    const DEFAULT_CATEGORIES = [
        { id: "shops", name: "Магазины" },
        { id: "donates", name: "Донаты" },
        { id: "transfers", name: "Переводы" },
        { id: "work", name: "Работа" },
        { id: "food", name: "Еда" },
        { id: "subscriptions", name: "Подписки" },
        { id: "forgotten", name: "Забытый" }
    ];

    const MONTH_NAMES = [
        "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
        "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"
    ];
    const MONTH_GENITIVE = [
        "января", "февраля", "марта", "апреля", "мая", "июня",
        "июля", "августа", "сентября", "октября", "ноября", "декабря"
    ];
    const MONTH_SHORT = [
        "янв", "фев", "мар", "апр", "май", "июн",
        "июл", "авг", "сен", "окт", "ноя", "дек"
    ];
    const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

    const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

    function money(value) {
        return numberFormat.format(value) + " ₸";
    }

    function monthKey(item) {
        return item.year + "-" + String(item.month + 1).padStart(2, "0");
    }

    function daysInMonth(item) {
        return new Date(item.year, item.month + 1, 0).getDate();
    }

    function monthTitle(item) {
        return MONTH_NAMES[item.month] + " " + item.year;
    }

    /* ---------- Хранение ---------- */

    let storageOk = true;

    function load() {
        let data = null;
        try {
            data = JSON.parse(localStorage.getItem(STORAGE_KEY));
        } catch (e) {
            data = null;
        }

        if (!data || typeof data !== "object") {
            data = {};
        }
        if (!Array.isArray(data.categories) || data.categories.length === 0) {
            data.categories = DEFAULT_CATEGORIES.map(function (c) {
                return { id: c.id, name: c.name };
            });
        }
        if (!data.months || typeof data.months !== "object") {
            data.months = {};
        }
        data.version = 1;
        return data;
    }

    function save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            storageOk = true;
        } catch (e) {
            storageOk = false;
        }
        document.getElementById("storageWarning").hidden = storageOk;
    }

    const data = load();

    function getAmount(key, day, catId) {
        const month = data.months[key];
        if (!month || !month[day]) {
            return 0;
        }
        const value = month[day][catId];
        return typeof value === "number" && isFinite(value) ? value : 0;
    }

    function setAmount(key, day, catId, value) {
        if (!data.months[key]) {
            data.months[key] = {};
        }
        const month = data.months[key];
        if (!month[day]) {
            month[day] = {};
        }

        if (value) {
            month[day][catId] = value;
        } else {
            delete month[day][catId];
            if (Object.keys(month[day]).length === 0) {
                delete month[day];
            }
        }
        save();
    }

    // Итоги месяца: по дням, по категориям и всего
    function monthTotals(item) {
        const key = monthKey(item);
        const days = daysInMonth(item);
        const byDay = [];
        const byCategory = {};
        let total = 0;
        let activeDays = 0;

        data.categories.forEach(function (c) {
            byCategory[c.id] = 0;
        });

        for (let d = 1; d <= days; d++) {
            let daySum = 0;
            data.categories.forEach(function (c) {
                const v = getAmount(key, d, c.id);
                daySum += v;
                byCategory[c.id] += v;
            });
            daySum = round(daySum);
            byDay.push(daySum);
            total += daySum;
            if (daySum > 0) {
                activeDays++;
            }
        }

        Object.keys(byCategory).forEach(function (id) {
            byCategory[id] = round(byCategory[id]);
        });

        return { byDay: byDay, byCategory: byCategory, total: round(total), activeDays: activeDays };
    }

    function round(value) {
        return Math.round(value * 100) / 100;
    }

    /*
        Разбор того, что написали в клетке.
        Пусто — 0. Можно «1500», «1 500», «99,5», «500+1200».
        Если написано что-то другое, возвращает null.
    */
    function parseAmount(text) {
        const clean = text.replace(/[\s\u00a0\u202f₸]/g, "").replace(/,/g, ".").replace(/\+$/, "");
        if (clean === "") {
            return 0;
        }
        if (!/^\d+(\.\d+)?(\+\d+(\.\d+)?)*$/.test(clean)) {
            return null;
        }
        return round(clean.split("+").reduce(function (sum, part) {
            return sum + parseFloat(part);
        }, 0));
    }

    function makeEl(tag, className, text) {
        const el = document.createElement(tag);
        if (className) {
            el.className = className;
        }
        if (text !== undefined) {
            el.textContent = text;
        }
        return el;
    }

    /* ---------- Экраны ---------- */

    let currentIndex = 0;

    // Столбики графиков вырастают, когда экран открывают,
    // а при вводе сумм просто меняют высоту
    let growBars = true;

    function showScreen(id) {
        document.querySelectorAll(".screen").forEach(function (s) {
            s.classList.toggle("active", s.id === id);
        });
        window.scrollTo(0, 0);
    }

    /* ---------- Список месяцев ---------- */

    function renderMonths() {
        const list = document.getElementById("monthList");
        list.textContent = "";

        const totals = MONTHS.map(monthTotals);
        const dearest = Math.max.apply(null, totals.map(function (t) { return t.total; }));
        let grand = 0;

        MONTHS.forEach(function (item, index) {
            const t = totals[index];
            grand += t.total;

            const row = makeEl("button", "fin-month-row");
            row.type = "button";

            const name = makeEl("span", "fin-month-name");
            name.appendChild(makeEl("span", "fin-month-title", monthTitle(item)));
            row.appendChild(name);

            row.appendChild(makeEl("span", "fin-month-total" + (t.total ? "" : " is-empty"), t.total ? money(t.total) : "—"));

            // Полоска снизу: этот месяц рядом с самым дорогим
            const share = makeEl("span", "fin-month-share");
            const fill = makeEl("span");
            fill.style.width = Math.round(t.total / Math.max(1, dearest) * 100) + "%";
            share.appendChild(fill);
            row.appendChild(share);

            if (isCurrentMonth(item)) {
                row.classList.add("is-current");
                row.setAttribute("aria-current", "date");
            }

            row.addEventListener("click", function () {
                openMonth(index);
            });
            list.appendChild(row);
        });

        document.getElementById("grandTotal").textContent = money(round(grand));

        barChart(document.getElementById("monthsChart"), {
            values: totals.map(function (t) { return t.total; }),
            labels: MONTHS.map(function (item) {
                return MONTH_SHORT[item.month];
            }),
            // Под первым месяцем каждого года подписан год
            subLabels: MONTHS.map(function (item, i) {
                return i === 0 || item.month === 0 ? String(item.year) : "";
            }),
            tips: MONTHS.map(function (item, i) {
                return monthTitle(item) + ": " + money(totals[i].total);
            }),
            labelEvery: 1,
            onPick: openMonth
        });
    }

    function isCurrentMonth(item) {
        const now = new Date();
        return now.getFullYear() === item.year && now.getMonth() === item.month;
    }

    /* ---------- Один месяц ---------- */

    function openMonth(index) {
        currentIndex = index;
        growBars = true;
        // Сначала показываем экран: графику нужна его настоящая ширина
        showScreen("monthScreen");
        renderMonth();
    }

    function renderMonth(keepDay) {
        const item = MONTHS[currentIndex];
        const key = monthKey(item);
        const days = daysInMonth(item);

        document.getElementById("monthTitle").textContent = monthTitle(item);
        document.getElementById("prevMonthButton").disabled = currentIndex === 0;
        document.getElementById("nextMonthButton").disabled = currentIndex === MONTHS.length - 1;

        renderCategories();

        const table = document.getElementById("spendTable");
        table.textContent = "";

        /*
            Порядок столбцов: слева клетки для сумм в тенге,
            потом «За день», справа дата. Названия категорий
            стоят над клетками у правого края.
        */
        const thead = makeEl("thead");
        const headRow = makeEl("tr");
        data.categories.forEach(function (c) {
            const th = makeEl("th", "", c.name);
            th.scope = "col";
            headRow.appendChild(th);
        });
        headRow.appendChild(makeEl("th", "fin-sum-col", "За день"));
        headRow.appendChild(makeEl("th", "fin-day-col", "Дата"));
        thead.appendChild(headRow);
        table.appendChild(thead);

        // Строки — дни месяца
        const tbody = makeEl("tbody");
        const now = new Date();

        for (let d = 1; d <= days; d++) {
            const tr = makeEl("tr");
            const weekday = new Date(item.year, item.month, d).getDay();
            if (weekday === 0 || weekday === 6) {
                tr.classList.add("is-weekend");
            }
            if (isCurrentMonth(item) && now.getDate() === d) {
                tr.classList.add("is-today");
            }

            const dayCell = makeEl("th", "fin-day-col");
            dayCell.scope = "row";
            dayCell.appendChild(makeEl("span", "fin-day-num", d + " " + MONTH_SHORT[item.month]));
            dayCell.appendChild(makeEl("span", "fin-day-week", WEEKDAYS[weekday]));

            data.categories.forEach(function (c, colIndex) {
                const td = makeEl("td");
                const input = makeEl("input", "fin-cell");
                input.type = "text";
                // Клавиатура с цифрами и плюсом (на телефоне)
                input.inputMode = "tel";
                input.autocomplete = "off";
                input.dataset.day = String(d);
                input.dataset.cat = c.id;
                input.dataset.col = String(colIndex);
                input.setAttribute("aria-label", c.name + ", " + d + " " + MONTH_GENITIVE[item.month]);
                const value = getAmount(key, d, c.id);
                input.value = value ? numberFormat.format(value) : "";
                td.appendChild(input);
                tr.appendChild(td);
            });

            tr.appendChild(makeEl("td", "fin-sum-col fin-row-total"));
            tr.appendChild(dayCell);
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);

        // Итоги по категориям внизу таблицы
        const tfoot = makeEl("tfoot");
        const footRow = makeEl("tr");
        const footLabel = makeEl("th", "fin-day-col", "Итого");
        footLabel.scope = "row";
        data.categories.forEach(function (c) {
            const td = makeEl("td", "fin-cat-total");
            td.dataset.cat = c.id;
            footRow.appendChild(td);
        });
        footRow.appendChild(makeEl("td", "fin-sum-col fin-grand-cell"));
        footRow.appendChild(footLabel);
        tfoot.appendChild(footRow);
        table.appendChild(tfoot);

        // Вид для телефона: лента дней и список категорий выбранного дня
        renderDayStrip();
        if (!keepDay) {
            selectedDay = defaultDay(item);
        }
        selectDay(selectedDay);
    }

    // Пересчитать все итоги и графики, не трогая клетки
    function updateTotals() {
        const item = MONTHS[currentIndex];
        const t = monthTotals(item);
        const table = document.getElementById("spendTable");

        table.querySelectorAll(".fin-row-total").forEach(function (cell, i) {
            cell.textContent = t.byDay[i] ? numberFormat.format(t.byDay[i]) : "";
        });
        table.querySelectorAll(".fin-cat-total").forEach(function (cell) {
            const v = t.byCategory[cell.dataset.cat] || 0;
            cell.textContent = v ? numberFormat.format(v) : "0";
        });
        table.querySelector(".fin-grand-cell").textContent = numberFormat.format(t.total);

        // Крупный итог месяца отдельно от таблицы
        document.getElementById("monthTotal").textContent = money(t.total);
        document.getElementById("monthAverage").textContent =
            t.activeDays ? money(round(t.total / t.activeDays)) : "—";
        document.getElementById("monthDays").textContent =
            t.activeDays + " из " + t.byDay.length;

        let topCat = null;
        data.categories.forEach(function (c) {
            if (t.byCategory[c.id] > 0 && (!topCat || t.byCategory[c.id] > t.byCategory[topCat.id])) {
                topCat = c;
            }
        });
        document.getElementById("monthTop").textContent = topCat ? topCat.name : "—";

        // График по дням
        barChart(document.getElementById("daysChart"), {
            values: t.byDay,
            labels: t.byDay.map(function (v, i) { return String(i + 1); }),
            tips: t.byDay.map(function (v, i) {
                return (i + 1) + " " + MONTH_GENITIVE[item.month] + ": " + money(v);
            }),
            labelEvery: 5
        });

        renderCategoryBars(t);
        updateMobileTotals(t);
        growBars = false;
    }

    /* ---------- Вид для телефона: один день за раз ---------- */

    /*
        На телефоне вместо широкой таблицы показывается лента дней
        и список категорий выбранного дня: слева сумма в тенге,
        справа название категории. Данные те же, что и в таблице.
    */
    let selectedDay = 1;

    function defaultDay(item) {
        const now = new Date();
        return isCurrentMonth(item) ? now.getDate() : 1;
    }

    function renderDayStrip() {
        const item = MONTHS[currentIndex];
        const strip = document.getElementById("dayStrip");
        strip.textContent = "";

        for (let d = 1; d <= daysInMonth(item); d++) {
            const weekday = new Date(item.year, item.month, d).getDay();
            const chip = makeEl("button", "fin-day-chip");
            chip.type = "button";
            chip.dataset.day = String(d);
            if (weekday === 0 || weekday === 6) {
                chip.classList.add("is-weekend");
            }
            chip.appendChild(makeEl("span", "fin-day-chip-week", WEEKDAYS[weekday]));
            chip.appendChild(makeEl("span", "fin-day-chip-num", String(d)));
            chip.appendChild(makeEl("span", "fin-day-chip-dot"));
            chip.setAttribute("aria-label", d + " " + MONTH_GENITIVE[item.month]);
            chip.addEventListener("click", function () {
                selectDay(d);
            });
            strip.appendChild(chip);
        }
    }

    function selectDay(day) {
        const item = MONTHS[currentIndex];
        selectedDay = Math.min(Math.max(1, day), daysInMonth(item));

        document.querySelectorAll(".fin-day-chip").forEach(function (chip) {
            const on = Number(chip.dataset.day) === selectedDay;
            chip.classList.toggle("is-selected", on);
            chip.setAttribute("aria-pressed", on ? "true" : "false");
            if (on && chip.scrollIntoView) {
                chip.scrollIntoView({ block: "nearest", inline: "center" });
            }
        });

        renderMobileDay();
        updateTotals();
    }

    function renderMobileDay() {
        const item = MONTHS[currentIndex];
        const key = monthKey(item);
        const weekday = new Date(item.year, item.month, selectedDay).getDay();
        const full = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];

        document.getElementById("mobileDayTitle").textContent =
            selectedDay + " " + MONTH_GENITIVE[item.month] + ", " + full[weekday];
        document.getElementById("prevDayButton").disabled = selectedDay === 1;
        document.getElementById("nextDayButton").disabled = selectedDay === daysInMonth(item);

        const list = document.getElementById("mobileDayList");
        list.textContent = "";

        data.categories.forEach(function (c, index) {
            const row = makeEl("label", "fin-m-row");

            const field = makeEl("span", "fin-m-field");
            const input = makeEl("input", "fin-cell fin-m-cell");
            input.type = "text";
            input.inputMode = "tel";
            input.autocomplete = "off";
            input.dataset.day = String(selectedDay);
            input.dataset.cat = c.id;
            input.dataset.mcol = String(index);
            input.placeholder = "0";
            const value = getAmount(key, selectedDay, c.id);
            input.value = value ? numberFormat.format(value) : "";
            field.appendChild(input);
            field.appendChild(makeEl("span", "fin-m-currency", "₸"));
            row.appendChild(field);

            row.appendChild(makeEl("span", "fin-m-name", c.name));
            list.appendChild(row);
        });
    }

    function updateMobileTotals(t) {
        document.getElementById("mobileDayTotal").textContent = money(t.byDay[selectedDay - 1] || 0);
        document.getElementById("mobileMonthTotal").textContent = money(t.total);

        document.querySelectorAll(".fin-day-chip").forEach(function (chip) {
            chip.classList.toggle("has-spend", (t.byDay[Number(chip.dataset.day) - 1] || 0) > 0);
        });
    }

    // Enter в списке дня переходит к следующей категории
    document.getElementById("mobileDayList").addEventListener("keydown", function (event) {
        const input = event.target;
        if (!input.classList.contains("fin-m-cell") || event.key !== "Enter") {
            return;
        }
        event.preventDefault();
        const next = document.querySelector('.fin-m-cell[data-mcol="' + (Number(input.dataset.mcol) + 1) + '"]');
        if (next) {
            next.focus();
        } else {
            input.blur();
        }
    });

    document.getElementById("prevDayButton").addEventListener("click", function () {
        selectDay(selectedDay - 1);
    });

    document.getElementById("nextDayButton").addEventListener("click", function () {
        selectDay(selectedDay + 1);
    });

    /* ---------- Ввод в клетки ---------- */

    const table = document.getElementById("spendTable");

    // Поля для сумм есть и в таблице (ПК), и в списке дня (телефон)
    const editArea = document.getElementById("monthScreen");

    // В клетку можно вписать только цифры и плюс, остальное сразу убирается
    editArea.addEventListener("input", function (event) {
        const input = event.target;
        if (!input.classList.contains("fin-cell")) {
            return;
        }
        const clean = input.value.replace(/[^0-9+]/g, "").replace(/\+{2,}/g, "+").replace(/^\+/, "");
        if (clean !== input.value) {
            const pos = Math.max(0, (input.selectionStart || 0) - (input.value.length - clean.length));
            input.value = clean;
            try {
                input.setSelectionRange(pos, pos);
            } catch (e) {}
        }
        input.classList.remove("is-invalid");
    });

    editArea.addEventListener("focusin", function (event) {
        const input = event.target;
        if (!input.classList.contains("fin-cell")) {
            return;
        }
        // При редактировании показываем число без пробелов, чтобы было проще править
        const value = getAmount(monthKey(MONTHS[currentIndex]), Number(input.dataset.day), input.dataset.cat);
        if (value && !input.classList.contains("is-invalid")) {
            input.value = String(value);
        }
        input.select();
    });

    editArea.addEventListener("focusout", function (event) {
        commitCell(event.target);
    });

    table.addEventListener("keydown", function (event) {
        const input = event.target;
        if (!input.classList.contains("fin-cell")) {
            return;
        }

        let rowStep = 0;
        if (event.key === "Enter" || event.key === "ArrowDown") {
            rowStep = event.shiftKey && event.key === "Enter" ? -1 : 1;
        } else if (event.key === "ArrowUp") {
            rowStep = -1;
        } else if (event.key === "Escape") {
            input.classList.remove("is-invalid");
            const value = getAmount(monthKey(MONTHS[currentIndex]), Number(input.dataset.day), input.dataset.cat);
            input.value = value ? String(value) : "";
            return;
        } else {
            return;
        }

        // Enter и стрелки вверх/вниз переходят на соседний день, как в Excel
        event.preventDefault();
        const next = table.querySelector(
            '.fin-cell[data-day="' + (Number(input.dataset.day) + rowStep) + '"][data-col="' + input.dataset.col + '"]'
        );
        if (next) {
            next.focus();
        } else {
            input.blur();
        }
    });

    function commitCell(input) {
        if (!input || !input.classList || !input.classList.contains("fin-cell")) {
            return;
        }
        const value = parseAmount(input.value);

        if (value === null) {
            input.classList.add("is-invalid");
            input.title = "Только цифры, например 1500 или 500+300";
            return;
        }

        input.classList.remove("is-invalid");
        input.removeAttribute("title");
        setAmount(monthKey(MONTHS[currentIndex]), Number(input.dataset.day), input.dataset.cat, value);
        input.value = value ? numberFormat.format(value) : "";

        // То же поле в другом виде (таблица или список дня) получает новую сумму
        editArea.querySelectorAll(
            '.fin-cell[data-day="' + input.dataset.day + '"][data-cat="' + input.dataset.cat + '"]'
        ).forEach(function (other) {
            if (other !== input) {
                other.value = input.value;
            }
        });
        updateTotals();
    }

    /* ---------- Категории ---------- */

    function renderCategories() {
        const box = document.getElementById("categoryList");
        box.textContent = "";

        data.categories.forEach(function (c) {
            const chip = makeEl("span", "fin-chip");
            chip.appendChild(makeEl("span", "", c.name));

            const remove = makeEl("button", "fin-chip-remove");
            remove.type = "button";
            remove.setAttribute("aria-label", "Удалить категорию «" + c.name + "»");
            remove.title = "Удалить категорию";
            remove.textContent = "×";
            remove.addEventListener("click", function () {
                removeCategory(c);
            });
            chip.appendChild(remove);
            box.appendChild(chip);
        });
    }

    function categorySum(catId) {
        let sum = 0;
        Object.keys(data.months).forEach(function (key) {
            const month = data.months[key];
            Object.keys(month).forEach(function (day) {
                const v = month[day][catId];
                if (typeof v === "number") {
                    sum += v;
                }
            });
        });
        return round(sum);
    }

    function removeCategory(c) {
        if (data.categories.length <= 1) {
            alert("Нужна хотя бы одна категория.");
            return;
        }

        const sum = categorySum(c.id);
        const question = sum
            ? "Удалить категорию «" + c.name + "»? Записанные в ней суммы (" + money(sum) + " за все месяцы) тоже удалятся."
            : "Удалить категорию «" + c.name + "»?";
        if (!confirm(question)) {
            return;
        }

        data.categories = data.categories.filter(function (x) { return x.id !== c.id; });
        Object.keys(data.months).forEach(function (key) {
            const month = data.months[key];
            Object.keys(month).forEach(function (day) {
                delete month[day][c.id];
                if (Object.keys(month[day]).length === 0) {
                    delete month[day];
                }
            });
        });
        save();
        renderMonth(true);
    }

    function addCategory() {
        const input = document.getElementById("newCategoryName");
        const name = input.value.trim().replace(/\s+/g, " ");
        if (!name) {
            input.focus();
            return;
        }
        const exists = data.categories.some(function (c) {
            return c.name.toLowerCase() === name.toLowerCase();
        });
        if (exists) {
            alert("Категория «" + name + "» уже есть.");
            return;
        }
        data.categories.push({ id: "c" + Date.now().toString(36), name: name.slice(0, 40) });
        save();
        input.value = "";
        renderMonth(true);
    }

    document.getElementById("addCategoryButton").addEventListener("click", addCategory);
    document.getElementById("newCategoryName").addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            event.preventDefault();
            addCategory();
        }
    });

    /* ---------- Графики ---------- */

    const SVG = "http://www.w3.org/2000/svg";
    const tooltip = document.getElementById("chartTooltip");

    function svgEl(tag, attrs) {
        const el = document.createElementNS(SVG, tag);
        Object.keys(attrs).forEach(function (k) {
            el.setAttribute(k, attrs[k]);
        });
        return el;
    }

    // «Красивый» верх шкалы: 1, 2, 2.5, 5 × 10ⁿ
    function niceMax(value) {
        if (value <= 0) {
            return 1000;
        }
        const power = Math.pow(10, Math.floor(Math.log10(value)));
        const steps = [1, 2, 2.5, 5, 10];
        for (let i = 0; i < steps.length; i++) {
            if (value <= steps[i] * power) {
                return steps[i] * power;
            }
        }
        return 10 * power;
    }

    function shortMoney(value) {
        if (value >= 1000000) {
            return numberFormat.format(round(value / 1000000)) + " млн";
        }
        if (value >= 1000) {
            return numberFormat.format(round(value / 1000)) + " тыс";
        }
        return numberFormat.format(value);
    }

    /*
        Столбчатый график в SVG.
        Столбик — путь со скруглённым верхом 4px, стоит на нуле.
        Наведение мышкой или касание показывает подсказку с суммой.
    */
    function barChart(box, opts) {
        box.textContent = "";

        const n = opts.values.length;

        // Ширина графика равна ширине рамки, чтобы подписи были обычного размера
        const style = window.getComputedStyle(box);
        const inner = box.clientWidth - parseFloat(style.paddingLeft || 0) - parseFloat(style.paddingRight || 0);
        const width = inner > 0 ? Math.max(280, Math.round(inner)) : 720;
        const height = 220;
        const left = 52;
        const right = 8;
        const top = 12;
        const bottom = opts.subLabels ? 40 : 26;
        const plotW = width - left - right;
        const plotH = height - top - bottom;
        const max = niceMax(Math.max.apply(null, opts.values));
        const slot = plotW / n;
        const barW = Math.max(2, Math.min(slot - 2, 40));

        // На узком экране подписываем каждый второй столбик
        let labelEvery = opts.labelEvery;
        if (labelEvery === 1 && slot < 34) {
            labelEvery = 2;
        }

        const svg = svgEl("svg", {
            viewBox: "0 0 " + width + " " + height,
            class: "fin-chart" + (growBars ? " is-growing" : ""),
            role: "img"
        });
        svg.setAttribute("aria-label", opts.tips.join("; "));

        // Сетка: 0, половина и верх шкалы
        [0, 0.5, 1].forEach(function (f) {
            const y = top + plotH - f * plotH;
            svg.appendChild(svgEl("line", {
                x1: left, x2: width - right, y1: y, y2: y,
                class: f === 0 ? "fin-axis" : "fin-grid"
            }));
            const label = svgEl("text", { x: left - 8, y: y + 4, class: "fin-tick", "text-anchor": "end" });
            label.textContent = shortMoney(max * f);
            svg.appendChild(label);
        });

        let sub = "";
        opts.values.forEach(function (v, i) {
            const x = left + i * slot + (slot - barW) / 2;
            const h = v > 0 ? Math.max(2, (v / max) * plotH) : 0;
            const y0 = top + plotH;

            if (h > 0) {
                const r = Math.min(4, barW / 2, h);
                const d =
                    "M" + x + "," + y0 +
                    "V" + (y0 - h + r) +
                    "Q" + x + "," + (y0 - h) + " " + (x + r) + "," + (y0 - h) +
                    "H" + (x + barW - r) +
                    "Q" + (x + barW) + "," + (y0 - h) + " " + (x + barW) + "," + (y0 - h + r) +
                    "V" + y0 + "Z";
                const bar = svgEl("path", { d: d, class: "fin-bar", "data-i": i });
                bar.style.setProperty("--i", i);
                svg.appendChild(bar);
            }

            const labelY = opts.subLabels ? height - 22 : height - 8;
            const labelled = i % labelEvery === 0 || (opts.labelEvery > 1 && i === n - 1);
            if (labelled) {
                const label = svgEl("text", {
                    x: left + i * slot + slot / 2,
                    y: labelY,
                    class: "fin-tick",
                    "text-anchor": "middle"
                });
                label.textContent = opts.labels[i];
                svg.appendChild(label);
            }

            // Год стоит только под подписанным месяцем, иначе на телефоне
            // «2026» и «2027» налезают друг на друга
            if (opts.subLabels && opts.subLabels[i]) {
                sub = opts.subLabels[i];
            }
            if (sub && labelled) {
                const year = svgEl("text", {
                    x: left + i * slot + slot / 2,
                    y: height - 6,
                    class: "fin-tick fin-tick-year",
                    "text-anchor": "middle"
                });
                year.textContent = sub;
                svg.appendChild(year);
                sub = "";
            }

            // Невидимая полоса во всю высоту: по ней удобно попадать мышкой и пальцем
            const hit = svgEl("rect", {
                x: left + i * slot, y: top, width: slot, height: plotH,
                class: "fin-hit" + (opts.onPick ? " is-link" : "")
            });
            hit.addEventListener("pointerenter", function (e) { showTip(box, svg, i, opts.tips[i], e); });
            hit.addEventListener("pointermove", function (e) { showTip(box, svg, i, opts.tips[i], e); });
            hit.addEventListener("pointerleave", function () { hideTip(svg); });
            if (opts.onPick) {
                hit.addEventListener("click", function () { opts.onPick(i); });
            }
            svg.appendChild(hit);
        });

        box.appendChild(svg);
    }

    function showTip(box, svg, i, text, event) {
        svg.querySelectorAll(".fin-bar").forEach(function (b) {
            b.classList.toggle("is-hover", b.getAttribute("data-i") === String(i));
        });
        tooltip.textContent = text;
        tooltip.hidden = false;

        const tipW = tooltip.offsetWidth;
        let x = event.clientX + 12;
        if (x + tipW > window.innerWidth - 8) {
            x = event.clientX - tipW - 12;
        }
        tooltip.style.left = Math.max(8, x) + "px";
        tooltip.style.top = (event.clientY - tooltip.offsetHeight - 12) + "px";
    }

    function hideTip(svg) {
        svg.querySelectorAll(".fin-bar.is-hover").forEach(function (b) {
            b.classList.remove("is-hover");
        });
        tooltip.hidden = true;
    }

    window.addEventListener("scroll", function () {
        tooltip.hidden = true;
    }, { passive: true });

    // Расходы по категориям: полоски с подписями, самая большая сверху
    function renderCategoryBars(t) {
        const box = document.getElementById("categoryChart");
        box.textContent = "";

        const items = data.categories
            .map(function (c) { return { name: c.name, value: t.byCategory[c.id] || 0 }; })
            .filter(function (x) { return x.value > 0; })
            .sort(function (a, b) { return b.value - a.value; });

        if (items.length === 0) {
            box.appendChild(makeEl("p", "fin-chart-empty", "Пока пусто"));
            return;
        }

        const max = items[0].value;
        items.forEach(function (x) {
            const row = makeEl("div", "fin-hbar");
            row.title = x.name + ": " + money(x.value);
            row.appendChild(makeEl("span", "fin-hbar-name", x.name));

            const track = makeEl("span", "fin-hbar-track");
            const fill = makeEl("span", "fin-hbar-fill");
            fill.style.width = Math.max(1, (x.value / max) * 100) + "%";
            track.appendChild(fill);
            row.appendChild(track);

            const share = t.total ? Math.round((x.value / t.total) * 100) : 0;
            row.appendChild(makeEl("span", "fin-hbar-value", money(x.value) + " · " + share + "%"));
            box.appendChild(row);
        });
    }

    /* ---------- Кнопки ---------- */

    document.getElementById("backToMonthsButton").addEventListener("click", function () {
        growBars = true;
        showScreen("monthsScreen");
        renderMonths();
        growBars = false;
    });

    // «Записать расход»: сразу сегодняшний день, курсор в первой клетке
    const todayButton = document.getElementById("todayButton");
    const todayIndex = MONTHS.findIndex(isCurrentMonth);
    todayButton.hidden = todayIndex === -1;
    todayButton.addEventListener("click", function () {
        openMonth(todayIndex);
        const day = new Date().getDate();
        const cell = table.querySelector('.fin-cell[data-day="' + day + '"][data-col="0"]');
        if (cell && cell.offsetParent) {
            cell.closest(".fin-table-wrap").scrollIntoView({ block: "center" });
            cell.focus();
            cell.scrollIntoView({ block: "center", inline: "nearest" });
        } else {
            selectDay(day);
            document.getElementById("mobileDay").scrollIntoView({ block: "start" });
        }
    });

    // Когда меняется ширина окна (например, телефон повернули), графики перерисовываются
    let resizeTimer = null;
    window.addEventListener("resize", function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            if (document.getElementById("lockScreen").classList.contains("active")) {
                return;
            }
            if (document.getElementById("monthScreen").classList.contains("active")) {
                updateTotals();
            } else {
                renderMonths();
            }
        }, 150);
    });

    document.getElementById("prevMonthButton").addEventListener("click", function () {
        if (currentIndex > 0) {
            openMonth(currentIndex - 1);
        }
    });

    document.getElementById("nextMonthButton").addEventListener("click", function () {
        if (currentIndex < MONTHS.length - 1) {
            openMonth(currentIndex + 1);
        }
    });

    /* ---------- PIN-код на раздел ---------- */

    const PIN_KEY = "financePin";
    const UNLOCK_KEY = "financeUnlocked";
    const lockForm = document.getElementById("lockForm");
    const pinInput = document.getElementById("pinInput");
    const pinRepeat = document.getElementById("pinRepeat");
    const pinRepeatGroup = document.getElementById("pinRepeatGroup");
    const lockTitle = document.getElementById("lockTitle");
    const lockError = document.getElementById("lockError");
    const lockSubmit = document.getElementById("lockSubmit");
    const lockCancel = document.getElementById("lockCancel");
    const forgotButton = document.getElementById("forgotPinButton");

    let lockMode = "unlock"; // unlock — ввести код, setup — придумать новый
    let wrongTries = 0;
    let waitUntil = 0;

    function readPin() {
        try {
            const p = JSON.parse(localStorage.getItem(PIN_KEY));
            return p && p.salt && p.hash ? p : null;
        } catch (e) {
            return null;
        }
    }

    function isUnlocked() {
        try {
            return sessionStorage.getItem(UNLOCK_KEY) === "1";
        } catch (e) {
            return false;
        }
    }

    function setUnlocked(value) {
        try {
            if (value) {
                sessionStorage.setItem(UNLOCK_KEY, "1");
            } else {
                sessionStorage.removeItem(UNLOCK_KEY);
            }
        } catch (e) {}
    }

    function randomSalt() {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    }

    // Отпечаток кода: SHA-256 от «соль:код». Сам код нигде не хранится
    function hashPin(pin, salt) {
        const bytes = new TextEncoder().encode(salt + ":" + pin);
        return crypto.subtle.digest("SHA-256", bytes).then(function (buf) {
            return Array.from(new Uint8Array(buf), function (b) {
                return b.toString(16).padStart(2, "0");
            }).join("");
        });
    }

    function showLock(mode) {
        lockMode = mode;
        const hasPin = !!readPin();
        lockError.hidden = true;
        pinInput.value = "";
        pinRepeat.value = "";

        if (mode === "setup") {
            lockTitle.textContent = hasPin ? "Новый PIN-код" : "Придумайте PIN-код";
            pinInput.placeholder = "4–8 цифр";
            pinRepeatGroup.hidden = false;
            lockSubmit.textContent = "Сохранить";
            lockCancel.hidden = !(hasPin && isUnlocked());
            forgotButton.hidden = true;
            pinInput.autocomplete = "new-password";
        } else {
            lockTitle.textContent = "PIN-код";
            pinInput.placeholder = "";
            pinRepeatGroup.hidden = true;
            lockSubmit.textContent = "Открыть";
            lockCancel.hidden = true;
            forgotButton.hidden = false;
            pinInput.autocomplete = "off";
        }

        showScreen("lockScreen");
        pinInput.focus();
    }

    function showLockError(text) {
        lockError.textContent = text;
        lockError.hidden = false;
    }

    function openSection() {
        setUnlocked(true);
        growBars = true;
        showScreen("monthsScreen");
        renderMonths();
        growBars = false;
    }

    // После PIN-кода картина плавно уменьшается, и под ней появляются записи
    function openSmoothly() {
        window.smoothChange(openSection);
    }

    // В поля PIN-кода тоже можно вписать только цифры
    [pinInput, pinRepeat].forEach(function (field) {
        field.addEventListener("input", function () {
            const clean = field.value.replace(/[^0-9]/g, "").slice(0, 8);
            if (clean !== field.value) {
                field.value = clean;
            }
            lockError.hidden = true;

            // Когда введены все цифры кода, раздел открывается сам, без кнопки
            const saved = readPin();
            if (lockMode === "unlock" && field === pinInput && saved && clean.length === saved.length) {
                tryUnlock();
            }
        });
    });

    function tryUnlock() {
        const saved = readPin();
        if (!saved) {
            showLock("setup");
            return;
        }
        if (Date.now() < waitUntil) {
            showLockError("Слишком много неверных попыток. Подождите " + Math.ceil((waitUntil - Date.now()) / 1000) + " с.");
            return;
        }
        const pin = pinInput.value;
        hashPin(pin, saved.salt).then(function (hash) {
            if (hash === saved.hash) {
                wrongTries = 0;
                pinInput.value = "";
                openSmoothly();
            } else {
                wrongTries++;
                pinInput.value = "";
                if (wrongTries >= 5) {
                    wrongTries = 0;
                    waitUntil = Date.now() + 30000;
                    showLockError("Неверный PIN-код. Следующая попытка через 30 секунд.");
                } else {
                    showLockError("Неверный PIN-код.");
                }
                pinInput.focus();
            }
        });
    }

    function saveNewPin() {
        const pin = pinInput.value;
        if (!/^\d{4,8}$/.test(pin)) {
            showLockError("PIN-код должен быть от 4 до 8 цифр.");
            pinInput.focus();
            return;
        }
        if (pinRepeat.value !== pin) {
            showLockError("Коды не совпадают. Введите одинаковый код в оба поля.");
            pinRepeat.value = "";
            pinRepeat.focus();
            return;
        }
        const salt = randomSalt();
        hashPin(pin, salt).then(function (hash) {
            try {
                localStorage.setItem(PIN_KEY, JSON.stringify({ salt: salt, hash: hash, length: pin.length }));
            } catch (e) {
                showLockError("Браузер не дал сохранить PIN-код. Проверьте, не включён ли режим инкогнито.");
                return;
            }
            pinInput.value = "";
            pinRepeat.value = "";
            openSmoothly();
        });
    }

    lockForm.addEventListener("submit", function (event) {
        event.preventDefault();
        if (lockMode === "setup") {
            saveNewPin();
        } else {
            tryUnlock();
        }
    });

    lockCancel.addEventListener("click", openSmoothly);

    // Забыли код: открыть раздел без него нельзя, можно только всё стереть
    forgotButton.addEventListener("click", function () {
        const sure = confirm(
            "Без PIN-кода открыть раздел нельзя. Можно стереть PIN-код вместе со всеми " +
            "записанными расходами и категориями и начать заново. Стереть всё?"
        );
        if (!sure) {
            return;
        }
        try {
            localStorage.removeItem(PIN_KEY);
            localStorage.removeItem(STORAGE_KEY);
        } catch (e) {}
        const fresh = load();
        data.categories = fresh.categories;
        data.months = fresh.months;
        showLock("setup");
    });

    document.getElementById("lockNowButton").addEventListener("click", function () {
        setUnlocked(false);
        window.smoothChange(function () {
            showLock("unlock");
        });
    });

    document.getElementById("changePinButton").addEventListener("click", function () {
        window.smoothChange(function () {
            showLock("setup");
        });
    });

    function start() {
        if (!window.crypto || !crypto.subtle) {
            // Без защищённого соединения (https) браузер не даёт считать отпечаток кода
            showScreen("monthsScreen");
            renderMonths();
            document.getElementById("pinUnavailable").hidden = false;
            return;
        }
        if (!readPin()) {
            showLock("setup");
        } else if (isUnlocked()) {
            openSection();
        } else {
            showLock("unlock");
        }
    }

    start();
})();
