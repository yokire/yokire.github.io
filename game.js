/*
    ИГРА: ДОРОГА ТОКАЙДО

    Путник идёт по старой дороге из Эдо в Киото. На каждой станции лежит
    гравюра, от которой осталась одна чёрная доска с линиями. Шесть слов —
    шесть красок: выучил слово, краска легла на бумагу. Все шесть на месте,
    на листе печать, гравюра оживает, и можно идти дальше.

    Слова помнит система FSRS-7 (srs.js). Когда слово пора повторить,
    его краска на гравюре бледнеет. Вспомнил — снова яркая.

    Свои колоды играют так же: у колоды своя гравюра, и она печатается
    вместе со словами.

    Что где:
      1. Помощники          6. Задания
      2. Записи             7. Итог и дорога до следующей станции
      3. Слова и краски     8. Карута: успей взять карточку
      4. Звук и голос       9. Пары: найди половинки
      5. Главный экран     10. Запуск

    Станции и слова лежат в road.js, печать гравюр в print.js, вид в game.css.
*/

(function () {
    "use strict";

    const root = document.getElementById("gameRoot");
    if (!root) {
        return;
    }

    const STATIONS = window.ROAD.stations;
    const LAST = STATIONS.length - 1;
    const KEY = "roadGame";            // записи игры, общие на всех устройствах
    const SOUND_KEY = "gameSound";     // звук, свой на каждом устройстве
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const touch = window.matchMedia("(pointer: coarse)");
    const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";


    /* =====================================================
       1. ПОМОЩНИКИ
       ===================================================== */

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
        b.addEventListener("click", onClick);
        return b;
    }

    const ICONS = {
        close: "M6 6l12 12M18 6L6 18",
        say: "M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11",
        mute: "M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4",
        next: "M9 6l6 6-6 6",
        back: "M15 6l-6 6 6 6",
        hint: "M9 18h6M10 21h4M8.5 15c-1.7-1.2-2.5-3-2.5-5a6 6 0 0 1 12 0c0 2-.8 3.8-2.5 5z"
    };

    function icon(name) {
        const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        s.setAttribute("viewBox", "0 0 24 24");
        s.setAttribute("aria-hidden", "true");
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", ICONS[name]);
        s.appendChild(p);
        return s;
    }

    function iconBtn(cls, name, label, onClick) {
        const b = btn(cls, null, onClick);
        b.setAttribute("aria-label", label);
        b.title = label;
        b.appendChild(icon(name));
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

    function pick(list) {
        return list[Math.floor(Math.random() * list.length)];
    }

    function clamp(x, a, b) {
        return Math.min(Math.max(x, a), b);
    }

    function plural(n, one, few, many) {
        const a = n % 100;
        const b = n % 10;
        if (a > 10 && a < 15) {
            return many;
        }
        return b === 1 ? one : b > 1 && b < 5 ? few : many;
    }

    function wait(ms) {
        return new Promise(function (done) { setTimeout(done, calm.matches ? Math.min(ms, 60) : ms); });
    }

    function move(node, frames, options) {
        if (calm.matches || !node.animate) {
            return Promise.resolve();
        }
        const a = node.animate(frames, Object.assign({ duration: 320, easing: EASE }, options));
        return a.finished.catch(function () {});
    }

    function change(update) {
        return window.smoothChange(update);
    }

    const two = window.Prints.two;

    /*
        Открыли стол или гравюру: страница под ними замирает, а кнопка «назад»
        на телефоне закрывает их и не уводит с сайта.
    */
    let stepped = false;

    function cover(on) {
        document.body.classList.toggle("is-playing", on);
        Array.prototype.forEach.call(document.body.children, function (x) {
            if (!x.matches(".play, .print-view, script")) {
                x.inert = on;
            }
        });
        if (window.artWeather) {
            window.artWeather.pause(on);
        }
        if (on && !stepped) {
            stepped = true;
            history.pushState({ game: true }, "");
        } else if (!on && stepped) {
            stepped = false;
            history.back();
        }
    }

    window.addEventListener("popstate", function () {
        if (!stepped) {
            return;
        }
        stepped = false;
        if (viewer) {
            closePrint();
        } else if (document.querySelector(".play")) {
            stopPlay();
        }
    });


    /* =====================================================
       2. ЗАПИСИ

       at    — станция, на которой путник сейчас
       mem   — память каждого слова дороги: [s, f, d, t, когда повторить]
       done  — когда напечатана гравюра
       days  — дни, в которые играли
       src   — что учим: "road" или номер своей колоды
       ===================================================== */

    function read(key) {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch (e) {
            return null;
        }
    }

    const state = Object.assign({ v: 1, at: 0, mem: {}, done: {}, days: [], src: "road" }, read(KEY));
    let seen = localStorage.getItem(KEY);      // запись, которую мы видели последней

    function save() {
        if (localStorage.getItem(KEY) !== seen) {
            merge(read(KEY));
        }
        try {
            seen = JSON.stringify(state);
            localStorage.setItem(KEY, seen);
        } catch (e) {}
    }

    // Игра открыта ещё в одном окне: берём оттуда всё, что новее
    function merge(other) {
        if (!other || !other.mem) {
            return;
        }
        Object.keys(other.mem).forEach(function (w) {
            if (!state.mem[w] || other.mem[w][3] > state.mem[w][3]) {
                state.mem[w] = other.mem[w];
            }
        });
        state.done = Object.assign({}, other.done, state.done);
        state.at = Math.max(state.at, Number(other.at) || 0);
        state.days = state.days.concat((other.days || []).filter(function (d) { return state.days.indexOf(d) === -1; })).sort();
    }

    window.addEventListener("storage", function (e) {
        if (e.key === KEY) {
            merge(read(KEY));
            seen = localStorage.getItem(KEY);
            if (!document.querySelector(".play, .print-view") && !document.getElementById("gameMain").hidden) {
                showHome();
            }
        }
    });

    function today() {
        const d = new Date(Date.now() - 4 * 60 * 60 * 1000);
        return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
    }

    function markDay() {
        if (state.days.indexOf(today()) === -1) {
            state.days.push(today());
        }
    }


    /* =====================================================
       3. СЛОВА И КРАСКИ
       ===================================================== */

    const CLEAR = window.ROAD.clear.split("|");

    // Слова, похожие друг на друга: у каждого номера групп, где оно есть
    const groups = {};
    window.ROAD.near.forEach(function (line, i) {
        line.split("|").forEach(function (w) {
            (groups[w] = groups[w] || []).push(i);
        });
    });

    // Глагол, признак или предмет: подсовываем похожее, чтобы не угадать по форме
    function shape(mean) {
        const first = mean.split(/[,;(]/)[0].trim().split(" ")[0];
        return /(ть|ти|чь)(ся)?$/.test(first) ? "делать" : /(ый|ий|ой|ая|ое)$/.test(first) ? "какой" : "что";
    }

    const roadWords = [];
    STATIONS.forEach(function (s, n) {
        s.words.forEach(function (w, k) {
            roadWords.push({
                road: true, id: w[0], word: w[0], mean: w[1], print: n, slot: k,
                x: w[2], y: w[3], wide: w[4], pic: "art/road/w/" + two(n) + "-" + k + ".webp",
                clear: CLEAR.indexOf(w[0]) !== -1, english: true, shape: shape(w[1])
            });
        });
    });

    function memory(w) {
        if (w.road) {
            const m = state.mem[w.id];
            return m ? { s: m[0], f: m[1], d: m[2], t: m[3] } : null;
        }
        return window.cardMemory(w.card);
    }

    function dueAt(w) {
        return w.road ? (state.mem[w.id] ? state.mem[w.id][4] : Infinity) : (w.card.reviews ? Number(w.card.due) || 0 : Infinity);
    }

    function known(w) {
        return w.road ? !!state.mem[w.id] : Number(w.card.reviews) > 0;
    }

    function isDue(w) {
        return known(w) && dueAt(w) <= Date.now();
    }

    // Записать ответ. Оценки: 1 забыл, 2 с трудом, 3 вспомнил, 4 знал и так
    function learn(w, grade) {
        if (w.road) {
            const m = window.SRS.review(memory(w), grade);
            const r = function (x) { return Math.round(x * 10000) / 10000; };
            state.mem[w.id] = [r(m.s), r(m.f), r(m.d), m.t, window.SRS.due(m)];
        } else {
            window.cardRate(w.card, grade);
        }
        markDay();
        save();
    }

    /* ---------- Слова из своей колоды ---------- */

    function latin(text) {
        return /[a-z]/i.test(text) && !/[а-яё]/i.test(text);
    }

    function deckWords(deck) {
        return deck.cards.map(function (card) {
            const front = (card.front || "").trim();
            const back = (card.back || "").trim();
            const pic = window.cardPicture(card.frontImage) || window.cardPicture(card.backImage);
            const parts = back.split(/\s+[—–]\s+/);
            let word = back;
            let mean = front;
            if (parts.length === 2 && latin(parts[0]) && !latin(front)) {
                // Картинка, а на обороте «слово — перевод»
                word = parts[0];
                mean = parts[1];
            } else if (latin(front) && !latin(back)) {
                word = front;
                mean = back;
            }
            return {
                card: card, deck: deck, id: card.id, word: word, mean: mean, pic: pic,
                clear: !!pic, english: latin(word), shape: shape(mean)
            };
        }).filter(function (w) { return w.word && (w.mean || w.pic); });
    }

    // Что сейчас учим: дорога или своя колода
    function source() {
        const deck = state.src === "road" ? null : window.cardDecks().find(function (d) { return d.id === state.src; });
        return deck ? { deck: deck, words: deckWords(deck), print: deckPrint(deck) } : { words: roadWords, print: Math.min(state.at, LAST) };
    }

    // У колоды своя гравюра, всегда одна и та же
    function deckPrint(deck) {
        let hash = 5;
        for (let i = 0; i < deck.id.length; i++) {
            hash = (hash * 33 + deck.id.charCodeAt(i)) % 100003;
        }
        return hash % STATIONS.length;
    }

    /* ---------- Насколько яркая краска ---------- */

    function bright(w) {
        if (!known(w)) {
            return 0;
        }
        if (!isDue(w)) {
            return 1;
        }
        return clamp(0.62 - (0.9 - window.SRS.recall(memory(w))) * 1.1, 0.24, 0.62);
    }

    function roadInks(n) {
        return roadWords.slice(n * 6, n * 6 + 6).map(bright);
    }

    // Краски колоды ложатся по порядку: выучена шестая часть — легла первая
    function deckInks(words) {
        const ready = words.filter(known);
        const part = words.length ? ready.length / words.length * 6 : 0;
        const fresh = ready.length ? ready.filter(function (w) { return !isDue(w); }).length / ready.length : 1;
        return [0, 1, 2, 3, 4, 5].map(function (k) {
            return clamp(part - k, 0, 1) * (0.4 + fresh * 0.6);
        });
    }

    window.deckInks = function (deck) {
        return { print: deckPrint(deck), inks: deckInks(deckWords(deck)) };
    };

    // Холст под размер, в котором его видно на экране
    function fit(canvas) {
        const r = canvas.getBoundingClientRect();
        const k = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(2, Math.round(canvas.offsetWidth * k || r.width * k));
        const h = Math.max(2, Math.round(canvas.offsetHeight * k || r.height * k));
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        return canvas;
    }


    /* =====================================================
       4. ЗВУК И ГОЛОС. Всё рисуется на месте, без файлов
       ===================================================== */

    let soundOn = localStorage.getItem(SOUND_KEY) !== "off";
    let audio = null;

    function tone(from, to, long, loud, type, delay) {
        const t = audio.currentTime + (delay || 0);
        const o = audio.createOscillator();
        const g = audio.createGain();
        o.type = type || "sine";
        o.frequency.setValueAtTime(from, t);
        o.frequency.exponentialRampToValueAtTime(to, t + long);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(loud, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + long);
        o.connect(g).connect(audio.destination);
        o.start(t);
        o.stop(t + long + 0.02);
    }

    function rustle(long, loud, low, delay) {
        const t = audio.currentTime + (delay || 0);
        const size = Math.floor(audio.sampleRate * long);
        const b = audio.createBuffer(1, size, audio.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < size; i++) {
            d[i] = (Math.random() * 2 - 1) * Math.sin(i / size * Math.PI);
        }
        const s = audio.createBufferSource();
        s.buffer = b;
        const f = audio.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = low;
        f.Q.value = 0.7;
        const g = audio.createGain();
        g.gain.value = loud;
        s.connect(f).connect(g).connect(audio.destination);
        s.start(t);
    }

    // Струна кото: короткий щипок с призвуком
    function pluck(note, delay) {
        tone(note, note * 0.998, 0.9, 0.13, "triangle", delay);
        tone(note * 2, note * 1.996, 0.35, 0.05, "sine", delay);
    }

    const SOUNDS = {
        tap: function () { tone(760, 520, 0.05, 0.08, "triangle"); },
        // Деревянные бруски, которыми в театре объявляют начало
        right: function () { tone(1180, 1120, 0.09, 0.2, "triangle"); tone(1760, 1700, 0.12, 0.13, "triangle", 0.075); },
        wrong: function () { tone(150, 62, 0.26, 0.26, "sine"); },
        press: function () { rustle(0.55, 0.16, 900); rustle(0.4, 0.1, 1500, 0.3); },
        paper: function () { rustle(0.22, 0.12, 2400); },
        step: function () { tone(330, 240, 0.045, 0.05, "triangle"); },
        stamp: function () { tone(120, 48, 0.4, 0.4, "sine"); tone(900, 500, 0.04, 0.12, "triangle"); },
        done: function () { [293.7, 392, 440, 587.3, 659.3, 880].forEach(function (n, i) { pluck(n, 0.12 + i * 0.13); }); },
        flower: function () { [587.3, 784, 880].forEach(function (n, i) { pluck(n, i * 0.08); }); }
    };

    function sound(name) {
        if (!soundOn) {
            return;
        }
        try {
            audio = audio || new (window.AudioContext || window.webkitAudioContext)();
            if (audio.state === "suspended") {
                audio.resume();
            }
            SOUNDS[name]();
        } catch (e) {}
    }

    /* ---------- Голос произносит английское слово ---------- */

    let voice = null;
    let mute = !window.speechSynthesis;      // точно известно, что английского голоса нет

    function findVoice() {
        const every = speechSynthesis.getVoices();
        const all = every.filter(function (v) { return /^en/i.test(v.lang); });
        voice = all.find(function (v) { return /en.US/i.test(v.lang) && /google|natural|samantha|aria|jenny/i.test(v.name); }) ||
            all.find(function (v) { return /en.US/i.test(v.lang); }) || all[0] || null;
        // Некоторые телефоны не говорят, какие голоса у них есть, а произнести могут
        mute = every.length > 0 && !voice;
    }

    if (window.speechSynthesis) {
        findVoice();
        speechSynthesis.addEventListener && speechSynthesis.addEventListener("voiceschanged", findVoice);
    }

    function canSpeak(w) {
        return !mute && w.english && w.word.length < 60;
    }

    // force: нажали на динамик, значит, говорим даже при выключенном звуке
    function say(w, force) {
        if (!canSpeak(w) || (!soundOn && !force)) {
            return;
        }
        if (speechSynthesis.speaking || speechSynthesis.pending) {
            speechSynthesis.cancel();
        }
        const u = new SpeechSynthesisUtterance(w.word);
        if (voice) {
            u.voice = voice;
        }
        u.lang = voice ? voice.lang : "en-US";
        u.rate = 0.9;
        speechSynthesis.speak(u);
    }

    function sayBtn(w, cls) {
        return iconBtn(cls || "say-btn", "say", "Послушать", function () { say(w, true); });
    }

    function soundBtn() {
        const b = iconBtn("play-icon", "say", "Звук", function () {
            soundOn = !soundOn;
            try {
                localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off");
            } catch (e) {}
            draw();
            sound("tap");
        });
        function draw() {
            b.textContent = "";
            b.appendChild(icon(soundOn ? "say" : "mute"));
            b.setAttribute("aria-pressed", String(soundOn));
        }
        draw();
        return b;
    }


    /* =====================================================
       5. ГЛАВНЫЙ ЭКРАН: лист на столе, карта, поле из 55 станций
       ===================================================== */

    // Путник с гравюры «Минакути», вырезан из бумаги. Ноги на шарнирах
    function walker() {
        const w = el("span", "walker");
        w.setAttribute("aria-hidden", "true");
        ["walk-b", "walk-a", "walk-body"].forEach(function (name) {
            const i = el("img", name);
            i.src = "art/road/" + name + ".webp";
            i.alt = "";
            w.appendChild(i);
        });
        return w;
    }

    // Что ждёт: сколько повторить и сколько новых слов дадут в этот раз
    function plan(src) {
        const due = src.words.filter(isDue).sort(function (a, b) {
            return window.SRS.recall(memory(a)) - window.SRS.recall(memory(b));
        });
        const fresh = (src.deck ? src.words : roadWords.slice(state.at * 6, state.at * 6 + 6)).filter(function (w) { return !known(w); });
        const room = due.length > 14 ? 0 : due.length > 6 ? 3 : 6;
        return { due: due, now: due.slice(0, 14), fresh: fresh.slice(0, room) };
    }

    function showHome() {
        const src = source();
        root.textContent = "";
        const decks = window.cardDecks().filter(function (d) { return d.cards.length; });
        if (decks.length) {
            root.appendChild(sourceRow(decks));
        }
        const table = bench(src);
        root.append(table, gamesRow(src));
        if (!src.deck) {
            root.append(mapPanel(), board());
        }
        return table.ready;
    }

    function sourceRow(decks) {
        const row = el("div", "road-sources");
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", "Что учим");
        const add = function (id, name, due) {
            const b = btn("road-source", name, function () {
                if (state.src === id) {
                    return;
                }
                state.src = id;
                save();
                sound("paper");
                change(showHome);
            });
            b.setAttribute("aria-pressed", String(state.src === id));
            if (due) {
                b.appendChild(el("span", "stamp", due));
            }
            row.appendChild(b);
        };
        if (!decks.some(function (d) { return d.id === state.src; })) {
            state.src = "road";
        }
        add("road", "Дорога Токайдо", roadWords.filter(isDue).length);
        decks.forEach(function (d) {
            add(d.id, d.name, deckWords(d).filter(isDue).length);
        });
        return row;
    }

    // Лист, который печатаем, и шесть его красок
    function bench(src) {
        const p = plan(src);
        const box = el("section", "panel panel-ink bench");
        const n = src.print;
        const sheet = el(src.deck ? "div" : "button", "sheet");
        const canvas = el("canvas", "sheet-print");
        sheet.appendChild(canvas);
        if (!src.deck) {
            sheet.type = "button";
            sheet.setAttribute("aria-label", "Гравюра: " + STATIONS[n].name);
            sheet.addEventListener("click", function () { openPrint(n, sheet); });
        }

        const side = el("div", "bench-side");
        const name = el("div", "bench-name");
        if (!src.deck) {
            name.appendChild(el("span", "stamp road-number", n));
        }
        const title = el("h2", null, src.deck ? src.deck.name : STATIONS[n].name);
        name.appendChild(title);
        side.appendChild(name);

        const inks = src.deck ? deckInks(src.words) : roadInks(n);
        side.appendChild(src.deck ? deckPart(src, n, inks) : inkList(roadWords.slice(n * 6, n * 6 + 6)));

        const go = el("div", "bench-go");
        const start = btn("primary-button bench-start", p.due.length || p.fresh.length ? "В путь" : "Всё на сегодня", function () { startPlay(source()); });
        start.disabled = !p.due.length && !p.fresh.length;
        go.appendChild(start);
        const count = el("p", "bench-count");
        if (p.due.length) {
            count.appendChild(el("span", null, p.due.length + " повторить"));
        }
        if (p.fresh.length) {
            count.appendChild(el("span", null, p.fresh.length + " " + plural(p.fresh.length, "новое", "новых", "новых")));
        }
        go.appendChild(count);
        side.appendChild(go);
        box.append(sheet, side);

        requestAnimationFrame(function () { fit(canvas); });
        box.ready = Promise.resolve().then(function () {
            if (canvas.isConnected) {
                fit(canvas);
            }
            return window.Prints.paint(canvas, n, inks);
        });
        watchSize(canvas, function () {
            window.Prints.paint(fit(canvas), n, src.deck ? deckInks(src.words) : roadInks(n));
        });
        return box;
    }

    // Размер листа поменялся (повернули телефон): печатаем заново
    function watchSize(canvas, again) {
        let first = true;
        const eye = new ResizeObserver(function () {
            if (!canvas.isConnected) {
                eye.disconnect();
                return;
            }
            if (!first) {
                again();
            }
            first = false;
        });
        eye.observe(canvas);
    }

    function inkDrop(n, k, v) {
        const d = el("span", "ink-drop" + (v ? "" : " is-empty"));
        d.style.setProperty("--c", "#" + STATIONS[n].inks.split(" ")[k]);
        d.style.setProperty("--v", v.toFixed(2));
        return d;
    }

    function inkList(words) {
        const ul = el("ul", "inks");
        words.forEach(function (w) {
            const li = el("li", known(w) ? "" : "is-unknown");
            li.appendChild(inkDrop(w.print, w.slot, bright(w)));
            if (known(w)) {
                const text = el("span", "ink-word");
                text.append(el("b", null, w.word), el("small", null, w.mean));
                li.appendChild(text);
            }
            ul.appendChild(li);
        });
        return ul;
    }

    function deckPart(src, n, inks) {
        const box = el("div", "deck-part");
        const row = el("div", "deck-inks");
        inks.forEach(function (v, k) { row.appendChild(inkDrop(n, k, v)); });
        box.append(row, el("p", null, src.words.filter(known).length + " из " + src.words.length + " " + plural(src.words.length, "слова", "слов", "слов")));
        return box;
    }

    /* ---------- Малые игры ---------- */

    function gamePool() {
        const decks = window.cardDecks().reduce(function (all, d) {
            return all.concat(deckWords(d).filter(function (w) { return known(w) && w.mean && w.mean.length < 34 && w.word.length < 22; }));
        }, []);
        const src = source();
        const mine = src.deck ? deckWords(src.deck).filter(function (w) { return known(w) && w.mean && w.mean.length < 34 && w.word.length < 22; }) : [];
        return src.deck && mine.length >= 12 ? mine : roadWords.filter(known).concat(decks);
    }

    function gamesRow() {
        const row = el("div", "small-games");
        const have = gamePool().length;
        const add = function (cls, name, need, play, pics) {
            const b = btn("small-game " + cls, null, play);
            const art = el("span", "small-game-art");
            pics.forEach(function (p) {
                const i = el("img");
                i.src = p;
                i.alt = "";
                i.decoding = "async";
                art.appendChild(i);
            });
            b.append(art, el("strong", null, name));
            if (have < need) {
                b.disabled = true;
                b.appendChild(el("small", null, have + " из " + need + " слов"));
            }
            row.appendChild(b);
        };
        add("is-karuta", "Карута", 12, startKaruta, ["art/road/w/13-1.webp", "art/road/w/12-0.webp", "art/road/w/43-1.webp"]);
        add("is-pairs", "Пары", 6, startPairs, ["art/road/w/26-1.webp", "art/road/w/48-2.webp"]);
        return row;
    }

    /* ---------- Карта Хокусая, 1818 год ---------- */

    const SVG = "http://www.w3.org/2000/svg";
    const MAP_W = 200;
    const MAP_H = 150.77;

    // Вся дорога одной плавной линией, разрезанной по станциям
    const WAY = (function () {
        const points = [];
        const mark = [];
        STATIONS.forEach(function (s, n) {
            mark[n] = points.length;
            points.push(s.at);
            s.way.split(" ").filter(Boolean).forEach(function (p) { points.push(p.split(",").map(Number)); });
        });
        return STATIONS.slice(0, LAST).map(function (s, n) {
            let d = "M" + points[mark[n]].join(" ");
            for (let i = mark[n]; i < mark[n + 1]; i++) {
                const a = points[i - 1] || points[i];
                const b = points[i];
                const c = points[i + 1];
                const e = points[i + 2] || c;
                d += " C" + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]]
                    .map(function (x) { return Math.round(x * 100) / 100; }).join(" ");
            }
            return d;
        });
    })();

    function makeMap(upTo) {
        const inner = el("div", "map-inner");
        const img = el("img", "map-pic");
        img.alt = "";
        img.decoding = "async";
        img.loading = "lazy";
        img.sizes = "(min-width: 768px) 1500px, 1250px";
        img.srcset = "art/road/map-s.webp 1000w, art/road/map.webp 2200w";
        img.src = "art/road/map.webp";
        const svg = document.createElementNS(SVG, "svg");
        svg.setAttribute("viewBox", "0 0 " + MAP_W + " " + MAP_H);
        svg.setAttribute("aria-hidden", "true");
        const line = function (cls, d) {
            const p = document.createElementNS(SVG, "path");
            p.setAttribute("class", cls);
            p.setAttribute("d", d);
            svg.appendChild(p);
            return p;
        };
        line("way-ahead", WAY.slice(upTo).join(" ") || "M0 0");
        line("way-done", WAY.slice(0, upTo).join(" ") || "M0 0");
        inner.append(img, svg);
        return { inner: inner, svg: svg, line: line };
    }

    function put(node, at) {
        node.style.left = at[0] / MAP_W * 100 + "%";
        node.style.top = at[1] / MAP_H * 100 + "%";
    }

    function mapPanel() {
        const here = Math.min(state.at, LAST);
        const box = el("section", "road-map");
        box.setAttribute("aria-label", "Карта дороги");
        const view = el("div", "map-view");
        view.tabIndex = 0;
        const map = makeMap(here);
        STATIONS.forEach(function (s, n) {
            const b = btn("map-stop" + (n < state.at ? " is-done" : n === here ? " is-here" : ""), n, function () { openPrint(n, b); });
            b.setAttribute("aria-label", s.name);
            b.title = s.name;
            b.disabled = n > state.at;
            put(b, s.at);
            map.inner.appendChild(b);
        });
        const w = walker();
        put(w, STATIONS[here].at);
        map.inner.appendChild(w);
        view.appendChild(map.inner);
        const km = el("p", "map-km");
        km.append(el("b", null, Math.round(STATIONS[here].km)), " из 495 км");
        box.append(view, km);
        dragMap(view);

        // Сразу показываем место, где стоит путник
        requestAnimationFrame(function () {
            view.scrollLeft = STATIONS[here].at[0] / MAP_W * map.inner.offsetWidth - view.clientWidth / 2;
            view.scrollTop = STATIONS[here].at[1] / MAP_H * map.inner.offsetHeight - view.clientHeight / 2;
        });
        return box;
    }

    // Мышкой карту можно тянуть, как бумажную. Пальцем её двигает сам браузер
    function dragMap(view) {
        let from = null;
        view.addEventListener("pointerdown", function (e) {
            if (e.pointerType === "mouse" && e.button === 0 && !e.target.closest("button:not(:disabled)")) {
                from = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop };
                view.setPointerCapture(e.pointerId);
                view.classList.add("is-dragged");
            }
        });
        view.addEventListener("pointermove", function (e) {
            if (from) {
                view.scrollLeft = from.left - (e.clientX - from.x);
                view.scrollTop = from.top - (e.clientY - from.y);
            }
        });
        ["pointerup", "pointercancel"].forEach(function (name) {
            view.addEventListener(name, function () {
                from = null;
                view.classList.remove("is-dragged");
            });
        });
    }

    /* ---------- Поле: 55 станций, как в старой японской игре сугороку ---------- */

    let eye = null;

    function board() {
        const box = el("section", "sugoroku");
        const ready = Object.keys(state.done).length;
        const head = el("div", "section-head");
        head.append(el("h2", null, "Гравюры"), el("span", "sugoroku-count", ready + " из " + STATIONS.length));
        const grid = el("div", "sugoroku-grid");
        if (eye) {
            eye.disconnect();
        }
        eye = new IntersectionObserver(function (list) {
            list.forEach(function (x) {
                if (x.isIntersecting) {
                    eye.unobserve(x.target);
                    window.Prints.paint(fit(x.target), Number(x.target.dataset.n), roadInks(Number(x.target.dataset.n)));
                }
            });
        }, { rootMargin: "200px" });
        STATIONS.forEach(function (s, n) {
            const open = n <= state.at;
            const b = btn("sugoroku-cell" + (n === state.at ? " is-here" : ""), null, function () { openPrint(n, b); });
            b.setAttribute("aria-label", n + ". " + s.name);
            b.title = s.name;
            b.disabled = !open;
            if (open) {
                const c = el("canvas");
                c.dataset.n = n;
                b.appendChild(c);
                eye.observe(c);
            }
            b.appendChild(el("span", "sugoroku-number", n));
            grid.appendChild(b);
        });
        box.append(head, grid);
        return box;
    }

    /* ---------- Гравюра во весь экран: слова спрятаны на ней самой ---------- */

    let viewer = null;

    // Во время перехода лист летит из from, а не со стола
    function flyFrom(from) {
        const main = root.querySelector(".bench .sheet");
        if (main) {
            main.style.viewTransitionName = from === main ? "" : "none";
        }
        if (from && from !== main) {
            from.style.viewTransitionName = "print-sheet";
        }
        return function () {
            [main, from].forEach(function (x) {
                if (x) {
                    x.style.viewTransitionName = "";
                }
            });
        };
    }

    function openPrint(n, from) {
        sound("paper");
        const old = viewer;
        const box = el("div", "print-view");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", STATIONS[n].name);
        const words = roadWords.slice(n * 6, n * 6 + 6);
        const inks = roadInks(n);

        const top = el("div", "print-top");
        const name = el("div", "bench-name");
        name.append(el("span", "stamp road-number", n), el("h2", null, STATIONS[n].name));
        top.append(name, iconBtn("play-icon", "close", "Закрыть", closePrint));

        const stage = el("div", "print-stage");
        const sheet = el("div", "sheet is-whole");
        const canvas = el("canvas", "sheet-print");
        const over = el("div", "sheet-over");
        sheet.append(canvas, over);
        stage.appendChild(sheet);

        const list = el("ul", "print-words");
        words.forEach(function (w, k) {
            const li = el("li");
            const b = btn("print-word", null, function () { show(k, true); });
            b.disabled = !known(w);
            b.appendChild(inkDrop(n, k, inks[k]));
            const text = el("span", "ink-word");
            text.append(el("b", null, known(w) ? w.word : "······"), el("small", null, known(w) ? w.mean : ""));
            b.appendChild(text);
            li.appendChild(b);
            list.appendChild(li);
            if (known(w)) {
                const dot = btn("print-dot", null, function () { show(k, true); });
                dot.setAttribute("aria-label", w.word);
                dot.style.left = w.x + "%";
                dot.style.top = w.y + "%";
                over.appendChild(dot);
            }
        });

        function show(k, loud) {
            over.querySelectorAll(".print-label").forEach(function (x) { x.remove(); });
            const w = words[k];
            const label = el("span", "print-label" + (w.y > 60 ? " is-up" : ""));
            label.append(el("b", null, w.word), el("small", null, w.mean));
            label.style.left = clamp(w.x, 20, 80) + "%";
            label.style.top = w.y + "%";
            over.appendChild(label);
            list.querySelectorAll(".print-word").forEach(function (b, i) { b.classList.toggle("is-on", i === k); });
            if (loud) {
                say(w, true);
            }
        }

        const nav = el("div", "print-nav");
        const back = iconBtn("play-icon", "back", "Предыдущая", function () { openPrint(n - 1); });
        const next = iconBtn("play-icon", "next", "Следующая", function () { openPrint(n + 1); });
        back.disabled = n === 0;
        next.disabled = n >= Math.min(state.at, LAST);
        nav.append(back, next);

        box.append(top, stage, list, nav);
        viewer = { box: box, n: n, live: null, back: document.activeElement, from: from };

        const swap = function () {
            if (old) {
                if (old.live) {
                    old.live.stop();
                }
                viewer.back = old.back;
                viewer.from = root.querySelectorAll(".sugoroku-cell")[n] || old.from;
                old.box.remove();
            }
            document.body.appendChild(box);
            cover(true);
            return window.Prints.load(n).then(function (image) {
                if (image) {
                    sheet.style.setProperty("--ratio", image.naturalWidth / image.naturalHeight);
                }
                return window.Prints.paint(fit(canvas), n, inks);
            });
        };
        const land = old ? function () {} : flyFrom(from);
        change(swap).then(land);
        if (box.isConnected) {
            box.querySelector(".play-icon").focus();
        }
        watchSize(canvas, function () { window.Prints.paint(fit(canvas), n, roadInks(n)); });
        if (inks.every(function (v) { return v === 1; })) {
            const mine = viewer;
            setTimeout(function () {
                if (viewer === mine) {
                    mine.live = bringToLife(sheet, n);
                }
            }, 500);
        }
    }

    function closePrint() {
        const old = viewer;
        if (!old) {
            return;
        }
        viewer = null;
        let land = function () {};
        change(function () {
            if (old.live) {
                old.live.stop();
            }
            old.box.remove();
            cover(false);
            land = flyFrom(old.from);
        }).then(function () { land(); });
        if (old.back && old.back.isConnected) {
            old.back.focus({ preventScroll: true });
        }
    }

    // Готовая гравюра оживает: на ней идёт дождь, снег, летят птицы (art.js)
    function bringToLife(sheet, n) {
        if (calm.matches || !window.artLive || !sheet.isConnected) {
            return null;
        }
        const live = el("div", "sheet-live");
        live.setAttribute("data-scene", "road-" + n);
        live.setAttribute("aria-hidden", "true");
        sheet.appendChild(live);
        const w = window.artLive(live);
        move(live, [{ opacity: 0 }, { opacity: 1 }], { duration: 900 });
        return w;
    }


    /* =====================================================
       6. ЗАДАНИЯ

       Новое слово сначала показываем, потом дважды спрашиваем: узнать и
       вспомнить самому. Старое спрашиваем один раз, и чем крепче его помнят,
       тем труднее задание: выбрать из четырёх, собрать из букв, написать.
       Ошибся — слово ещё вернётся в этом же переходе.
       ===================================================== */

    let play = null;

    function startPlay(src) {
        const p = plan(src);
        const queue = [];

        // Старые слова: рядом те, что с одной гравюры, первыми самые забытые
        const seen = [];
        p.now.forEach(function (w) {
            const n = w.road ? w.print : src.print;
            if (seen.indexOf(n) === -1) {
                seen.push(n);
            }
        });
        seen.forEach(function (n) {
            p.now.forEach(function (w) {
                if ((w.road ? w.print : src.print) === n) {
                    queue.push({ word: w, step: "again", misses: 0 });
                }
            });
        });
        // Новые слова тройками: увидел, узнал, вспомнил
        for (let i = 0; i < p.fresh.length; i += 3) {
            const three = p.fresh.slice(i, i + 3);
            three.forEach(function (w) { queue.push({ word: w, step: "see" }); });
            const facts = three.map(function () { return { misses: 0 }; });
            ["know", "recall"].forEach(function (step) {
                shuffle(three).forEach(function (w) {
                    queue.push({ word: w, step: step, fact: facts[three.indexOf(w)] });
                });
            });
        }
        if (!queue.length) {
            return;
        }

        play = {
            src: src, queue: queue, done: 0, part: 0, row: 0, best: 0, right: 0, wrong: 0,
            learned: [], missed: [], sheetOf: -1, busy: false, first: true
        };
        queue.forEach(function (t) {
            if (t.word.pic) {
                new Image().src = t.word.pic;
            }
        });
        seen.concat(src.print).forEach(function (n) { window.Prints.load(n); });

        const box = el("section", "play");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", "Игра");
        const top = el("div", "play-top");
        const road = el("div", "play-road");
        play.line = el("i");
        play.man = walker();
        road.append(play.line, play.man);
        top.append(iconBtn("play-icon", "close", "Закончить", stopPlay), road, soundBtn());

        const table = el("div", "play-table");
        play.sheet = el("div", "sheet");
        play.canvas = el("canvas", "sheet-print");
        play.over = el("div", "sheet-over");
        play.spot = el("span", "sheet-spot");
        play.over.appendChild(play.spot);
        play.sheet.append(play.canvas, play.over);
        play.task = el("div", "task");
        play.task.setAttribute("aria-live", "polite");
        table.append(play.sheet, play.task);
        box.append(top, table);
        play.box = box;

        sound("right");
        change(function () {
            enter(box);
            return nextTask();
        });
        watchSize(play.canvas, function () {
            if (play && play.canvas) {
                window.Prints.paint(fit(play.canvas), play.sheetOf, inksNow());
            }
        });
    }

    function enter(box) {
        root.hidden = true;
        document.querySelectorAll(".play").forEach(function (x) { x.remove(); });
        document.body.appendChild(box);
        cover(true);
    }

    function leave() {
        if (play && play.live) {
            play.live.stop();
        }
        play = null;
        arena = null;
        if (window.speechSynthesis) {
            speechSynthesis.cancel();
        }
        change(function () {
            document.querySelectorAll(".play").forEach(function (x) { x.remove(); });
            cover(false);
            root.hidden = false;
            window.dispatchEvent(new Event("cardschange"));
            return showHome();
        });
    }

    function stopPlay() {
        // Ответы уже записаны после каждого задания
        sound("paper");
        leave();
    }

    /* ---------- Лист рядом с заданием ---------- */

    function inksNow() {
        return play.src.deck ? deckInks(play.src.words) : roadInks(play.sheetOf);
    }

    // Слово с другой гравюры: этот лист убираем, кладём нужный
    function setSheet(w, still) {
        const n = w.road ? w.print : play.src.print;
        if (play.sheetOf === n) {
            return Promise.resolve();
        }
        play.sheetOf = n;
        const canvas = play.canvas;
        if (still || calm.matches) {
            return window.Prints.paint(fit(canvas), n, inksNow());
        }
        // Листы лежат стопкой: верхний улетает, под ним уже следующий
        const old = el("div", "sheet-old");
        const copy = el("canvas", "sheet-print");
        copy.width = canvas.width;
        copy.height = canvas.height;
        copy.getContext("2d").drawImage(canvas, 0, 0);
        old.appendChild(copy);
        play.sheet.appendChild(old);
        const mine = play;
        return window.Prints.paint(fit(canvas), n, inksNow()).then(function () {
            if (play === mine) {
                sound("paper");
            }
            move(old, [{ transform: "none" }, { transform: "translateX(-125%) rotate(-7deg)" }], { duration: 460, easing: "cubic-bezier(0.5, 0, 0.8, 0.45)", fill: "forwards" })
                .then(function () { old.remove(); });
        });
    }

    // Рамка на листе показывает место, откуда взято слово
    function lookAt(w) {
        const spot = play.spot;
        if (!w || !w.road || w.print !== play.sheetOf) {
            spot.classList.remove("is-on");
            return;
        }
        const mine = play;
        window.Prints.load(w.print).then(function (image) {
            if (play !== mine || !image || play.sheetOf !== w.print) {
                return;
            }
            const real = image.naturalWidth / image.naturalHeight;
            const seen = play.canvas.offsetWidth / play.canvas.offsetHeight;
            const cw = Math.min(1, seen / real);
            const ch = Math.min(1, real / seen);
            const wide = w.wide / 100;
            const high = Math.min(1, wide * real * 0.75);
            const left = (clamp(w.x / 100 - wide / 2, 0, 1 - wide) - (1 - cw) / 2) / cw;
            const top = (clamp(w.y / 100 - high / 2, 0, 1 - high) - (1 - ch) / 2) / ch;
            const right = Math.min(1, left + wide / cw);
            const bottom = Math.min(1, top + high / ch);
            // Первый раз появляется на месте, потом переезжает
            spot.classList.toggle("is-still", !spot.classList.contains("is-on"));
            void spot.offsetWidth;
            spot.style.left = Math.max(0, left) * 100 + "%";
            spot.style.top = Math.max(0, top) * 100 + "%";
            spot.style.width = (right - Math.max(0, left)) * 100 + "%";
            spot.style.height = (bottom - Math.max(0, top)) * 100 + "%";
            void spot.offsetWidth;
            spot.classList.remove("is-still");
            spot.classList.add("is-on");
        });
    }

    /* ---------- Какое задание дать ---------- */

    function isSimilar(a, b) {
        if (a.word.toLowerCase() === b.word.toLowerCase() || a.mean === b.mean) {
            return true;
        }
        return (groups[a.word] || []).some(function (g) { return (groups[b.word] || []).indexOf(g) !== -1; });
    }

    // Три неверных ответа: той же формы, не похожие по смыслу
    function others(w, need, test) {
        let from = w.road
            ? roadWords.filter(function (x) { return x.print <= Math.max(2, state.at + 1); })
            : play.src.words.concat(w.english ? roadWords : []);
        from = shuffle(from.filter(function (x) { return x !== w && x.mean && (!test || test(x)); }));
        const mine = w.road ? from : from.filter(function (x) { return !x.road; }).concat(from.filter(function (x) { return x.road; }));
        const same = mine.filter(function (x) { return x.shape === w.shape; });
        const rest = mine.filter(function (x) { return x.shape !== w.shape; });
        const got = [];
        same.concat(rest).forEach(function (x) {
            if (got.length < need && !isSimilar(w, x) && !got.some(function (g) { return isSimilar(g, x) || g.print === x.print && test; })) {
                got.push(x);
            }
        });
        return got.length === need ? got : null;
    }

    function letters(w) {
        return w.word.replace(/[^a-zа-яё]/gi, "").length;
    }

    function canBuild(w) {
        return /^[a-zа-яё' -]+$/i.test(w.word) && letters(w) > 2 && letters(w) <= 13 && w.word.split(" ").length < 4;
    }

    function choose(t) {
        const w = t.word;
        const kinds = [];
        const add = function (kind, weight) {
            for (let i = 0; i < weight; i++) {
                kinds.push(kind);
            }
        };
        const short = w.word.length <= 26 && w.mean.length <= 60;
        const choice = short && !!w.mean && !!others(w, 3);
        const pics = w.clear && w.pic && !!others(w, 3, function (x) { return x.clear && x.pic; });
        // На слух — только когда голос точно есть
        const hear = choice && voice && canSpeak(w) && soundOn;
        if (t.step === "see") {
            return "see";
        }
        // Вопрос с ответом спрашиваем только в одну сторону
        const easy = w.english ? "means" : "words";
        if (t.step === "know") {
            if (pics) { add("pics", 3); }
            if (choice) { add(easy, 2); }
        } else if (t.step === "recall") {
            if (canBuild(w)) { add("build", 3); }
            if (choice) { add("words", canBuild(w) ? 1 : 3); }
        } else {
            const m = memory(w);
            const strong = m ? m.s : 0;
            if (strong < 4) {
                if (pics) { add("pics", 1); }
                if (choice) { add(easy, 2); add("words", 2); }
                if (hear) { add("hear", 2); }
            } else if (strong < 15) {
                if (choice) { add("words", 2); }
                if (hear) { add("hear", 2); }
                if (canBuild(w)) { add("build", 3); }
            } else {
                if (canBuild(w)) { add("build", touch.matches ? 3 : 1); add("write", touch.matches ? 0 : 3); }
                if (hear) { add("hear", 1); }
            }
        }
        const free = kinds.filter(function (k) { return k !== play.lastKind; });
        return pick(free.length ? free : kinds) || (choice ? easy : "flip");
    }

    function nextTask() {
        if (!play) {
            return;
        }
        const t = play.queue[0];
        if (!t) {
            finishPlay();
            return;
        }
        const kind = choose(t);
        play.lastKind = kind;
        play.kind = kind;
        play.busy = false;
        play.hints = 0;
        play.keys = null;
        const ready = setSheet(t.word, play.first);
        if (kind !== "see") {
            lookAt(null);
        }
        const draw = function () {
            if (!play || play.queue[0] !== t) {
                return;
            }
            if (kind === "see") {
                ready.then(function () {
                    if (play && play.queue[0] === t) {
                        lookAt(t.word);
                    }
                });
            }
            play.task.textContent = "";
            play.task.className = "task is-" + kind;
            play.began = performance.now();
            TASKS[kind](t, play.task);
            if (!play.first) {
                Array.prototype.forEach.call(play.task.children, function (part, i) {
                    move(part, [{ transform: "translateX(36px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 340, delay: i * 45, fill: "backwards" });
                });
            }
            play.first = false;
        };
        if (play.first || play.task.childElementCount === 0) {
            draw();
        } else {
            // Бумага остаётся на месте, меняется только то, что на ней
            Promise.all(Array.prototype.map.call(play.task.children, function (part) {
                return move(part, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-24px)" }], { duration: 140, easing: "ease-in", fill: "forwards" });
            })).then(draw);
        }
        return ready;
    }

    /* ---------- Ответ ---------- */

    function answered(t, ok, slow) {
        play.busy = true;
        const w = t.word;
        const before = inksNow();
        const late = performance.now() - play.began > limit(w, play.kind);
        const grade = !ok ? 1 : slow || late || play.hints ? 2 : 3;
        play.queue.shift();
        play.done += 1;

        if (ok) {
            play.right += 1;
            play.row += 1;
            play.best = Math.max(play.best, play.row);
        } else {
            play.wrong += 1;
            play.row = 0;
            if (play.missed.indexOf(w) === -1) {
                play.missed.push(w);
            }
        }

        if (t.step === "know") {
            t.fact.misses += ok ? 0 : 1;
        } else if (t.step === "recall") {
            // Первая запись о слове: как вспомнил сам
            if (ok) {
                if (!known(w)) {
                    learn(w, t.fact.misses ? 2 : grade);
                    play.learned.push(w);
                } else {
                    learn(w, 3);
                }
            } else if (!known(w)) {
                learn(w, 1);
                play.learned.push(w);
            }
        } else if (t.step === "again") {
            learn(w, t.misses ? (ok ? 3 : 1) : grade);
        }
        if (!ok) {
            // Вернётся через три задания
            const later = Object.assign({}, t, { misses: (t.misses || 0) + 1 });
            play.queue.splice(Math.min(3, play.queue.length), 0, later);
        }

        stepAhead();
        sound(ok ? "right" : "wrong");
        lookAt(w);
        play.task.querySelectorAll(".is-secret").forEach(function (x) { x.classList.remove("is-secret"); });
        const after = inksNow();
        if (after.some(function (v, i) { return Math.abs(v - before[i]) > 0.004; })) {
            setTimeout(function () { sound("press"); }, 220);
            window.Prints.press(play.canvas, play.sheetOf, before, after);
            move(play.sheet, [{ transform: "none" }, { transform: "scale(0.985)" }, { transform: "none" }], { duration: 520, easing: "ease-in-out" });
        }
        if (ok && play.row > 0 && play.row % 5 === 0) {
            flower();
        }
        return grade;
    }

    // Сколько думать, чтобы ответ считался уверенным
    function limit(w, kind) {
        const n = letters(w);
        return kind === "build" ? 7000 + n * 1500 : kind === "write" ? 7000 + n * 1100 : 9000;
    }

    // Путник на дорожке сверху: какая часть пути пройдена
    function stepAhead() {
        play.part = Math.max(play.part, play.done / (play.done + play.queue.length));
        play.line.style.setProperty("--k", play.part);
        play.man.style.setProperty("--k", play.part);
        stepOn(play.man, 700);
    }

    function stepOn(man, ms) {
        man.classList.add("is-walking");
        clearTimeout(man.stop);
        man.stop = setTimeout(function () { man.classList.remove("is-walking"); }, ms);
    }

    // После верного ответа дальше сами, после ошибки ждём нажатия
    function goOn(ok, foot) {
        if (ok) {
            const mine = play;
            const t = setTimeout(function () {
                if (play === mine) {
                    nextTask();
                }
            }, calm.matches ? 700 : soundOn && !mute ? 1350 : 1050);
            play.skip = function () {
                clearTimeout(t);
                nextTask();
            };
            return;
        }
        const b = btn("primary-button task-next", "Дальше", nextTask);
        foot.textContent = "";
        foot.appendChild(b);
        move(b, [{ transform: "translateY(12px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260 });
        b.focus({ preventScroll: true });
        play.skip = nextTask;
    }

    /* ---------- Красная кисть учителя: круг за верный ответ, крест за неверный ---------- */

    let strokes = 0;

    // Мазок: середина линии известна, толщина живая, к концу кисть отрывается
    function smear(line, thick) {
        const n = line.length - 1;
        const turn = Math.random() * 6;
        const one = [];
        const other = [];
        line.forEach(function (p, i) {
            const a = line[Math.max(0, i - 1)];
            const b = line[Math.min(n, i + 1)];
            const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            const t = i / n;
            const half = thick / 2 * Math.min(1, 0.6 + t * 8) * (0.86 + 0.14 * Math.sin(t * 10 + turn)) * (t > 0.7 ? 1 - (t - 0.7) / 0.3 * 0.84 : 1);
            const dx = -(b[1] - a[1]) / long * half;
            const dy = (b[0] - a[0]) / long * half;
            one.push([p[0] + dx, p[1] + dy]);
            other.unshift([p[0] - dx, p[1] - dy]);
        });
        return outline(one.concat(other)) + "Z";
    }

    function outline(points) {
        return "M" + points.map(function (p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("L");
    }

    function brush(kind, host) {
        const right = kind === "right";
        const w = right ? host.offsetWidth + 16 : 40;
        const h = right ? host.offsetHeight + 14 : 40;
        const s = document.createElementNS(SVG, "svg");
        s.setAttribute("viewBox", "0 0 " + w + " " + h);
        s.setAttribute("class", "brush is-" + kind);
        s.setAttribute("aria-hidden", "true");
        const lines = [];
        if (right) {
            // Круг одним движением: с макушки влево вниз и чуть дальше начала
            const line = [];
            const flat = clamp(2 + (w / h - 1.5) * 0.35, 2, 3.4);
            for (let i = 0; i <= 72; i++) {
                const a = (-66 - i / 72 * 392) * Math.PI / 180;
                const far = 0.94 + i / 72 * 0.06;
                const x = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 2 / flat);
                const y = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 2 / flat);
                line.push([w / 2 + x * (w / 2 - 4) * far, h / 2 + y * (h / 2 - 4) * far]);
            }
            lines.push(line);
        } else {
            [[[5, 6], [35, 34]], [[34, 5], [6, 35]]].forEach(function (ends) {
                const line = [];
                for (let i = 0; i <= 12; i++) {
                    const t = i / 12;
                    const bow = Math.sin(t * Math.PI) * 1.8;
                    line.push([ends[0][0] + (ends[1][0] - ends[0][0]) * t + bow, ends[0][1] + (ends[1][1] - ends[0][1]) * t - bow]);
                }
                lines.push(line);
            });
        }
        // Мазок открывает маска: она ведёт за кистью
        s.innerHTML = lines.map(function (line, i) {
            const id = "brush-" + (++strokes);
            return '<mask id="' + id + '" maskUnits="userSpaceOnUse" x="-10" y="-10" width="' + (w + 20) + '" height="' + (h + 20) + '">' +
                '<path class="brush-way" pathLength="1" d="' + outline(line) + '"></path></mask>' +
                '<path class="brush-ink" mask="url(#' + id + ')" d="' + smear(line, right ? 6.4 : 7.5) + '"></path>';
        }).join("");
        host.appendChild(s);
    }

    // Пять подряд: красный цветок, каким в японской школе отмечают отличную работу
    function flower() {
        let d = "";
        for (let i = 0; i <= 90; i++) {
            const a = i / 90 * Math.PI * 4.6;
            const r = 2 + i / 90 * 21;
            d += (i ? "L" : "M") + (50 + Math.cos(a) * r).toFixed(1) + " " + (50 + Math.sin(a) * r).toFixed(1);
        }
        for (let i = 0; i <= 160; i++) {
            const a = Math.PI * 4.6 + i / 160 * Math.PI * 2;
            const r = 30 + Math.abs(Math.sin(i / 160 * Math.PI * 9)) * 11;
            d += "L" + (50 + Math.cos(a) * r).toFixed(1) + " " + (50 + Math.sin(a) * r).toFixed(1);
        }
        const s = document.createElementNS(SVG, "svg");
        s.setAttribute("viewBox", "0 0 100 100");
        s.setAttribute("class", "flower");
        s.setAttribute("aria-hidden", "true");
        const p = document.createElementNS(SVG, "path");
        p.setAttribute("d", d);
        p.setAttribute("pathLength", "1");
        s.appendChild(p);
        play.sheet.appendChild(s);
        setTimeout(function () { sound("flower"); }, 300);
        setTimeout(function () { s.remove(); }, 1900);
    }

    /* ---------- Из чего собраны задания ---------- */

    function picture(w, cls) {
        const box = el("span", cls);
        const img = el("img");
        img.alt = "";
        img.decoding = "async";
        if (/^https:/.test(w.pic)) {
            img.referrerPolicy = "no-referrer";
        }
        img.src = w.pic;
        box.appendChild(img);
        return box;
    }

    // Что спрашиваем: слово, перевод или картинка
    function ask(parts) {
        const box = el("div", "ask");
        parts.forEach(function (p) {
            if (p) {
                box.appendChild(p);
            }
        });
        return box;
    }

    function big(text) {
        return el("p", "ask-word" + (text.length > 34 ? " is-text" : text.length > 13 ? " is-long" : ""), text);
    }

    function wordLine(w) {
        const line = el("div", "ask-line");
        line.appendChild(big(w.word));
        if (canSpeak(w)) {
            line.appendChild(sayBtn(w));
        }
        return line;
    }

    // Четыре ответа. show рисует ответ, right — верный
    function options(t, box, list, show, cls) {
        const w = t.word;
        const picks = el("div", "picks " + cls);
        const all = shuffle(list.concat(w));
        const foot = el("div", "task-foot");
        const buttons = all.map(function (x, i) {
            const b = btn("pick", null, function () {
                if (play.busy) {
                    return;
                }
                const ok = x === w;
                answered(t, ok);
                buttons.forEach(function (o) { o.disabled = true; });
                b.classList.add(ok ? "is-right" : "is-wrong");
                brush(ok ? "right" : "wrong", b);
                if (!ok) {
                    // Заодно подсказываем, что значит выбранное
                    b.appendChild(el("small", "pick-told", play.kind === "words" ? x.mean : x.word));
                    const good = buttons[all.indexOf(w)];
                    good.classList.add("is-right");
                    brush("right", good);
                    move(b, [{ transform: "none" }, { transform: "translateX(-7px)" }, { transform: "translateX(6px)" }, { transform: "translateX(-3px)" }, { transform: "none" }], { duration: 300 });
                }
                if (play && (play.kind === "words" || play.kind === "hear")) {
                    say(w);
                }
                goOn(ok, foot);
            });
            show(b, x);
            b.appendChild(el("kbd", null, i + 1));
            picks.appendChild(b);
            return b;
        });
        play.keys = function (e) {
            const b = buttons[Number(e.key) - 1];
            if (b && !play.busy) {
                b.click();
                return true;
            }
            return false;
        };
        box.append(picks, foot);
    }

    const TASKS = {

        // Новое слово: рассмотреть и запомнить
        see: function (t, box) {
            const w = t.word;
            const word = w.english || !w.mean;
            const card = ask([w.pic ? picture(w, "ask-pic") : null, word ? wordLine(w) : big(w.mean), w.mean ? el("p", "ask-mean", word ? w.mean : w.word) : null]);
            const foot = el("div", "task-foot");
            const skip = btn("secondary-button", "Уже знаю", function () {
                // Знакомое слово: краска ложится сразу, вернётся не скоро
                const before = inksNow();
                learn(w, 4);
                play.learned.push(w);
                play.queue = play.queue.filter(function (x) { return x.word !== w; });
                play.done += 1;
                stepAhead();
                sound("press");
                window.Prints.press(play.canvas, play.sheetOf, before, inksNow());
                nextTask();
            });
            const next = btn("primary-button", "Дальше", function () {
                play.queue.shift();
                play.done += 1;
                stepAhead();
                sound("tap");
                nextTask();
            });
            foot.append(skip, next);
            box.append(card, foot);
            play.skip = function () { next.click(); };
            setTimeout(function () { say(w); }, 350);
        },

        // Слово → картинка
        pics: function (t, box) {
            const w = t.word;
            box.appendChild(ask([wordLine(w), el("p", "ask-mean is-secret", w.mean)]));
            options(t, box, others(w, 3, function (x) { return x.clear && x.pic; }), function (b, x) {
                b.appendChild(picture(x, "pick-pic"));
                b.setAttribute("aria-label", x.mean);
            }, "is-pics");
            say(w);
        },

        // Слово → перевод
        means: function (t, box) {
            const w = t.word;
            box.appendChild(ask([wordLine(w)]));
            options(t, box, others(w, 3), function (b, x) { b.appendChild(el("span", "pick-text", x.mean)); }, "is-text");
            say(w);
        },

        // На слух → перевод
        hear: function (t, box) {
            const w = t.word;
            box.appendChild(ask([sayBtn(w, "say-big"), el("p", "ask-mean is-main is-secret", w.word)]));
            options(t, box, others(w, 3), function (b, x) { b.appendChild(el("span", "pick-text", x.mean)); }, "is-text");
            setTimeout(function () { say(w, true); }, 250);
        },

        // Перевод → слово
        words: function (t, box) {
            const w = t.word;
            box.appendChild(ask([w.pic ? picture(w, "ask-pic") : null, el("p", "ask-mean is-main", w.mean)]));
            options(t, box, others(w, 3), function (b, x) { b.appendChild(el("span", "pick-text", x.word)); }, "is-text");
        },

        // Собрать слово из букв
        build: function (t, box) {
            const w = t.word;
            box.appendChild(ask([w.pic ? picture(w, "ask-pic") : null, el("p", "ask-mean is-main", w.mean)]));
            const slots = el("div", "slots");
            const places = [];
            // На новую строку переносится только целое слово
            w.word.split(" ").forEach(function (part) {
                const row = el("span", "slot-word");
                part.split("").forEach(function (c) {
                    const letter = /[a-zа-яё]/i.test(c);
                    const s = el("span", "slot" + (letter ? "" : " is-gap"), letter ? "" : c);
                    if (letter) {
                        places.push({ node: s, letter: c });
                    }
                    row.appendChild(s);
                });
                slots.appendChild(row);
            });
            if (places.length > 9) {
                slots.classList.add("is-many");
            }
            // Крепкое слово: среди букв есть лишние
            const m = memory(w);
            const extra = m && m.s > 15 ? shuffle("aeiourstln".split("").filter(function (c) { return w.word.indexOf(c) === -1; })).slice(0, 3) : [];
            const pile = el("div", "letters");
            const foot = el("div", "task-foot");
            let at = 0;
            let slips = 0;

            const tiles = shuffle(places.map(function (p) { return p.letter; }).concat(extra)).map(function (c) {
                const b = btn("letter", c, function () { tap(b); });
                pile.appendChild(b);
                return b;
            });

            function tap(b, forced) {
                if (play.busy || b.disabled) {
                    return;
                }
                const place = places[at];
                if (b.textContent.toLowerCase() !== place.letter.toLowerCase()) {
                    slips += 1;
                    sound("wrong");
                    move(b, [{ transform: "none" }, { transform: "translateX(-5px)" }, { transform: "translateX(5px)" }, { transform: "none" }], { duration: 220 });
                    b.classList.add("is-wrong");
                    setTimeout(function () { b.classList.remove("is-wrong"); }, 400);
                    if (slips > 2) {
                        end(false);
                    }
                    return;
                }
                fly(b, place);
                at += 1;
                if (!forced) {
                    sound("tap");
                }
                if (at === places.length) {
                    end(true);
                }
            }

            function fly(b, place) {
                const a = b.getBoundingClientRect();
                const z = place.node.getBoundingClientRect();
                b.disabled = true;
                place.node.textContent = place.letter;
                place.node.classList.add("is-full");
                move(place.node, [
                    { transform: "translate(" + (a.left - z.left) + "px, " + (a.top - z.top) + "px)" },
                    { transform: "none" }
                ], { duration: 260 });
            }

            function end(ok) {
                if (!ok) {
                    // Дописываем слово сами
                    places.slice(at).forEach(function (p) {
                        p.node.textContent = p.letter;
                        p.node.classList.add("is-full", "is-told");
                    });
                }
                tiles.forEach(function (b) { b.disabled = true; });
                answered(t, ok, slips > 0);
                if (ok) {
                    brush("right", slots);
                }
                say(w);
                goOn(ok, foot);
            }

            foot.appendChild(iconBtn("hint-btn", "hint", "Подсказать букву", function () {
                if (play.busy) {
                    return;
                }
                play.hints += 1;
                const c = places[at].letter.toLowerCase();
                const b = tiles.find(function (x) { return !x.disabled && x.textContent.toLowerCase() === c; });
                if (play.hints > places.length / 2) {
                    end(false);
                } else {
                    tap(b);
                }
            }));
            play.keys = function (e) {
                if (e.key.length !== 1 || play.busy) {
                    return false;
                }
                const b = tiles.find(function (x) { return !x.disabled && x.textContent.toLowerCase() === e.key.toLowerCase(); });
                if (b) {
                    tap(b);
                }
                return !!b;
            };
            box.append(slots, pile, foot);
        },

        // Написать слово самому
        write: function (t, box) {
            const w = t.word;
            box.appendChild(ask([w.pic ? picture(w, "ask-pic") : null, el("p", "ask-mean is-main", w.mean)]));
            const form = el("form", "write");
            const input = el("input");
            input.type = "text";
            input.autocomplete = "off";
            input.autocapitalize = "off";
            input.spellcheck = false;
            input.setAttribute("aria-label", "Слово по-английски");
            const go = el("button", "primary-button", "Проверить");
            go.type = "submit";
            const field = el("span", "write-field");
            field.appendChild(input);
            form.append(field, go);
            const truth = el("p", "write-truth");
            const foot = el("div", "task-foot");
            const clean = function (s) { return s.toLowerCase().replace(/[^a-zа-яё]/g, ""); };
            form.addEventListener("submit", function (e) {
                e.preventDefault();
                if (play.busy || !clean(input.value)) {
                    return;
                }
                const far = distance(clean(input.value), clean(w.word));
                const ok = far === 0 || far === 1 && letters(w) > 4;
                answered(t, ok, far > 0);
                input.disabled = go.disabled = true;
                form.classList.add(ok ? "is-right" : "is-wrong");
                if (far) {
                    truth.textContent = w.word;
                }
                brush(ok ? "right" : "wrong", field);
                say(w);
                goOn(ok, foot);
            });
            foot.appendChild(iconBtn("hint-btn", "hint", "Подсказать букву", function () {
                if (play.busy) {
                    return;
                }
                play.hints += 1;
                input.value = w.word.slice(0, Math.min(play.hints, w.word.length));
                input.focus();
            }));
            box.append(form, truth, foot);
            setTimeout(function () { input.focus({ preventScroll: true }); }, 380);
        },

        // Длинный ответ не выбрать и не собрать: вспоминаем и отвечаем честно
        flip: function (t, box) {
            const w = t.word;
            box.appendChild(ask([w.pic ? picture(w, "ask-pic") : null, w.mean ? big(w.mean) : null]));
            const foot = el("div", "task-foot");
            const open = btn("primary-button", "Показать ответ", function () {
                sound("paper");
                const line = wordLine(w);
                line.classList.add("is-answer");
                box.insertBefore(line, foot);
                move(line, [{ transform: "translateY(16px)", opacity: 0 }, { transform: "none", opacity: 1 }]);
                say(w);
                foot.textContent = "";
                foot.append(
                    btn("danger-button", "Не помню", function () { rate(false); }),
                    btn("primary-button", "Помню", function () { rate(true); })
                );
                play.keys = function (e) {
                    if (e.key === "1" || e.key === "2") {
                        rate(e.key === "2");
                        return true;
                    }
                    return false;
                };
                play.skip = null;
            });
            function rate(ok) {
                if (play.busy) {
                    return;
                }
                answered(t, ok);
                nextTask();
            }
            foot.appendChild(open);
            box.appendChild(foot);
            play.skip = function () { open.click(); };
        }
    };

    // Сколько букв надо исправить, чтобы одно слово стало другим
    function distance(a, b) {
        let row = b.split("").map(function (x, i) { return i + 1; });
        row.unshift(0);
        for (let i = 1; i <= a.length; i++) {
            const next = [i];
            for (let j = 1; j <= b.length; j++) {
                next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            }
            row = next;
        }
        return row[b.length];
    }


    /* =====================================================
       7. ИТОГ И ДОРОГА ДО СЛЕДУЮЩЕЙ СТАНЦИИ
       ===================================================== */

    function finishPlay() {
        const p = play;
        const n = p.src.print;
        const ready = !p.src.deck && state.at <= LAST && roadWords.slice(state.at * 6, state.at * 6 + 6).every(known);
        const show = function () {
            p.box.classList.add("is-over");
            p.spot.classList.remove("is-on");
            p.task.textContent = "";
            p.task.className = "task is-result";

            const name = el("div", "bench-name");
            if (!p.src.deck) {
                name.appendChild(el("span", "stamp road-number", n));
            }
            name.appendChild(el("h2", null, p.src.deck ? p.src.deck.name : STATIONS[n].name));
            p.task.appendChild(name);

            const words = p.learned.concat(p.missed.filter(function (w) { return p.learned.indexOf(w) === -1; }));
            if (words.length) {
                const ul = el("ul", "result-words");
                words.slice(0, 12).forEach(function (w) {
                    const li = el("li", p.missed.indexOf(w) !== -1 ? "is-missed" : "");
                    const word = w.english || !w.mean;
                    li.append(el("b", null, word ? w.word : w.mean), el("small", null, word ? w.mean : w.word));
                    ul.appendChild(li);
                });
                p.task.appendChild(ul);
            } else {
                p.task.appendChild(el("p", "result-big", p.right + " из " + (p.right + p.wrong)));
            }

            const foot = el("div", "task-foot");
            const left = ready ? null : plan(source());
            foot.appendChild(btn("secondary-button", "Закончить", stopPlay));
            if (ready) {
                foot.appendChild(btn("primary-button", "Дальше", function () { walkOn(n); }));
            } else if (left.due.length || left.fresh.length) {
                foot.appendChild(btn("primary-button", "Ещё", function () { startPlay(source()); }));
            }
            p.task.appendChild(foot);
            p.keys = null;
            p.skip = function () { foot.lastChild.click(); };
            foot.lastChild.focus({ preventScroll: true });
        };

        const back = setSheet(p.src.deck ? p.src.words[0] : roadWords[n * 6]);
        back.then(function () {
            if (play !== p) {
                return;
            }
            show();
            if (!ready) {
                return;
            }
            // Все шесть красок на месте: печать мастера, и гравюра оживает
            state.done[n] = Date.now();
            state.at = Math.min(n + 1, LAST + 1);
            save();
            const seal = el("span", "master-seal", "\u5b8c");
            p.sheet.appendChild(seal);
            sound("stamp");
            setTimeout(function () { sound("done"); }, 350);
            wait(500).then(function () {
                if (play === p) {
                    p.live = bringToLife(p.sheet, n);
                }
            });
        });
    }

    // Путник идёт по карте, карта едет за ним. После Киото — вся дорога сразу
    function walkOn(from) {
        if (play && play.live) {
            play.live.stop();
        }
        play = null;
        const all = from >= LAST;
        const to = Math.min(from + 1, LAST);
        const box = el("section", "play is-walk" + (all ? " is-all" : ""));
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-label", "Дорога");
        const map = makeMap(all ? 0 : from);
        const man = walker();
        map.inner.appendChild(man);
        put(man, STATIONS[all ? 0 : from].at);
        // Куски дороги склеиваем в одну линию, иначе она рисуется сразу везде
        const path = map.line("way-now", all ? WAY[0] + WAY.slice(1).map(function (d) { return d.replace(/^M[^A-Z]*/, " "); }).join("") : WAY[from]);
        const top = el("div", "play-top");
        top.append(iconBtn("play-icon", "close", "Закончить", stopPlay), el("span", "play-road is-empty"), soundBtn());
        const view = el("div", "walk-view");
        view.appendChild(map.inner);
        box.append(view, top);

        function look(p) {
            const w = map.inner.offsetWidth;
            const h = map.inner.offsetHeight;
            const x = clamp(view.clientWidth / 2 - p.x / MAP_W * w, view.clientWidth - w, 0);
            const y = clamp(view.clientHeight / 2 - p.y / MAP_H * h, view.clientHeight - h, 0);
            map.inner.style.transform = "translate3d(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px, 0)";
        }

        change(function () {
            enter(box);
            look({ x: STATIONS[all ? 0 : from].at[0], y: STATIONS[all ? 0 : from].at[1] });
        });
        window.Prints.load(to);

        const length = path.getTotalLength();
        const time = all ? 9000 : clamp(length * 70, 1500, 3800);
        path.style.strokeDasharray = length;
        path.style.strokeDashoffset = length;
        let begin = 0;
        let steps = 0;
        const go = function (now) {
            if (!box.isConnected) {
                return;
            }
            begin = begin || now;
            const k = calm.matches ? 1 : clamp((now - begin) / time, 0, 1);
            const soft = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            const p = path.getPointAtLength(length * soft);
            const ahead = path.getPointAtLength(Math.min(length, length * soft + 0.6));
            if (Math.abs(ahead.x - p.x) > 0.05) {
                man.style.setProperty("--face", ahead.x < p.x ? 1 : -1);
            }
            put(man, [p.x, p.y]);
            path.style.strokeDashoffset = length * (1 - soft);
            look(p);
            if (Math.floor((now - begin) / 330) > steps && k < 1) {
                steps += 1;
                sound("step");
            }
            if (k < 1) {
                requestAnimationFrame(go);
            } else {
                man.classList.remove("is-walking");
                arrive();
            }
        };
        setTimeout(function () {
            man.classList.add("is-walking");
            requestAnimationFrame(go);
        }, calm.matches ? 0 : 650);

        function arrive() {
            sound("done");
            const card = el("div", "arrive");
            const name = el("div", "bench-name");
            name.append(el("span", "stamp road-number", to), el("h2", null, STATIONS[to].name));
            const foot = el("div", "task-foot");
            const next = all ? btn("primary-button", "Закончить", stopPlay) : btn("primary-button", "В путь", function () { startPlay(source()); });
            if (!all) {
                foot.appendChild(btn("secondary-button", "Закончить", stopPlay));
            }
            foot.appendChild(next);
            card.appendChild(name);
            if (all) {
                card.appendChild(el("p", "result-big", "495 км"));
            }
            card.appendChild(foot);
            box.appendChild(card);
            move(card, [{ transform: "translateY(40px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480 });
            next.focus({ preventScroll: true });
        }
    }


    /* =====================================================
       8. КАРУТА

       Старая японская игра: чтец начинает стих, и нужно первым схватить
       карточку с его концом. Здесь слово открывается по буквам, а соперник
       в маске тоже тянется к карточке. Выигрываешь — он становится быстрее.
       ===================================================== */

    let arena = null;

    function startKaruta() {
        // Чаще зовём слова, которые помнятся хуже
        const pool = shuffle(gamePool()).sort(function (a, b) {
            return window.SRS.recall(memory(a)) - window.SRS.recall(memory(b)) + (Math.random() - 0.5) * 0.3;
        });
        const cards = [];
        pool.forEach(function (w) {
            if (cards.length < 12 && !cards.some(function (x) { return isSimilar(x, w); })) {
                cards.push(w);
            }
        });
        pool.forEach(function (w) {
            if (cards.length < 12 && cards.indexOf(w) === -1 && !cards.some(function (x) { return x.word === w.word || x.mean === w.mean; })) {
                cards.push(w);
            }
        });

        const box = el("section", "play is-karuta");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", "Карута");
        const top = el("div", "play-top");
        top.append(iconBtn("play-icon", "close", "Закончить", stopPlay), el("span", "play-road is-empty"), soundBtn());

        const read = el("div", "reader");
        const rival = el("div", "rival");
        const face = el("img", "rival-face");
        face.src = "art/road/w/12-1.webp";
        face.alt = "";
        const his = el("b", "score", "0");
        rival.append(face, his);
        const me = el("div", "rival is-me");
        const mine = el("b", "score", "0");
        me.append(walker(), mine);
        const word = el("p", "reader-word");
        word.setAttribute("aria-live", "polite");
        const clock = el("span", "reader-time");
        const mid = el("div", "reader-mid");
        mid.append(word, clock);
        read.append(me, mid, rival);

        const floor = el("div", "tatami");
        const game = arena = { my: 0, his: 0, open: null, speed: 4600, lock: 0, over: false };
        const order = shuffle(cards);
        const nodes = new Map();
        shuffle(cards).forEach(function (w) {
            const c = btn("karuta-card" + (w.pic ? "" : " is-text"), null, function () { grab(w, c); });
            if (w.pic) {
                c.appendChild(picture(w, "karuta-pic"));
            }
            c.appendChild(el("span", "karuta-mean", w.mean));
            floor.appendChild(c);
            nodes.set(w, c);
        });
        box.append(top, read, floor);
        change(function () { enter(box); });
        sound("right");
        setTimeout(round, 1300);

        let timers = [];
        function later(f, ms) {
            timers.push(setTimeout(function () {
                if (arena === game) {
                    f();
                }
            }, ms));
        }

        function round() {
            if (arena !== game) {
                return;
            }
            const w = order.shift();
            // Две последние карточки не разыгрываем: там уже нечего искать
            if (!w || order.length < 2) {
                end();
                return;
            }
            game.open = w;
            word.textContent = "";
            word.classList.remove("is-whole");
            const chars = w.word.split("").map(function (c) {
                const s = el("span", null, c === " " ? "\u00a0" : c);
                word.appendChild(s);
                return s;
            });
            say(w);
            chars.forEach(function (s, i) { later(function () { s.classList.add("is-on"); }, 120 + i * 210); });
            const reach = Math.max(1500, game.speed * (0.82 + Math.random() * 0.36)) + chars.length * 40;
            move(clock, [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: reach, easing: "linear" });
            later(function () { take(w, false); }, reach);
        }

        function grab(w, c) {
            if (!game.open || performance.now() < game.lock) {
                return;
            }
            if (w !== game.open) {
                // Не та карточка: рука на секунду замирает
                game.lock = performance.now() + 900;
                sound("wrong");
                c.classList.add("is-wrong");
                floor.classList.add("is-frozen");
                move(c, [{ transform: "none" }, { transform: "rotate(-3deg)" }, { transform: "rotate(3deg)" }, { transform: "none" }], { duration: 260 });
                later(function () {
                    c.classList.remove("is-wrong");
                    floor.classList.remove("is-frozen");
                }, 900);
                return;
            }
            take(w, true);
        }

        function take(w, me) {
            if (game.open !== w) {
                return;
            }
            game.open = null;
            timers.forEach(clearTimeout);
            timers = [];
            floor.classList.remove("is-frozen");
            clock.getAnimations().forEach(function (a) { a.cancel(); });
            word.classList.add("is-whole");
            const c = nodes.get(w);
            game[me ? "my" : "his"] += 1;
            game.speed = clamp(game.speed * (me ? 0.93 : 1.09), 1900, 6500);
            sound(me ? "right" : "wrong");
            c.classList.add(me ? "is-mine" : "is-his");
            brush(me ? "right" : "wrong", c);
            const from = c.getBoundingClientRect();
            const to = (me ? box.querySelector(".rival.is-me") : rival).getBoundingClientRect();
            later(function () {
                sound("paper");
                move(c, [
                    { transform: "none", opacity: 1 },
                    { transform: "translate(" + (to.left + to.width / 2 - from.left - from.width / 2) + "px, " + (to.top + to.height / 2 - from.top - from.height / 2) + "px) scale(0.2) rotate(" + (me ? -12 : 12) + "deg)", opacity: 0.4 }
                ], { duration: 480, easing: "cubic-bezier(0.5, 0, 0.7, 1)" }).then(function () {
                    c.classList.add("is-gone");
                    mine.textContent = game.my;
                    his.textContent = game.his;
                });
            }, 620);
            later(round, 1500);
        }

        function end() {
            game.over = true;
            const card = el("div", "arrive is-score");
            card.appendChild(el("p", "result-big", game.my + " : " + game.his));
            const foot = el("div", "task-foot");
            const again = btn("primary-button", "Ещё раз", startKaruta);
            foot.append(btn("secondary-button", "Закончить", stopPlay), again);
            card.appendChild(foot);
            box.appendChild(card);
            sound(game.my > game.his ? "done" : "stamp");
            move(card, [{ transform: "translateY(40px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480 });
            again.focus({ preventScroll: true });
        }
    }


    /* =====================================================
       9. ПАРЫ

       Каи-авасэ: ракушки расписывали изнутри, и к каждой половинке нужно
       было найти вторую. Здесь на одной слово, на другой картинка.
       ===================================================== */

    const SHELL = "M50 3c3 0 5 1.6 7 3.4C78 10 97 30 97.5 51 98 71 77 81 50 81S2 71 2.5 51C3 30 22 10 43 6.4 45 4.6 47 3 50 3z";

    // Ракушки снаружи разные: основа, лучи, линии роста
    const SHELL_COLORS = [["#d9bf9a", "#8f6a4c", "#7c5a41"], ["#bd9674", "#72503b", "#5f4231"], ["#e8d9bf", "#ab8d6b", "#8d7053"], ["#a89182", "#64504a", "#53413b"]];

    function shell() {
        const c = pick(SHELL_COLORS);
        const s = document.createElementNS(SVG, "svg");
        s.setAttribute("viewBox", "0 0 100 84");
        s.setAttribute("aria-hidden", "true");
        // Линии роста сходятся к замку раковины наверху
        const rings = [0.9, 0.79, 0.67, 0.55, 0.43, 0.31, 0.2].map(function (k) {
            return '<path d="' + SHELL + '" transform="translate(50 6) scale(' + k + ') translate(-50 -6)" stroke-width="' + (1.1 / k).toFixed(2) + '"></path>';
        }).join("");
        s.innerHTML = '<defs><radialGradient id="shell-light" gradientUnits="userSpaceOnUse" cx="50" cy="4" r="84">' +
            '<stop offset="0" stop-color="#3a2418" stop-opacity=".6"></stop><stop offset=".3" stop-color="#3a2418" stop-opacity=".1"></stop>' +
            '<stop offset=".7" stop-color="#fff6e2" stop-opacity=".34"></stop><stop offset="1" stop-color="#3a2418" stop-opacity=".3"></stop></radialGradient>' +
            '<clipPath id="shell-cut"><path d="' + SHELL + '"></path></clipPath></defs>' +
            '<g clip-path="url(#shell-cut)"><rect width="100" height="84" fill="' + c[0] + '"></rect>' +
            '<path d="M50 5L12 84 32 92zM50 5L63 92 85 84z" fill="' + c[1] + '" opacity=".42"></path>' +
            '<g fill="none" stroke="' + c[2] + '" opacity=".5">' + rings + '</g>' +
            '<rect width="100" height="84" fill="url(#shell-light)"></rect></g>' +
            '<path d="' + SHELL + '" fill="none" stroke="' + c[2] + '" stroke-width="1.8"></path>';
        return s;
    }

    function startPairs() {
        const words = [];
        shuffle(gamePool()).forEach(function (w) {
            if (words.length < 6 && !words.some(function (x) { return isSimilar(x, w); })) {
                words.push(w);
            }
        });
        const box = el("section", "play is-pairs");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", "Пары");
        const top = el("div", "play-top");
        const count = el("b", "score", "0");
        const mid = el("span", "play-road is-empty");
        mid.appendChild(count);
        top.append(iconBtn("play-icon", "close", "Закончить", stopPlay), mid, soundBtn());
        const sand = el("div", "sand");
        const game = arena = { open: [], left: words.length, moves: 0 };

        const halves = words.reduce(function (all, w) { return all.concat([{ w: w, word: true }, { w: w, word: false }]); }, []);
        shuffle(halves).forEach(function (h, i) {
            const b = btn("shell", null, function () { turn(h, b); });
            b.setAttribute("aria-label", "Ракушка " + (i + 1));
            const inner = el("span", "shell-inner");
            const shut = el("span", "shell-side is-shut");
            shut.appendChild(shell());
            const open = el("span", "shell-side is-open");
            // Изнутри створка вызолочена и расписана
            const gold = el("span", "shell-gold");
            const inside = el("span", "shell-in" + (h.word ? " is-word" : h.w.pic ? " is-pic" : " is-mean"));
            if (!h.word && h.w.pic) {
                inside.appendChild(picture(h.w, "shell-pic"));
                inside.appendChild(el("small", null, h.w.mean));
            } else {
                inside.appendChild(el("span", null, h.word ? h.w.word : h.w.mean));
            }
            gold.appendChild(inside);
            open.appendChild(gold);
            inner.append(shut, open);
            b.appendChild(inner);
            b.style.setProperty("--tilt", (Math.random() * 10 - 5).toFixed(1) + "deg");
            sand.appendChild(b);
        });
        box.append(top, sand);
        change(function () { enter(box); });
        sound("paper");

        function turn(h, b) {
            if (game.open.length > 1 || b.classList.contains("is-up")) {
                return;
            }
            b.classList.add("is-up");
            b.setAttribute("aria-label", h.word ? h.w.word : h.w.mean);
            sound("tap");
            if (h.word) {
                say(h.w);
            }
            game.open.push({ h: h, b: b });
            if (game.open.length < 2) {
                return;
            }
            game.moves += 1;
            count.textContent = game.moves;
            const a = game.open[0];
            const z = game.open[1];
            if (a.h.w === z.h.w) {
                game.open = [];
                game.left -= 1;
                setTimeout(function () {
                    sound("right");
                    [a.b, z.b].forEach(function (x) {
                        x.classList.add("is-found");
                        x.disabled = true;
                    });
                    if (!game.left && arena === game) {
                        setTimeout(end, 700);
                    }
                }, 420);
            } else {
                setTimeout(function () {
                    [a.b, z.b].forEach(function (x) { x.classList.remove("is-up"); });
                    game.open = [];
                }, 1150);
            }
        }

        function end() {
            if (arena !== game) {
                return;
            }
            const card = el("div", "arrive is-score");
            card.appendChild(el("p", "result-big", game.moves + " " + plural(game.moves, "ход", "хода", "ходов")));
            const foot = el("div", "task-foot");
            const again = btn("primary-button", "Ещё раз", startPairs);
            foot.append(btn("secondary-button", "Закончить", stopPlay), again);
            card.appendChild(foot);
            box.appendChild(card);
            sound("done");
            move(card, [{ transform: "translateY(40px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480 });
            again.focus({ preventScroll: true });
        }
    }


    /* =====================================================
       10. ЗАПУСК
       ===================================================== */

    document.addEventListener("keydown", function (e) {
        if (viewer) {
            if (e.key === "Escape") {
                closePrint();
            } else if (e.key === "ArrowLeft" && viewer.n > 0) {
                openPrint(viewer.n - 1);
            } else if (e.key === "ArrowRight" && viewer.n < Math.min(state.at, LAST)) {
                openPrint(viewer.n + 1);
            }
            return;
        }
        if (!play && !document.querySelector(".play")) {
            return;
        }
        if (e.key === "Escape") {
            stopPlay();
            return;
        }
        if (!play || e.ctrlKey || e.metaKey || e.altKey) {
            return;
        }
        if (e.target.tagName === "INPUT") {
            // Поле уже проверено: Enter ведёт дальше
            if (e.key === "Enter" && play.busy && play.skip) {
                e.preventDefault();
                play.skip();
            }
            return;
        }
        if (play.keys && play.keys(e)) {
            e.preventDefault();
            return;
        }
        if ((e.key === "Enter" || e.key === " ") && play.skip && !e.target.closest("button")) {
            e.preventDefault();
            play.skip();
        }
    });

    // Нажали мимо кнопок после верного ответа: не ждём, сразу дальше
    document.addEventListener("click", function (e) {
        if (play && play.busy && play.skip && e.target.closest(".play-table") && !e.target.closest("button, input")) {
            play.skip();
        }
    });

    window.roadGame = {
        show: function () { return showHome(); },
        // Играть: своей колодой, если дали её номер, иначе тем, что ждёт больше всего
        play: function (id) {
            const decks = window.cardDecks();
            if (id) {
                state.src = decks.some(function (d) { return d.id === id; }) ? id : "road";
            } else {
                let best = { id: "road", due: roadWords.filter(isDue).length };
                decks.forEach(function (d) {
                    const due = deckWords(d).filter(isDue).length;
                    if (due > best.due) {
                        best = { id: d.id, due: due };
                    }
                });
                state.src = best.id;
            }
            save();
            const p = plan(source());
            if (p.due.length || p.fresh.length) {
                startPlay(source());
            } else {
                change(showHome);
            }
        }
    };
})();
