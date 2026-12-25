/*
    КВИЗ: ТУРНИР ПО СЕТИ С ДРУЗЬЯМИ

    Как играть:
    1. Войти в аккаунт (кнопка «Войти» вверху) и придумать ник.
    2. Один человек создаёт турнир: выбирает тему и сколько вопросов.
       Сайт показывает код из 5 букв и ссылку для друзей.
    3. Друзья вводят код (или открывают ссылку) на своих телефонах и ПК.
    4. Хозяин нажимает «Начать». Все видят один и тот же вопрос
       одновременно. Верный ответ: 500 очков и ещё до 500 за скорость.
    5. В конце таблица мест. Победы попадают в «Лучшие игроки».

    Арена (arena.js): у каждого игрока своя аватарка. Пока ждём начала,
    человечки ходят по арене и сидят на трибунах. Во время вопроса на поле
    загораются зоны А, Б, В, Г: чтобы ответить, дойди до зоны и постой
    в ней. Ответ всё равно уходит в базу (quiz_answer), очки считает база.
    Кому неудобно ходить, может включить «Отвечать кнопками».

    Как это устроено:
    - Вопросы берутся из тестов сайта (tests-bank.js и свои тесты).
    - Турнир живёт в базе Supabase (функции quiz_* в файле
      supabase-quiz-tournament.sql). База сама знает правильные ответы,
      сама считает очки и сама ведёт время, поэтому у всех одинаково.
    - Страница раз в секунду спрашивает базу, что сейчас происходит
      (quiz_state), и перерисовывает экран.
*/

(function () {
    "use strict";

    const root = document.getElementById("quizRoot");
    const ROOM_KEY = "quizRoom";
    const LETTERS = "АБВГДЕЖЗ";

    let client = null;
    let me = null;          // { nick }
    let roomCode = null;    // код турнира, в котором я сейчас
    let state = null;       // последний ответ quiz_state
    let shownKey = "";      // что сейчас нарисовано: фаза и номер вопроса
    let pollTimer = null;
    let tickTimer = null;
    let deadline = 0;       // когда кончится вопрос, по часам этого устройства
    let picked = null;      // мой ответ на текущий вопрос, пока база не подтвердила
    let busy = false;
    let homeData = { leaders: null, rooms: null };
    let arena = null;       // арена с человечками (arena.js), одна на турнир
    let arenaCode = null;
    const BUTTONS_KEY = "quizButtons";

    /* ---------- Маленькие помощники ---------- */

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

    function show(nodes) {
        root.textContent = "";
        nodes.forEach(function (n) {
            if (n) {
                root.appendChild(n);
            }
        });
    }

    function change(update) {
        if (window.smoothChange) {
            window.smoothChange(update);
        } else {
            update();
        }
    }

    function plural(n, one, few, many) {
        const m10 = n % 10;
        const m100 = n % 100;
        if (m10 === 1 && m100 !== 11) {
            return one;
        }
        if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) {
            return few;
        }
        return many;
    }

    function saveRoom(code) {
        roomCode = code;
        try {
            if (code) {
                localStorage.setItem(ROOM_KEY, code);
            } else {
                localStorage.removeItem(ROOM_KEY);
            }
        } catch (e) {}
    }

    function savedRoom() {
        try {
            return localStorage.getItem(ROOM_KEY);
        } catch (e) {
            return null;
        }
    }

    // Код из ссылки: quiz.html#ABCDE
    function codeFromLink() {
        const h = decodeURIComponent((location.hash || "").slice(1)).trim().toUpperCase();
        return /^[A-Z0-9]{5}$/.test(h) ? h : null;
    }

    function link(code) {
        return location.origin + location.pathname + "#" + code;
    }

    /* ---------- Связь с базой ---------- */

    function rpc(name, args) {
        return client.rpc(name, args || {}).then(function (res) {
            if (res.error) {
                throw res.error;
            }
            return res.data || {};
        });
    }

    const ERRORS = {
        login: "Нужно войти в аккаунт.",
        nick: "Сначала придумай ник.",
        length: "Ник от 2 до 20 знаков.",
        chars: "В нике можно буквы, цифры, пробел, точку, дефис и _.",
        taken: "Такой ник уже занят. Попробуй другой.",
        notfound: "Турнира с таким кодом нет.",
        started: "Этот турнир уже начался без тебя.",
        full: "В турнире уже 16 игроков, больше нельзя.",
        host: "Начать турнир может только тот, кто его создал.",
        questions: "В теме мало вопросов для турнира.",
        limit: "Сегодня создано слишком много турниров. Попробуй завтра."
    };

    function errorText(e) {
        if (e && typeof e === "string") {
            return ERRORS[e] || "Что-то пошло не так.";
        }
        return "Нет связи с сервером. Проверь интернет и попробуй ещё раз.";
    }

    /* ---------- Вопросы для турнира ---------- */

    function topics() {
        const list = [];
        (window.TEST_BANK || []).forEach(function (t) {
            list.push({ key: t.id, name: t.name, questions: t.questions || [] });
        });
        let mine = [];
        try {
            mine = JSON.parse(localStorage.getItem("myTests")) || [];
        } catch (e) {}
        if (Array.isArray(mine)) {
            mine.forEach(function (t) {
                list.push({ key: "my", name: t.name + " (мой тест)", questions: t.questions || [] });
            });
        }
        return list.map(function (t) {
            t.questions = t.questions.filter(function (q) {
                return q && q.q && q.right && Array.isArray(q.wrong) && q.wrong.length;
            });
            return t;
        }).filter(function (t) {
            return t.questions.length >= 3;
        });
    }

    // Вопрос для базы: текст, варианты вперемешку и номер верного
    function prepare(q) {
        const options = shuffle([String(q.right)].concat(q.wrong.slice(0, 7).map(String)));
        return {
            q: String(q.q).slice(0, 600),
            options: options.map(function (o) { return o.slice(0, 300); }),
            right: options.indexOf(String(q.right))
        };
    }

    /* ---------- Экраны без турнира ---------- */

    function panel(title, text) {
        const p = el("section", "panel qz-panel");
        if (title) {
            p.appendChild(el("h2", null, title));
        }
        if (text) {
            p.appendChild(el("p", "qz-muted", text));
        }
        return p;
    }

    function showLoading(text) {
        shownKey = "loading";
        show([panel(null, text || "Загружаю…")]);
    }

    function showSignIn() {
        shownKey = "signin";
        const p = panel("Турнир с друзьями по сети", "Чтобы играть, войди в аккаунт сайта. Потом придумаешь ник, и друзья будут видеть тебя в турнире.");
        const row = el("div", "qz-actions");
        row.appendChild(btn("primary-button", "Войти", function () { window.siteAccount.open("login"); }));
        row.appendChild(btn("secondary-button", "Зарегистрироваться", function () { window.siteAccount.open("register"); }));
        p.appendChild(row);
        show([p, rules()]);
    }

    function rules() {
        const p = el("section", "panel qz-panel qz-rules");
        p.appendChild(el("h2", null, "Как играть"));
        const ol = el("ol", "qz-steps");
        [
            "Один создаёт турнир и отправляет друзьям код или ссылку.",
            "Друзья входят по коду со своих телефонов или ПК.",
            "Все собираются на арене со своими аватарками и ждут на трибунах.",
            "На экране вопрос, на поле зоны А, Б, В, Г: дойди до зоны ответа и постой в ней.",
            "За верный ответ 500 очков и ещё до 500 за скорость."
        ].forEach(function (t) { ol.appendChild(el("li", null, t)); });
        p.appendChild(ol);
        return p;
    }

    function nickForm(again) {
        shownKey = "nick";
        const p = panel(again ? "Новый ник" : "Придумай ник", "Его увидят друзья в турнире и в таблице лучших игроков.");
        const form = el("form", "qz-form");
        form.noValidate = true;
        const input = el("input");
        input.type = "text";
        input.maxLength = 20;
        input.placeholder = "Например, Барон";
        input.autocomplete = "nickname";
        input.setAttribute("aria-label", "Ник");
        input.value = again && me && me.nick ? me.nick : "";
        const err = el("p", "qz-err");
        err.hidden = true;
        const save = el("button", "primary-button", "Сохранить");
        save.type = "submit";
        form.appendChild(input);
        form.appendChild(save);
        p.appendChild(form);
        p.appendChild(err);
        if (again) {
            p.appendChild(btn("secondary-button qz-back", "Отмена", function () { change(showHome); }));
        }
        form.addEventListener("submit", function (e) {
            e.preventDefault();
            if (busy) {
                return;
            }
            busy = true;
            save.disabled = true;
            err.hidden = true;
            rpc("quiz_set_nick", { p_nick: input.value }).then(function (r) {
                if (r.error) {
                    throw r.error;
                }
                me = { nick: r.nick, uid: me && me.uid };
                busy = false;
                if (again) {
                    change(showHome);
                } else {
                    afterNick();
                }
            }).catch(function (e2) {
                err.textContent = errorText(e2);
                err.hidden = false;
            }).then(function () {
                busy = false;
                save.disabled = false;
            });
        });
        show([p]);
        input.focus();
    }

    function afterNick() {
        withAvatar(function () {
            const code = codeFromLink() || savedRoom();
            if (code) {
                joinRoom(code, true);
            } else {
                change(showHome);
            }
        });
    }

    function showHome() {
        stopPolling();
        dropArena();
        saveRoom(null);
        shownKey = "home";
        if (codeFromLink()) {
            history.replaceState(null, "", location.pathname);
        }

        const who = el("div", "qz-me");
        if (window.QuizArena) {
            const face = el("span", "qz-me-face");
            face.appendChild(window.QuizArena.avatarImage(avatarOf(me.nick), 44));
            who.appendChild(face);
        }
        who.appendChild(el("span", "qz-muted", "Твой ник"));
        who.appendChild(el("strong", null, me.nick));
        who.appendChild(btn("secondary-button small-button", "Изменить ник", function () { change(function () { nickForm(true); }); }));
        if (window.QuizArena) {
            who.appendChild(btn("secondary-button small-button", "Аватарка", function () {
                window.QuizArena.openEditor({
                    nick: me.nick,
                    onDone: function () { change(showHome); }
                });
            }));
        }

        // Создать турнир
        const make = el("section", "panel qz-panel");
        make.appendChild(el("h2", null, "Создать турнир"));
        const list = topics();
        let topic = list[0] || null;
        let count = 10;
        let secs = 15;
        if (!list.length) {
            make.appendChild(el("p", "qz-muted", "Нет тем с вопросами. Добавь тест в разделе «Карточки», вкладка тестов."));
        } else {
            make.appendChild(el("p", "qz-label", "Тема"));
            const chips = el("div", "qz-chips");
            list.forEach(function (t, i) {
                const c = btn("qz-chip", t.name, function () {
                    topic = t;
                    chips.querySelectorAll(".qz-chip").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
                    c.setAttribute("aria-pressed", "true");
                    fixCounts();
                });
                c.setAttribute("aria-pressed", i === 0 ? "true" : "false");
                chips.appendChild(c);
            });
            make.appendChild(chips);

            make.appendChild(el("p", "qz-label", "Сколько вопросов"));
            const counts = el("div", "qz-chips");
            [5, 10, 15, 20].forEach(function (n) {
                const c = btn("qz-chip", String(n), function () {
                    count = n;
                    counts.querySelectorAll(".qz-chip").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
                    c.setAttribute("aria-pressed", "true");
                });
                c.dataset.n = n;
                c.setAttribute("aria-pressed", n === count ? "true" : "false");
                counts.appendChild(c);
            });
            make.appendChild(counts);

            make.appendChild(el("p", "qz-label", "Секунд на вопрос"));
            const times = el("div", "qz-chips");
            [10, 15, 20, 30].forEach(function (n) {
                const c = btn("qz-chip", String(n), function () {
                    secs = n;
                    times.querySelectorAll(".qz-chip").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
                    c.setAttribute("aria-pressed", "true");
                });
                c.setAttribute("aria-pressed", n === secs ? "true" : "false");
                times.appendChild(c);
            });
            make.appendChild(times);

            // В теме меньше вопросов, чем выбрано: лишние кнопки гаснут
            const fixCounts = function () {
                let ok = null;
                counts.querySelectorAll(".qz-chip").forEach(function (c) {
                    const n = Number(c.dataset.n);
                    c.disabled = n > topic.questions.length && n !== 5;
                    if (!c.disabled) {
                        ok = n;
                    }
                });
                if (count > topic.questions.length && count !== 5) {
                    count = ok;
                    counts.querySelectorAll(".qz-chip").forEach(function (x) {
                        x.setAttribute("aria-pressed", Number(x.dataset.n) === count ? "true" : "false");
                    });
                }
            };
            fixCounts();

            const err = el("p", "qz-err");
            err.hidden = true;
            const go = btn("primary-button qz-big", "Создать турнир", function () {
                if (busy || !topic) {
                    return;
                }
                busy = true;
                go.disabled = true;
                err.hidden = true;
                const qs = shuffle(topic.questions).slice(0, Math.min(count, topic.questions.length)).map(prepare);
                rpc("quiz_create", { p_topic: topic.key, p_title: topic.name, p_secs: secs, p_questions: qs }).then(function (r) {
                    if (r.error) {
                        throw r.error;
                    }
                    busy = false;
                    enterRoom(r.code);
                }).catch(function (e) {
                    busy = false;
                    go.disabled = false;
                    err.textContent = errorText(e);
                    err.hidden = false;
                });
            });
            make.appendChild(go);
            make.appendChild(err);
        }

        // Войти по коду
        const join = el("section", "panel qz-panel");
        join.appendChild(el("h2", null, "Войти по коду"));
        join.appendChild(el("p", "qz-muted", "Код из 5 знаков пришлёт тот, кто создал турнир."));
        const form = el("form", "qz-form");
        form.noValidate = true;
        const input = el("input", "qz-code-input");
        input.type = "text";
        input.maxLength = 5;
        input.placeholder = "ABCDE";
        input.autocapitalize = "characters";
        input.autocomplete = "off";
        input.spellcheck = false;
        input.setAttribute("aria-label", "Код турнира");
        input.addEventListener("input", function () {
            input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
        });
        const enter = el("button", "primary-button", "Войти");
        enter.type = "submit";
        form.appendChild(input);
        form.appendChild(enter);
        const jerr = el("p", "qz-err");
        jerr.hidden = true;
        form.addEventListener("submit", function (e) {
            e.preventDefault();
            if (input.value.length !== 5) {
                jerr.textContent = "Код из 5 знаков.";
                jerr.hidden = false;
                return;
            }
            joinRoom(input.value, false, jerr);
        });
        join.appendChild(form);
        join.appendChild(jerr);

        // Незаконченные турниры, куда можно вернуться
        const back = el("div", "qz-return");
        const top = el("section", "panel qz-panel qz-leaders");
        top.appendChild(el("h2", null, "Лучшие игроки"));
        const board = el("div");
        board.appendChild(el("p", "qz-muted", "Загружаю…"));
        top.appendChild(board);

        const side = el("div", "qz-side");
        side.appendChild(join);
        side.appendChild(back);
        side.appendChild(top);

        const grid = el("div", "qz-home");
        grid.appendChild(make);
        grid.appendChild(side);
        show([who, grid]);

        rpc("quiz_my_rooms").then(function (rooms) {
            if (!Array.isArray(rooms) || !rooms.length) {
                return;
            }
            const p = el("section", "panel qz-panel");
            p.appendChild(el("h2", null, "Вернуться в турнир"));
            rooms.slice(0, 3).forEach(function (r) {
                const row = el("div", "qz-row");
                row.appendChild(el("span", null, r.title + " · " + r.code));
                row.appendChild(btn("secondary-button small-button", r.status === "lobby" ? "Открыть" : "Вернуться", function () { joinRoom(r.code, false); }));
                p.appendChild(row);
            });
            back.appendChild(p);
        }).catch(function () {});

        rpc("quiz_leaders").then(function (list2) {
            board.textContent = "";
            if (!Array.isArray(list2) || !list2.length) {
                board.appendChild(el("p", "qz-muted", "Пока пусто. Сыграйте первый турнир хотя бы вдвоём."));
                return;
            }
            const ol = el("ol", "qz-board");
            list2.forEach(function (p, i) {
                const li = el("li", p.me ? "is-me" : "");
                li.appendChild(el("span", "qz-place", String(i + 1)));
                li.appendChild(el("span", "qz-nick", p.nick));
                li.appendChild(el("span", "qz-muted", p.wins + " " + plural(p.wins, "победа", "победы", "побед") + " · " + p.games + " " + plural(p.games, "игра", "игры", "игр")));
                ol.appendChild(li);
            });
            board.appendChild(ol);
        }).catch(function () {
            board.textContent = "";
            board.appendChild(el("p", "qz-muted", "Не получилось загрузить."));
        });
    }

    /* ---------- Вход в турнир ---------- */

    function joinRoom(code, quiet, errBox) {
        if (busy) {
            return;
        }
        busy = true;
        rpc("quiz_join", { p_code: code }).then(function (r) {
            busy = false;
            if (r.error) {
                throw r.error;
            }
            enterRoom(r.code);
        }).catch(function (e) {
            busy = false;
            if (errBox) {
                errBox.textContent = errorText(e);
                errBox.hidden = false;
                return;
            }
            // Турнир по ссылке закончился или не найден: просто открываем список
            saveRoom(null);
            showHome();
            if (!quiet || e === "notfound" || e === "started") {
                toast(errorText(e));
            }
        });
    }

    function enterRoom(code) {
        saveRoom(code);
        state = null;
        picked = null;
        if (codeFromLink() !== code) {
            history.replaceState(null, "", location.pathname + "#" + code);
        }
        shownKey = "";
        showLoading("Захожу в турнир…");
        poll();
    }

    function toast(text) {
        const t = el("div", "qz-toast", text);
        t.setAttribute("role", "status");
        document.body.appendChild(t);
        setTimeout(function () { t.remove(); }, 4000);
    }

    /* ---------- Арена ---------- */

    function buttonsMode() {
        try {
            return localStorage.getItem(BUTTONS_KEY) === "1" || !window.QuizArena;
        } catch (e) {
            return !window.QuizArena;
        }
    }

    function setButtonsMode(on) {
        try {
            if (on) {
                localStorage.setItem(BUTTONS_KEY, "1");
            } else {
                localStorage.removeItem(BUTTONS_KEY);
            }
        } catch (e) {}
    }

    function dropArena() {
        if (arena) {
            arena.destroy();
        }
        arena = null;
        arenaCode = null;
    }

    function arenaNode() {
        if (!window.QuizArena || !me || !me.nick) {
            return null;
        }
        // В итогах турнир уже забыт (roomCode пустой), но арена с пьедесталом остаётся
        if (arena && (!roomCode || arenaCode === roomCode)) {
            return arena.node;
        }
        if (!roomCode) {
            return null;
        }
        if (arena) {
            dropArena();
        }
        if (!arena) {
            arena = window.QuizArena.create({
                client: client,
                code: roomCode,
                nick: me.nick,
                deadline: function () { return deadline; },
                onAnswer: function (i) { return answer(i); }
            });
            arenaCode = roomCode;
        }
        return arena.node;
    }

    function avatarOf(nick) {
        if (arena) {
            return arena.avatarOf(nick);
        }
        if (me && nick === me.nick && window.QuizArena && window.QuizArena.readAvatar()) {
            return window.QuizArena.readAvatar();
        }
        return window.QuizArena ? window.QuizArena.avatarFor(nick) : null;
    }

    // Аватарка ещё не собрана: сначала окно «Аватарка», потом дальше
    function withAvatar(then) {
        if (window.QuizArena && !window.QuizArena.readAvatar()) {
            window.QuizArena.openEditor({ nick: me.nick, first: true, onDone: then });
        } else {
            then();
        }
    }

    /* ---------- Опрос базы ---------- */

    function stopPolling() {
        clearTimeout(pollTimer);
        clearInterval(tickTimer);
        pollTimer = null;
        tickTimer = null;
    }

    function poll() {
        clearTimeout(pollTimer);
        if (!roomCode) {
            return;
        }
        const code = roomCode;
        const sent = Date.now();
        rpc("quiz_state", { p_code: code }).then(function (s) {
            if (code !== roomCode) {
                return;
            }
            if (s.error) {
                saveRoom(null);
                showHome();
                toast(s.error === "notplayer" && s.status !== "lobby" ? ERRORS.started : errorText(s.error));
                return;
            }
            // Сколько осталось до конца вопроса: от ответа базы минус половина пути
            const trip = Date.now() - sent;
            deadline = Date.now() + s.left - trip / 2;
            draw(s);
            next(s);
        }).catch(function () {
            if (code !== roomCode) {
                return;
            }
            const warn = root.querySelector(".qz-net");
            if (warn) {
                warn.hidden = false;
            }
            pollTimer = setTimeout(poll, 2500);
        });
    }

    // Когда спросить снова: в лобби реже, во время игры каждую секунду
    // и обязательно сразу после смены вопроса
    function next(s) {
        if (s.status === "closed" || s.phase === "finished") {
            return;
        }
        let wait = s.phase === "lobby" ? 2000 : 1000;
        if (s.phase !== "lobby" && s.left > 0 && s.left < wait) {
            wait = s.left + 80;
        }
        if (document.hidden) {
            wait = Math.max(wait, 4000);
        }
        pollTimer = setTimeout(poll, wait);
    }

    document.addEventListener("visibilitychange", function () {
        if (!document.hidden && roomCode) {
            poll();
        }
    });

    /* ---------- Экраны турнира ---------- */

    function draw(s) {
        const prev = state;
        state = s;
        const key = s.status === "closed" ? "closed" : s.phase + ":" + s.idx;
        if (key !== shownKey) {
            if (!prev || prev.idx !== s.idx || s.phase === "countdown") {
                picked = null;
            }
            shownKey = key;
            const build = function () {
                if (s.status === "closed") {
                    showClosed();
                } else if (s.phase === "lobby") {
                    showLobby(s);
                } else if (s.phase === "countdown") {
                    showCountdown(s);
                } else if (s.phase === "question" || s.phase === "reveal") {
                    showQuestion(s);
                } else {
                    showFinal(s);
                }
            };
            if (s.phase === "question" && prev && prev.phase === "reveal") {
                change(build);
            } else {
                build();
            }
        } else {
            update(s);
        }
        if (arena) {
            arena.update(s);
        }
    }

    function header(s, text) {
        const top = el("div", "qz-top");
        const t = el("div", "qz-title");
        t.appendChild(el("strong", null, s.title));
        t.appendChild(el("span", "qz-muted", text));
        top.appendChild(t);
        const net = el("span", "qz-net", "Нет связи, пробую снова…");
        net.hidden = true;
        top.appendChild(net);
        return top;
    }

    function playersList(s, mode) {
        const ul = el("ul", "qz-players" + (mode === "lobby" ? " is-lobby" : ""));
        s.players.forEach(function (p, i) {
            const li = el("li", p.me ? "is-me" : "");
            if (mode !== "lobby") {
                li.appendChild(el("span", "qz-place", String(i + 1)));
            }
            if (window.QuizArena) {
                const face = el("span", "qz-face");
                face.appendChild(window.QuizArena.avatarImage(avatarOf(p.nick), 28));
                li.appendChild(face);
            }
            const name = el("span", "qz-nick", p.nick);
            if (p.host) {
                name.appendChild(el("small", null, " хозяин"));
            }
            li.appendChild(name);
            if (mode === "question") {
                li.appendChild(el("span", "qz-tick" + (p.answered ? " is-on" : ""), p.answered ? "ответил" : "думает"));
            } else if (mode === "reveal") {
                const l = p.last;
                li.appendChild(el("span", "qz-gain " + (l && l.right ? "is-right" : "is-wrong"), l ? (l.right ? "+" + l.points : "0") : "нет ответа"));
                li.appendChild(el("span", "qz-score", String(p.score)));
            } else if (mode !== "lobby") {
                li.appendChild(el("span", "qz-score", String(p.score)));
            }
            ul.appendChild(li);
        });
        return ul;
    }

    function showLobby(s) {
        stopTick();
        const p = el("section", "panel qz-panel qz-lobby");
        p.appendChild(header(s, s.n + " " + plural(s.n, "вопрос", "вопроса", "вопросов") + " · " + s.secs + " с на ответ"));

        const codeBox = el("div", "qz-code");
        codeBox.appendChild(el("span", "qz-muted", "Код турнира"));
        codeBox.appendChild(el("strong", null, s.code));
        p.appendChild(codeBox);

        const share = el("div", "qz-actions");
        share.appendChild(btn("secondary-button", "Скопировать ссылку", function (e) {
            const b = e.currentTarget;
            const url = link(s.code);
            const done = function () {
                b.textContent = "Скопировано";
                setTimeout(function () { b.textContent = "Скопировать ссылку"; }, 2000);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(done, function () { prompt("Ссылка для друзей", url); });
            } else {
                prompt("Ссылка для друзей", url);
            }
        }));
        if (navigator.share) {
            share.appendChild(btn("secondary-button", "Отправить", function () {
                navigator.share({ title: "Квиз: " + s.title, text: "Заходи в турнир, код " + s.code, url: link(s.code) }).catch(function () {});
            }));
        }
        p.appendChild(share);

        p.appendChild(el("h3", "qz-sub", "Игроки"));
        const box = el("div", "qz-players-box");
        box.appendChild(playersList(s, "lobby"));
        p.appendChild(box);

        const foot = el("div", "qz-actions qz-foot");
        if (s.host) {
            const start = btn("primary-button qz-big", "Начать", function () {
                if (busy) {
                    return;
                }
                busy = true;
                start.disabled = true;
                rpc("quiz_start", { p_code: s.code }).then(function () {
                    busy = false;
                    poll();
                }).catch(function () {
                    busy = false;
                    start.disabled = false;
                    toast(errorText());
                });
            });
            start.classList.add("qz-start");
            foot.appendChild(start);
        } else {
            foot.appendChild(el("p", "qz-wait", "Ждём, когда хозяин начнёт…"));
        }
        foot.appendChild(btn("secondary-button", s.host ? "Отменить турнир" : "Выйти", leave));
        p.appendChild(foot);
        const hint = el("p", "qz-muted qz-hint");
        p.appendChild(hint);
        show([stage([arenaNode()], p, "is-lobby")]);
        update(s);
    }

    // Экран турнира: слева арена (и экран с вопросом), справа таблица
    function stage(main, side, cls) {
        const wrap = el("div", "qz-game" + (cls ? " " + cls : "") + (side ? "" : " is-wide"));
        const col = el("div", "qz-main");
        main.forEach(function (n) {
            if (n) {
                col.appendChild(n);
            }
        });
        wrap.appendChild(col);
        if (side) {
            wrap.appendChild(side);
        }
        return wrap;
    }

    function leave() {
        const code = roomCode;
        saveRoom(null);
        stopPolling();
        dropArena();
        rpc("quiz_leave", { p_code: code }).catch(function () {});
        change(showHome);
    }

    function showClosed() {
        stopTick();
        dropArena();
        saveRoom(null);
        const p = panel("Турнир отменён", "Хозяин закрыл этот турнир.");
        p.appendChild(btn("primary-button", "К турнирам", function () { change(showHome); }));
        show([p]);
    }

    function showCountdown(s) {
        const p = el("section", "panel qz-panel qz-count");
        p.appendChild(header(s, "Сейчас начнём"));
        p.appendChild(el("div", "qz-count-num", ""));
        p.appendChild(el("p", "qz-muted", buttonsMode()
            ? "Первый вопрос через пару секунд. Отвечай быстрее, чтобы получить больше очков."
            : "Выходи на поле. Чтобы ответить, дойди до зоны ответа и постой в ней, пока не заполнится круг. Чем быстрее, тем больше очков."));
        show([stage([p, arenaNode()], null, "is-count")]);
        startTick();
    }

    function showQuestion(s) {
        const reveal = s.phase === "reveal";
        const p = el("section", "panel qz-panel qz-play");
        p.appendChild(header(s, "Вопрос " + (s.idx + 1) + " из " + s.n));

        const bar = el("div", "qz-timer");
        bar.appendChild(el("span"));
        const secs = el("span", "qz-timer-num");
        p.appendChild(bar);
        p.appendChild(secs);

        p.appendChild(el("h2", "t-question qz-q", s.question.q));
        const list = el("div", "t-options qz-options");
        const walk = !buttonsMode();
        s.question.options.forEach(function (text, i) {
            const b = btn("t-option", null, function () {
                if (walk && arena) {
                    arena.goToZone(i);
                    const n2 = root.querySelector(".qz-note");
                    if (n2 && !(state && state.my) && picked === null) {
                        n2.className = "t-feedback qz-note";
                        n2.textContent = "Иду к зоне " + LETTERS.charAt(i) + ". Постой в ней, чтобы ответить.";
                    }
                } else {
                    answer(i);
                }
            });
            b.dataset.i = i;
            b.appendChild(el("span", "t-option-letter qz-zone-" + (i % 8), LETTERS.charAt(i)));
            b.appendChild(el("span", "t-option-text", text));
            list.appendChild(b);
        });
        p.appendChild(list);

        const note = el("p", "t-feedback qz-note");
        p.appendChild(note);

        if (window.QuizArena) {
            p.appendChild(btn("qz-mode", walk ? "Отвечать кнопками, без арены" : "Отвечать на арене", function () {
                setButtonsMode(walk);
                shownKey = "";
                draw(state);
            }));
        }

        const side = el("section", "panel qz-panel qz-standing");
        side.appendChild(el("h3", "qz-sub", reveal ? "Очки" : "Кто ответил"));
        const box = el("div", "qz-players-box");
        side.appendChild(box);

        if (walk) {
            // Арена большая слева, экран с вопросом и таблица справа.
            // На телефоне: вопрос, под ним арена, потом таблица
            const wrap2 = el("div", "qz-game is-play");
            const col = el("div", "qz-main");
            const an = arenaNode();
            if (an) {
                col.appendChild(an);
            }
            const right = el("div", "qz-side");
            right.appendChild(p);
            right.appendChild(side);
            wrap2.appendChild(col);
            wrap2.appendChild(right);
            show([wrap2]);
        } else {
            show([stage([p], side, "")]);
        }
        // Новый вопрос на телефоне: прокрутка к началу, чтобы был виден таймер
        if (!reveal && window.innerWidth < 768) {
            window.scrollTo(0, 0);
        }
        update(s);
        startTick();
    }

    // То, что меняется без смены экрана: кто ответил, мой выбор, очки
    function update(s) {
        const box = root.querySelector(".qz-players-box");
        if (box) {
            box.textContent = "";
            const mode = s.phase === "lobby" ? "lobby" : s.phase;
            box.appendChild(playersList(s, mode));
        }
        if (s.phase === "lobby") {
            const hint = root.querySelector(".qz-hint");
            if (hint) {
                hint.textContent = s.players.length < 2
                    ? "Пока ты один. Отправь друзьям код или ссылку."
                    : s.players.length + " " + plural(s.players.length, "игрок", "игрока", "игроков") + " в турнире.";
            }
            return;
        }
        if (s.phase !== "question" && s.phase !== "reveal") {
            return;
        }
        const chosen = s.my ? s.my.choice : picked;
        const reveal = s.phase === "reveal";
        root.querySelectorAll(".qz-options .t-option").forEach(function (b) {
            const i = Number(b.dataset.i);
            b.disabled = reveal || chosen !== null;
            b.classList.toggle("is-picked", !reveal && i === chosen);
            b.classList.toggle("is-right", reveal && i === s.right);
            b.classList.toggle("is-wrong", reveal && i === chosen && i !== s.right);
            b.classList.toggle("is-other", reveal && i !== s.right && i !== chosen);
        });
        const note = root.querySelector(".qz-note");
        if (note) {
            note.className = "t-feedback qz-note";
            if (reveal) {
                if (s.my && s.my.right) {
                    note.textContent = "Верно! +" + s.my.points + " " + plural(s.my.points, "очко", "очка", "очков");
                    note.classList.add("is-right");
                } else if (s.my) {
                    note.textContent = "Неверно. Правильный ответ: " + s.question.options[s.right];
                    note.classList.add("is-wrong");
                } else {
                    note.textContent = "Время вышло. Правильный ответ: " + s.question.options[s.right];
                    note.classList.add("is-wrong");
                }
                if (s.idx + 1 >= s.n) {
                    note.textContent += ". Сейчас итоги.";
                }
            } else if (chosen !== null) {
                const left = s.players.filter(function (p) { return !p.answered; }).length;
                note.textContent = left ? "Ответ принят. Ждём остальных." : "Ответ принят. Все ответили.";
            } else {
                note.textContent = "";
            }
        }
    }

    // Ответ: по кнопке или с арены (постоял в зоне). Возвращает ответ базы
    function answer(i) {
        const s = state;
        if (!s || s.phase !== "question" || picked !== null || (s.my && s.my.choice !== undefined && s.my.choice !== null)) {
            return Promise.resolve({ error: "again" });
        }
        picked = i;
        update(s);
        return rpc("quiz_answer", { p_code: s.code, p_idx: s.idx, p_choice: i }).then(function (r) {
            if (r.error === "late") {
                toast("Не успел: время на этот вопрос вышло.");
            }
            poll();
            return r;
        }).catch(function (e) {
            // Связь пропала: даём ответить ещё раз, пока идёт время
            if (state && state.idx === s.idx && state.phase === "question") {
                picked = null;
                update(state);
            }
            toast(buttonsMode() ? "Ответ не дошёл. Нажми ещё раз." : "Ответ не дошёл. Постой в зоне ещё раз.");
            throw e;
        });
    }

    function showFinal(s) {
        stopTick();
        saveRoom(null);
        const p = el("section", "panel qz-panel qz-final");
        p.appendChild(header(s, "Турнир окончен"));
        const first = s.players[0];
        const mine = s.players.findIndex(function (x) { return x.me; });
        const big = el("div", "qz-winner");
        if (s.players.length > 1 && first) {
            big.appendChild(el("span", "qz-muted", "Победитель"));
            big.appendChild(el("strong", null, first.nick));
            big.appendChild(el("span", "qz-muted", first.score + " " + plural(first.score, "очко", "очка", "очков")));
        } else if (first) {
            big.appendChild(el("span", "qz-muted", "Твой результат"));
            big.appendChild(el("strong", null, first.score + " " + plural(first.score, "очко", "очка", "очков")));
        }
        p.appendChild(big);
        if (mine >= 0 && s.players.length > 1) {
            const pl = s.players[mine];
            p.appendChild(el("p", "qz-mine", mine === 0
                ? "Первое место твоё! Верных ответов: " + pl.correct + " из " + s.n + "."
                : "Твоё место: " + (mine + 1) + " из " + s.players.length + ". Верных ответов: " + pl.correct + " из " + s.n + "."));
        }
        const ol = el("ol", "qz-podium");
        s.players.forEach(function (pl, i) {
            const li = el("li", (pl.me ? "is-me " : "") + (i < 3 ? "is-top" + (i + 1) : ""));
            li.appendChild(el("span", "qz-place", String(i + 1)));
            li.appendChild(el("span", "qz-nick", pl.nick));
            li.appendChild(el("span", "qz-muted", pl.correct + " из " + s.n));
            li.appendChild(el("span", "qz-score", String(pl.score)));
            ol.appendChild(li);
        });
        p.appendChild(ol);
        const row = el("div", "qz-actions");
        row.appendChild(btn("primary-button", "Новый турнир", function () { change(showHome); }));
        p.appendChild(row);
        show([stage(buttonsMode() ? [p] : [arenaNode(), p], null, "is-final")]);
    }

    /* ---------- Таймер на экране ---------- */

    function stopTick() {
        clearInterval(tickTimer);
        tickTimer = null;
    }

    function startTick() {
        stopTick();
        tick();
        tickTimer = setInterval(tick, 100);
    }

    function tick() {
        const s = state;
        if (!s) {
            return;
        }
        const left = Math.max(0, deadline - Date.now());
        if (s.phase === "countdown") {
            const n = root.querySelector(".qz-count-num");
            if (n) {
                n.textContent = String(Math.max(1, Math.ceil(left / 1000)));
            }
            return;
        }
        const fill = root.querySelector(".qz-timer span");
        const num = root.querySelector(".qz-timer-num");
        if (!fill || !num) {
            return;
        }
        if (s.phase === "question") {
            fill.style.width = Math.min(100, left / (s.secs * 1000) * 100) + "%";
            fill.parentNode.classList.toggle("is-low", left < 4000);
            num.textContent = Math.ceil(left / 1000) + " с";
        } else {
            fill.style.width = "0%";
            num.textContent = s.idx + 1 >= s.n ? "Итоги через " + Math.ceil(left / 1000) + " с" : "Следующий вопрос через " + Math.ceil(left / 1000) + " с";
        }
    }

    /* ---------- Запуск ---------- */

    let started = false;

    function begin() {
        const acc = window.siteAccount;
        if (!acc || !acc.ready()) {
            if (!started) {
                showLoading();
            }
            return;
        }
        client = acc.client();
        const user = acc.user();
        if (!user) {
            stopPolling();
            started = true;
            me = null;
            state = null;
            showSignIn();
            return;
        }
        if (started && me && me.uid === user.id) {
            return;
        }
        started = true;
        showLoading();
        rpc("quiz_me").then(function (r) {
            if (r.nick) {
                me = { nick: r.nick, uid: user.id };
                afterNick();
            } else {
                me = { uid: user.id };
                nickForm(false);
            }
        }).catch(function () {
            started = false;
            const p = panel("Нет связи", "Не получилось связаться с сервером. Проверь интернет.");
            p.appendChild(btn("primary-button", "Попробовать снова", begin));
            show([p]);
        });
    }

    window.addEventListener("accountchange", begin);
    window.addEventListener("hashchange", function () {
        const code = codeFromLink();
        if (code && me && me.nick && code !== roomCode) {
            joinRoom(code, false);
        }
    });

    begin();
    // Вход ещё грузится: account.js сообщит событием accountchange
})();
