/*
    ТЕСТЫ (вкладка «Тесты» в разделе «Карточки»)

    1. Готовые тесты: темы из tests-bank.js. Тест берёт до 40 случайных
       вопросов темы, ответы перемешаны.
    2. Мои тесты: свой вопрос, правильный ответ и неправильные.
       Можно вставить сразу много вопросов текстом.
    3. Ошибки: каждый неверный ответ запоминается. Кнопка «Ошибки»
       даёт решить только их. Верно решённая ошибка уходит из списка.

    Хранится в браузере (localStorage): myTests и testMistakes.
    Если вошёл через Google, они общие на всех устройствах.
*/

(function () {
    "use strict";

    const MY_KEY = "myTests";
    const MISTAKES_KEY = "testMistakes";
    const MAX_QUESTIONS = 40;
    const MAX_WRONG = 7;

    const root = document.getElementById("testsRoot");
    const cardsMain = document.getElementById("cardsMain");
    const testsMain = document.getElementById("testsMain");
    const tabCards = document.getElementById("modeCards");
    const tabTests = document.getElementById("modeTests");
    if (!root || !cardsMain || !testsMain) {
        return;
    }

    /* ---------- Хранение ---------- */

    function read(key, fallback) {
        try {
            const v = JSON.parse(localStorage.getItem(key));
            return v === null || v === undefined ? fallback : v;
        } catch (e) {
            return fallback;
        }
    }

    function write(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            return false;
        }
    }

    function myTests() {
        const list = read(MY_KEY, []);
        return Array.isArray(list) ? list : [];
    }

    function saveMyTests(list) {
        return write(MY_KEY, list);
    }

    function mistakes() {
        const m = read(MISTAKES_KEY, {});
        return m && typeof m === "object" && !Array.isArray(m) ? m : {};
    }

    function makeId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }

    // Номер вопроса из базы, если его забыли указать: по тексту
    function textId(text) {
        let h = 0;
        for (let i = 0; i < text.length; i++) {
            h = (h * 31 + text.charCodeAt(i)) | 0;
        }
        return "h" + (h >>> 0).toString(36);
    }

    function cleanQuestion(q) {
        if (!q || typeof q.q !== "string" || typeof q.right !== "string") {
            return null;
        }
        // why — почему верный ответ верный; wrongWhy[i] — почему wrong[i] неверный
        const reasons = Array.isArray(q.wrongWhy) ? q.wrongWhy : [];
        const pairs = (Array.isArray(q.wrong) ? q.wrong : [])
            .map(function (w, i) { return { w: w, why: reasons[i] }; })
            .filter(function (p) { return typeof p.w === "string" && p.w.trim(); })
            .slice(0, MAX_WRONG);
        if (!q.q.trim() || !q.right.trim() || !pairs.length) {
            return null;
        }
        const out = {
            id: String(q.id || textId(q.q)),
            q: q.q.trim(),
            right: q.right.trim(),
            wrong: pairs.map(function (p) { return p.w.trim(); }),
            explain: typeof q.explain === "string" ? q.explain.trim() : ""
        };
        if (typeof q.why === "string" && q.why.trim()) {
            out.why = q.why.trim();
        }
        if (pairs.some(function (p) { return typeof p.why === "string" && p.why.trim(); })) {
            out.wrongWhy = pairs.map(function (p) { return typeof p.why === "string" ? p.why.trim() : ""; });
        }
        return out;
    }

    // Источник вопросов: тема из базы или свой тест
    function sources() {
        const bank = (Array.isArray(window.TEST_BANK) ? window.TEST_BANK : []).map(function (t) {
            return {
                key: "bank:" + t.id,
                kind: "bank",
                id: t.id,
                name: t.name,
                group: t.group || "",
                description: t.description || "",
                questions: (t.questions || []).map(cleanQuestion).filter(Boolean)
            };
        });
        const mine = myTests().map(function (t) {
            return {
                key: "my:" + t.id,
                kind: "my",
                id: t.id,
                name: t.name,
                description: "",
                questions: (t.questions || []).map(cleanQuestion).filter(Boolean)
            };
        });
        return { bank: bank, mine: mine };
    }

    function findSource(key) {
        const all = sources();
        return all.bank.concat(all.mine).find(function (s) { return s.key === key; }) || null;
    }

    function mistakesOf(src) {
        const m = mistakes();
        const ids = {};
        Object.keys(m).forEach(function (k) {
            if (m[k] && m[k].src === src.key) {
                ids[m[k].qid] = true;
            }
        });
        return src.questions.filter(function (q) { return ids[q.id]; });
    }

    function recordAnswer(src, q, ok, fromMistakes) {
        const m = mistakes();
        const k = src.key + "|" + q.id;
        if (ok) {
            if (fromMistakes && m[k]) {
                delete m[k];
            }
        } else {
            m[k] = { src: src.key, qid: q.id, count: (m[k] ? m[k].count : 0) + 1, at: Date.now() };
        }
        write(MISTAKES_KEY, m);
    }

    function clearMistakesOf(srcKey) {
        const m = mistakes();
        Object.keys(m).forEach(function (k) {
            if (m[k] && m[k].src === srcKey) {
                delete m[k];
            }
        });
        write(MISTAKES_KEY, m);
    }

    /* ---------- Мелочи ---------- */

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

    function btn(cls, text, onClick) {
        const b = el("button", cls, text);
        b.type = "button";
        if (onClick) {
            b.addEventListener("click", onClick);
        }
        return b;
    }

    function shuffle(list) {
        const a = list.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const t = a[i];
            a[i] = a[j];
            a[j] = t;
        }
        return a;
    }

    function plural(n, forms) {
        const a = n % 100;
        const b = n % 10;
        if (a >= 11 && a <= 14) {
            return forms[2];
        }
        if (b === 1) {
            return forms[0];
        }
        if (b >= 2 && b <= 4) {
            return forms[1];
        }
        return forms[2];
    }

    function qCount(n) {
        return n + " " + plural(n, ["вопрос", "вопроса", "вопросов"]);
    }

    // Главный экран тестов идёт по ширине страницы, остальные — листом по центру
    function panel(wide) {
        root.textContent = "";
        const p = el("div", wide ? "t-home" : "panel t-panel");
        root.appendChild(p);
        window.scrollTo(0, 0);
        return p;
    }

    // Экраны сменяются плавно (smoothChange в nav.js)
    function go(show) {
        return function () {
            window.smoothChange(show);
        };
    }

    /* ---------- Переключатель «Карточки / Тесты» ---------- */

    function setMode(tests) {
        cardsMain.hidden = tests;
        testsMain.hidden = !tests;
        tabCards.classList.toggle("is-active", !tests);
        tabTests.classList.toggle("is-active", tests);
        tabCards.setAttribute("aria-selected", tests ? "false" : "true");
        tabTests.setAttribute("aria-selected", tests ? "true" : "false");
        if (tests) {
            showHome();
        }
    }

    tabCards.addEventListener("click", function () {
        if (location.hash === "#tests") {
            history.replaceState(null, "", location.pathname + location.search);
        }
        setMode(false);
    });
    tabTests.addEventListener("click", function () {
        if (location.hash !== "#tests") {
            history.replaceState(null, "", "#tests");
        }
        setMode(true);
    });

    /* ---------- Главный экран тестов ---------- */

    function sourceCard(src) {
        const card = el("div", "t-card");
        const head = el("div", "t-card-head");
        head.appendChild(el("h3", "t-card-title", src.name));
        head.appendChild(el("span", "t-card-count", qCount(src.questions.length)));
        card.appendChild(head);
        const errs = mistakesOf(src).length;
        const row = el("div", "t-card-actions");
        const start = btn("primary-button", "Начать", go(function () { showStart(src.key); }));
        start.disabled = !src.questions.length;
        row.appendChild(start);
        if (errs) {
            const fix = btn("secondary-button", "Ошибки ", go(function () { startRun(src.key, true); }));
            fix.appendChild(el("span", "stamp", errs));
            row.appendChild(fix);
        }
        if (src.kind === "my") {
            row.appendChild(btn("secondary-button", "Изменить", go(function () { showEditor(src.id); })));
        }
        card.appendChild(row);
        return card;
    }

    function showHome() {
        const p = panel(true);
        const all = sources();

        const bankHead = el("div", "section-head");
        bankHead.appendChild(el("h2", "", "Готовые тесты"));
        p.appendChild(bankHead);
        const bankGrid = el("div", "t-grid");
        all.bank.filter(function (s) { return !s.group; }).forEach(function (s) { bankGrid.appendChild(sourceCard(s)); });
        if (!all.bank.length) {
            bankGrid.appendChild(el("p", "empty-message", "Тем пока нет"));
        }
        p.appendChild(bankGrid);

        // Разделы из нескольких тем, например «Магистратура»: английский и ТГО
        const groups = [];
        all.bank.forEach(function (s) {
            if (s.group && groups.indexOf(s.group) === -1) {
                groups.push(s.group);
            }
        });
        groups.forEach(function (g) {
            const box = el("section", "t-group");
            box.appendChild(el("h2", "", g));
            const grid = el("div", "t-grid");
            all.bank.filter(function (s) { return s.group === g; }).forEach(function (s) { grid.appendChild(sourceCard(s)); });
            box.appendChild(grid);
            p.appendChild(box);
        });

        const mineHead = el("div", "section-head");
        mineHead.appendChild(el("h2", "", "Мои тесты"));
        mineHead.appendChild(btn("secondary-button small-button", "Создать тест", go(function () { showEditor(null); })));
        p.appendChild(mineHead);
        const mineGrid = el("div", "t-grid");
        all.mine.forEach(function (s) { mineGrid.appendChild(sourceCard(s)); });
        if (!all.mine.length) {
            mineGrid.appendChild(el("p", "empty-message", "Своих тестов пока нет"));
        }
        p.appendChild(mineGrid);
    }

    /* ---------- Перед началом: сколько вопросов ---------- */

    function showStart(key) {
        const src = findSource(key);
        if (!src || !src.questions.length) {
            showHome();
            return;
        }
        const p = panel();
        p.appendChild(btn("secondary-button small-button t-back", "К тестам", go(showHome)));
        p.appendChild(el("h2", "", src.name));
        p.appendChild(el("p", "t-ask", "Сколько вопросов?"));
        const max = Math.min(MAX_QUESTIONS, src.questions.length);
        const options = [10, 20, 30, 40].filter(function (n) { return n < max; }).concat([max]);
        const row = el("div", "t-count-row");
        options.forEach(function (n) {
            row.appendChild(btn(n === max ? "primary-button" : "secondary-button", n === max && n === src.questions.length && n < MAX_QUESTIONS ? "Все " + n : String(n), go(function () {
                startRun(key, false, n);
            })));
        });
        p.appendChild(row);
    }

    /* ---------- Прохождение ---------- */

    let run = null;

    function startRun(key, fromMistakes, count) {
        const src = findSource(key);
        if (!src) {
            showHome();
            return;
        }
        const pool = fromMistakes ? mistakesOf(src) : src.questions;
        if (!pool.length) {
            showHome();
            return;
        }
        const picked = shuffle(pool).slice(0, Math.min(count || MAX_QUESTIONS, MAX_QUESTIONS));
        run = {
            src: src,
            fromMistakes: !!fromMistakes,
            items: picked.map(function (q) {
                return { q: q, options: shuffle([q.right].concat(q.wrong)), chosen: null };
            }),
            index: 0
        };
        showQuestion();
    }

    // slide: следующий вопрос въезжает сбоку, нажимать можно сразу
    function showQuestion(slide) {
        const item = run.items[run.index];
        const p = panel();
        const top = el("div", "t-run-top");
        top.appendChild(btn("secondary-button small-button", "Закончить", go(function () {
            if (run.items.some(function (x) { return x.chosen !== null; })) {
                showResult();
            } else {
                showHome();
            }
        })));
        top.appendChild(el("span", "t-run-name", run.src.name + (run.fromMistakes ? ": ошибки" : "")));
        top.appendChild(el("span", "t-run-step", (run.index + 1) + " / " + run.items.length));
        p.appendChild(top);

        const bar = el("div", "t-progress");
        const fill = el("span");
        fill.style.width = Math.round(run.index / run.items.length * 100) + "%";
        bar.appendChild(fill);
        p.appendChild(bar);

        p.appendChild(el("h2", "t-question", item.q.q));
        const list = el("div", "t-options");
        const feedback = el("p", "t-feedback");
        feedback.hidden = true;
        const next = btn("primary-button t-next", run.index + 1 < run.items.length ? "Дальше" : "Результат", function () {
            run.index += 1;
            if (run.index < run.items.length) {
                showQuestion(true);
            } else {
                window.smoothChange(showResult);
            }
        });
        next.hidden = true;

        item.options.forEach(function (text, i) {
            const b = btn("t-option", null, function () {
                if (item.chosen !== null) {
                    return;
                }
                item.chosen = text;
                const ok = text === item.q.right;
                recordAnswer(run.src, item.q, ok, run.fromMistakes);
                // Режим обучения: под каждым ответом сразу видно, почему он верный или неверный
                const why = {};
                (item.q.wrong || []).forEach(function (w, i) {
                    if (item.q.wrongWhy && item.q.wrongWhy[i]) {
                        why[w] = item.q.wrongWhy[i];
                    }
                });
                list.querySelectorAll(".t-option").forEach(function (o) {
                    o.disabled = true;
                    const isRight = o.dataset.value === item.q.right;
                    if (isRight) {
                        o.classList.add("is-right");
                    } else if (o.dataset.value === text) {
                        o.classList.add("is-wrong");
                    } else {
                        o.classList.add("is-other");
                    }
                    const reason = isRight ? item.q.why : why[o.dataset.value];
                    if (reason) {
                        const r = el("span", "t-why " + (isRight ? "is-right" : "is-wrong"));
                        r.appendChild(el("b", "", isRight ? "Почему верно: " : "Почему неверно: "));
                        r.appendChild(document.createTextNode(reason));
                        o.querySelector(".t-option-text").appendChild(r);
                    }
                });
                feedback.textContent = (ok ? "Верно." : "Неверно. Правильный ответ: " + item.q.right + ".") + (item.q.explain ? " " + item.q.explain : "");
                feedback.className = "t-feedback " + (ok ? "is-right" : "is-wrong");
                feedback.hidden = false;
                next.hidden = false;
                next.focus();
            });
            b.dataset.value = text;
            b.appendChild(el("span", "t-option-letter", "АБВГДЕЖЗ".charAt(i)));
            b.appendChild(el("span", "t-option-text", text));
            list.appendChild(b);
        });
        p.appendChild(list);
        p.appendChild(feedback);
        p.appendChild(next);

        if (slide === true && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            [p.querySelector(".t-question"), list].forEach(function (part, i) {
                part.animate([
                    { transform: "translateX(" + (34 + i * 16) + "px)", opacity: 0 },
                    { transform: "none", opacity: 1 }
                ], { duration: 320 + i * 60, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
            });
        }
    }

    function showResult() {
        const done = run.items.filter(function (x) { return x.chosen !== null; });
        const right = done.filter(function (x) { return x.chosen === x.q.right; });
        const wrong = done.filter(function (x) { return x.chosen !== x.q.right; });
        const pct = done.length ? Math.round(right.length / done.length * 100) : 0;
        const p = panel();
        p.appendChild(el("h2", "", run.src.name + (run.fromMistakes ? ": ошибки" : "")));
        const score = el("div", "t-score");
        score.appendChild(el("span", "t-score-big", right.length + " из " + done.length));
        score.appendChild(el("span", "t-score-pct", pct + "% верно"));
        p.appendChild(score);

        if (wrong.length) {
            p.appendChild(el("h3", "t-subtitle", "Где ошибся"));
            const list = el("ol", "t-mistakes");
            wrong.forEach(function (x) {
                const li = el("li");
                li.appendChild(el("div", "t-mistake-q", x.q.q));
                li.appendChild(el("div", "t-mistake-bad", "Твой ответ: " + x.chosen));
                li.appendChild(el("div", "t-mistake-good", "Правильно: " + x.q.right));
                list.appendChild(li);
            });
            p.appendChild(list);
        } else if (done.length) {
            p.appendChild(el("p", "t-ask", "Без ошибок"));
        }

        const src = findSource(run.src.key);
        const left = src ? mistakesOf(src).length : 0;
        const row = el("div", "t-card-actions");
        if (left) {
            row.appendChild(btn("primary-button", "Решить ошибки (" + left + ")", go(function () { startRun(run.src.key, true); })));
        }
        if (!run.fromMistakes) {
            row.appendChild(btn("secondary-button", "Пройти ещё раз", function () { showStart(run.src.key); }));
        }
        row.appendChild(btn("secondary-button", "К тестам", go(showHome)));
        p.appendChild(row);
    }

    /* ---------- Свой тест: редактор ---------- */

    // Много вопросов текстом: вопрос, потом строки «+ правильный» и «- неправильный»,
    // между вопросами пустая строка
    function parseBulk(text) {
        const out = [];
        const blocks = text.replace(/\r/g, "").split(/\n\s*\n/);
        let skipped = 0;
        blocks.forEach(function (block) {
            const lines = block.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
            if (!lines.length) {
                return;
            }
            let q = [];
            let right = "";
            const wrong = [];
            lines.forEach(function (l) {
                if (/^\+/.test(l)) {
                    right = right || l.replace(/^\+\s*/, "");
                } else if (/^-/.test(l)) {
                    wrong.push(l.replace(/^-\s*/, ""));
                } else if (!right && !wrong.length) {
                    q.push(l);
                }
            });
            const item = cleanQuestion({ id: makeId(), q: q.join(" "), right: right, wrong: wrong });
            if (item) {
                out.push(item);
            } else {
                skipped += 1;
            }
        });
        return { questions: out, skipped: skipped };
    }

    function showEditor(testId) {
        const list = myTests();
        let test = testId ? list.find(function (t) { return t.id === testId; }) : null;
        const isNew = !test;
        if (!test) {
            test = { id: makeId(), name: "", questions: [] };
        }
        let editingQ = null;

        const p = panel();
        p.appendChild(btn("secondary-button small-button t-back", "К тестам", go(showHome)));
        p.appendChild(el("h2", "", isNew ? "Новый тест" : "Изменить тест"));

        const nameGroup = el("div", "t-field");
        const nameLabel = el("label", null, "Название теста");
        nameLabel.htmlFor = "tName";
        const name = el("input");
        name.id = "tName";
        name.type = "text";
        name.maxLength = 80;
        name.placeholder = "Пожарная тактика, билеты 1–10";
        name.value = test.name;
        nameGroup.appendChild(nameLabel);
        nameGroup.appendChild(name);
        p.appendChild(nameGroup);

        const msg = el("p", "t-msg");
        msg.hidden = true;

        function say(text, bad) {
            msg.textContent = text;
            msg.className = "t-msg" + (bad ? " is-bad" : "");
            msg.hidden = !text;
        }

        function persist() {
            test.name = name.value.trim().slice(0, 80) || "Без названия";
            const all = myTests();
            const i = all.findIndex(function (t) { return t.id === test.id; });
            if (i === -1) {
                all.push(test);
            } else {
                all[i] = test;
            }
            if (!saveMyTests(all)) {
                say("Память браузера заполнена, тест не сохранился.", true);
                return false;
            }
            return true;
        }

        name.addEventListener("change", function () {
            if (test.questions.length) {
                persist();
            }
        });

        // Форма одного вопроса
        const form = el("div", "t-qform");
        form.appendChild(el("h3", "t-subtitle", "Вопрос"));
        const qText = el("textarea");
        qText.placeholder = "Текст вопроса";
        qText.maxLength = 1000;
        form.appendChild(qText);
        const rightLabel = el("label", "t-small-label", "Правильный ответ");
        form.appendChild(rightLabel);
        const right = el("input", "t-right-input");
        right.type = "text";
        right.maxLength = 300;
        right.placeholder = "Правильный ответ";
        form.appendChild(right);
        form.appendChild(el("label", "t-small-label", "Неправильные ответы"));
        const wrongBox = el("div", "t-wrong-box");
        form.appendChild(wrongBox);

        function addWrongField(value) {
            if (wrongBox.children.length >= MAX_WRONG) {
                return;
            }
            const w = el("input", "t-wrong-input");
            w.type = "text";
            w.maxLength = 300;
            w.placeholder = "Неправильный ответ " + (wrongBox.children.length + 1);
            w.value = value || "";
            wrongBox.appendChild(w);
            addWrong.hidden = wrongBox.children.length >= MAX_WRONG;
        }

        const addWrong = btn("secondary-button small-button", "+ ещё неправильный", function () { addWrongField(""); });
        form.appendChild(addWrong);

        const formRow = el("div", "t-card-actions");
        const saveQ = btn("primary-button", "Добавить вопрос", function () {
            const wrong = Array.prototype.map.call(wrongBox.querySelectorAll("input"), function (i) { return i.value; });
            const item = cleanQuestion({ id: editingQ || makeId(), q: qText.value, right: right.value, wrong: wrong });
            if (!item) {
                say("Нужны вопрос, правильный ответ и хотя бы один неправильный.", true);
                return;
            }
            if (wrong.map(function (w) { return w.trim(); }).indexOf(item.right) !== -1) {
                say("Неправильный ответ совпадает с правильным.", true);
                return;
            }
            if (editingQ) {
                const i = test.questions.findIndex(function (x) { return x.id === editingQ; });
                test.questions[i] = item;
            } else {
                test.questions.push(item);
            }
            if (!persist()) {
                return;
            }
            say(editingQ ? "Вопрос изменён." : "Вопрос добавлен. Всего: " + test.questions.length + ".", false);
            resetForm();
            renderList();
            qText.focus();
        });
        const cancelQ = btn("secondary-button", "Отмена", function () { resetForm(); say("", false); });
        cancelQ.hidden = true;
        formRow.appendChild(saveQ);
        formRow.appendChild(cancelQ);
        form.appendChild(formRow);
        p.appendChild(form);
        p.appendChild(msg);

        function resetForm() {
            editingQ = null;
            qText.value = "";
            right.value = "";
            wrongBox.textContent = "";
            addWrongField("");
            addWrongField("");
            addWrongField("");
            saveQ.textContent = "Добавить вопрос";
            cancelQ.hidden = true;
        }

        function editQuestion(q) {
            editingQ = q.id;
            qText.value = q.q;
            right.value = q.right;
            wrongBox.textContent = "";
            q.wrong.forEach(function (w) { addWrongField(w); });
            saveQ.textContent = "Сохранить вопрос";
            cancelQ.hidden = false;
            form.scrollIntoView({ behavior: "smooth", block: "start" });
            qText.focus();
        }

        // Много вопросов сразу
        const bulk = el("details", "t-bulk");
        bulk.appendChild(el("summary", null, "Вставить много вопросов текстом"));
        const bulkText = el("textarea", "t-bulk-text");
        bulkText.placeholder = "Текст вопроса?\n+ правильный ответ\n- неправильный ответ\n- неправильный ответ\n\nСледующий вопрос?\n+ ...\n- ...";
        bulk.appendChild(bulkText);
        bulk.appendChild(btn("secondary-button", "Добавить из текста", function () {
            const r = parseBulk(bulkText.value);
            if (!r.questions.length) {
                say("Не нашёл ни одного вопроса. Проверь, что у каждого есть строка с «+» и хотя бы одна с «-».", true);
                return;
            }
            test.questions = test.questions.concat(r.questions);
            if (!persist()) {
                return;
            }
            bulkText.value = "";
            say("Добавлено " + qCount(r.questions.length) + "." + (r.skipped ? " Пропущено без ответов: " + r.skipped + "." : ""), false);
            renderList();
        }));
        p.appendChild(bulk);

        // Список вопросов теста
        const listHead = el("h3", "t-subtitle");
        p.appendChild(listHead);
        const qList = el("ol", "t-qlist");
        p.appendChild(qList);

        function renderList() {
            listHead.textContent = test.questions.length ? "Вопросы теста: " + test.questions.length : "В тесте пока нет вопросов";
            qList.textContent = "";
            test.questions.forEach(function (q) {
                const li = el("li", "t-qitem");
                const body = el("div", "t-qitem-body");
                body.appendChild(el("div", "t-mistake-q", q.q));
                body.appendChild(el("div", "t-mistake-good", "✓ " + q.right));
                body.appendChild(el("div", "t-mistake-bad", "✗ " + q.wrong.join(" · ")));
                li.appendChild(body);
                const acts = el("div", "t-qitem-actions");
                acts.appendChild(btn("secondary-button small-button", "Изменить", function () { editQuestion(q); }));
                acts.appendChild(btn("danger-button small-button", "Удалить", function () {
                    if (!window.confirm("Удалить этот вопрос?")) {
                        return;
                    }
                    test.questions = test.questions.filter(function (x) { return x.id !== q.id; });
                    persist();
                    renderList();
                }));
                li.appendChild(acts);
                qList.appendChild(li);
            });
            del.hidden = !myTests().some(function (t) { return t.id === test.id; });
        }

        const bottom = el("div", "t-card-actions t-editor-bottom");
        bottom.appendChild(btn("primary-button", "Готово", function () {
            if (test.questions.length || name.value.trim()) {
                persist();
            }
            showHome();
        }));
        const del = btn("danger-button", "Удалить тест", function () {
            if (!window.confirm("Удалить тест «" + (test.name || "Без названия") + "» со всеми вопросами?")) {
                return;
            }
            saveMyTests(myTests().filter(function (t) { return t.id !== test.id; }));
            clearMistakesOf("my:" + test.id);
            showHome();
        });
        bottom.appendChild(del);
        p.appendChild(bottom);

        resetForm();
        renderList();
        if (isNew) {
            name.focus();
        }
    }

    /* ---------- Запуск ---------- */

    setMode(location.hash === "#tests");
})();
