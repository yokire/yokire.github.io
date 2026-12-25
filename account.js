/*
    АККАУНТ: РЕГИСТРАЦИЯ ПО ПОЧТЕ И ОБЩИЕ ЗАПИСИ НА ТЕЛЕФОНЕ И ПК

    Кнопка «Войти»: вход и регистрация по почте и паролю (вход
    через Google в проекте Supabase выключен). После входа записи разделов
    («Финансы», «План ТВ», карточки, тесты, настройки читалки и PIN-код
    финансов) хранятся в аккаунте и одинаковы на всех устройствах.
    Без входа всё работает как раньше: записи лежат только в этом
    браузере.

    Как это устроено:
    - Вход и хранение: Supabase (проект yokire's Project), таблица
      site_data, одна строка на раздел. Каждый видит только свои строки.
    - Изменения на странице сразу сохраняются в браузере, а через пару
      секунд уходят в аккаунт. Если связи нет, уйдут при следующем
      открытии сайта.
    - Когда открываешь страницу или возвращаешься на вкладку, сайт
      забирает более новые записи из аккаунта и обновляет страницу.
*/

(function () {
    const SUPABASE_URL = "https://ynfbaomylyabvsxlskjm.supabase.co";
    const SUPABASE_KEY = "sb_publishable_dckvAtttmtNnGTgh7bWv2Q_ZD8mHGDj";
    const LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js";

    // Что хранится в аккаунте (ключи localStorage)
    const KEYS = ["financeData", "financePin", "plansData", "plansClearedV1", "myFlashcardDecks", "roadGame", "readerSettings", "myTests", "testMistakes"];
    const META_KEY = "accountSync";
    const RELOAD_KEY = "accountReloaded";

    const rawSet = Storage.prototype.setItem;
    const rawRemove = Storage.prototype.removeItem;
    const rawGet = Storage.prototype.getItem;

    let client = null;
    let user = null;
    let pushTimer = null;
    let busy = false;
    let lastSync = 0;

    /* ---------- Что уже синхронизировано ---------- */

    // meta.uid — чей аккаунт на этом устройстве
    // meta.synced[key] — время версии из аккаунта, которая сейчас в браузере
    // meta.dirty[key] — запись изменена тут и ещё не ушла в аккаунт
    function readMeta() {
        try {
            const m = JSON.parse(rawGet.call(localStorage, META_KEY)) || {};
            m.synced = m.synced || {};
            m.dirty = m.dirty || {};
            return m;
        } catch (e) {
            return { synced: {}, dirty: {} };
        }
    }

    function writeMeta(m) {
        try {
            rawSet.call(localStorage, META_KEY, JSON.stringify(m));
        } catch (e) {}
    }

    function localValue(key) {
        try {
            return rawGet.call(localStorage, key);
        } catch (e) {
            return null;
        }
    }

    // Есть ли на этом устройстве настоящие записи, а не пустые заготовки
    function hasNumber(x) {
        if (typeof x === "number") {
            return x !== 0;
        }
        if (x && typeof x === "object") {
            return Object.keys(x).some(function (k) { return hasNumber(x[k]); });
        }
        return false;
    }

    function hasLocalData() {
        function parse(k) {
            try {
                return JSON.parse(localValue(k));
            } catch (e) {
                return null;
            }
        }
        const fin = parse("financeData");
        const plans = parse("plansData");
        const decks = parse("myFlashcardDecks");
        const road = parse("roadGame");
        return !!(
            (fin && hasNumber(fin.months)) ||
            localValue("financePin") ||
            (plans && Array.isArray(plans.items) && plans.items.length) ||
            (Array.isArray(decks) && decks.length) ||
            (road && road.mem && Object.keys(road.mem).length) ||
            (Array.isArray(parse("myTests")) && parse("myTests").length)
        );
    }

    // Любое сохранение раздела отмечаем, чтобы отправить его в аккаунт
    function markDirty(key) {
        const m = readMeta();
        if (!m.uid) {
            return;
        }
        m.dirty[key] = Date.now();
        writeMeta(m);
        schedulePush();
    }

    Storage.prototype.setItem = function (key, value) {
        rawSet.call(this, key, value);
        if (this === window.localStorage && KEYS.indexOf(key) !== -1) {
            markDirty(key);
        }
    };

    Storage.prototype.removeItem = function (key) {
        rawRemove.call(this, key);
        if (this === window.localStorage && KEYS.indexOf(key) !== -1) {
            markDirty(key);
        }
    };

    /* ---------- Отправка и получение ---------- */

    function schedulePush() {
        clearTimeout(pushTimer);
        pushTimer = setTimeout(push, 1500);
    }

    function push() {
        if (!client || !user) {
            return Promise.resolve();
        }
        const m = readMeta();
        const keys = Object.keys(m.dirty);
        if (!keys.length) {
            return Promise.resolve();
        }
        const now = new Date().toISOString();
        const upserts = [];
        const deletes = [];
        keys.forEach(function (k) {
            const v = localValue(k);
            if (v === null) {
                deletes.push(k);
            } else {
                upserts.push({ user_id: user.id, key: k, value: v, updated_at: now });
            }
        });
        setState("sync");
        const jobs = [];
        if (upserts.length) {
            jobs.push(client.from("site_data").upsert(upserts, { onConflict: "user_id,key" }));
        }
        if (deletes.length) {
            jobs.push(client.from("site_data").delete().eq("user_id", user.id).in("key", deletes));
        }
        return Promise.all(jobs).then(function (results) {
            const failed = results.find(function (r) { return r && r.error; });
            if (failed) {
                throw failed.error;
            }
            const m2 = readMeta();
            keys.forEach(function (k) {
                // если запись поменялась ещё раз, пока шла отправка, она уйдёт в следующий раз
                if (m2.dirty[k] === m.dirty[k]) {
                    delete m2.dirty[k];
                }
                m2.synced[k] = now;
            });
            writeMeta(m2);
            lastSync = Date.now();
            setState("ok");
        }).catch(function () {
            setState("error");
        });
    }

    // Забрать из аккаунта то, что новее. Возвращает true, если в браузере что-то поменялось
    function pull() {
        return client.from("site_data").select("key, value, updated_at").then(function (res) {
            if (res.error) {
                throw res.error;
            }
            const rows = res.data || [];
            const m = readMeta();
            let changed = false;
            rows.forEach(function (row) {
                if (KEYS.indexOf(row.key) === -1 || m.dirty[row.key]) {
                    return;
                }
                if (m.synced[row.key] !== row.updated_at) {
                    if (localValue(row.key) !== row.value) {
                        rawSet.call(localStorage, row.key, row.value);
                        changed = true;
                    }
                    m.synced[row.key] = row.updated_at;
                }
            });
            // раздела нет в аккаунте, а в браузере он есть: отправим
            const inCloud = {};
            rows.forEach(function (row) { inCloud[row.key] = true; });
            KEYS.forEach(function (k) {
                if (!inCloud[k] && localValue(k) !== null && !m.dirty[k]) {
                    m.dirty[k] = Date.now();
                }
            });
            writeMeta(m);
            lastSync = Date.now();
            return { changed: changed, rows: rows };
        });
    }

    function reloadOnce() {
        // защита от бесконечной перезагрузки
        let last = 0;
        try {
            last = +sessionStorage.getItem(RELOAD_KEY) || 0;
        } catch (e) {}
        if (Date.now() - last < 15000) {
            return;
        }
        try {
            sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        } catch (e) {}
        location.reload();
    }

    function syncNow() {
        if (!client || !user || busy) {
            return Promise.resolve();
        }
        busy = true;
        setState("sync");
        return push().then(pull).then(function (r) {
            return push().then(function () {
                setState("ok");
                if (r.changed) {
                    reloadOnce();
                }
            });
        }).catch(function () {
            setState("error");
        }).then(function () {
            busy = false;
        });
    }

    /* ---------- Первый вход на этом устройстве ---------- */

    function firstSignIn() {
        setState("sync");
        return client.from("site_data").select("key, value, updated_at").then(function (res) {
            if (res.error) {
                throw res.error;
            }
            const rows = (res.data || []).filter(function (r) { return KEYS.indexOf(r.key) !== -1; });
            const local = hasLocalData();

            if (!rows.length) {
                // в аккаунте пусто: записи с этого устройства уходят туда
                startAccount({}, true);
                return push().then(function () {
                    if (local) {
                        toast("Записи с этого устройства сохранены в аккаунт.");
                    }
                });
            }
            if (!local) {
                takeFromAccount(rows);
                return null;
            }
            // и там, и тут есть записи: решает человек
            return askWhichToKeep().then(function (choice) {
                if (choice === "account") {
                    takeFromAccount(rows);
                } else if (choice === "device") {
                    const synced = {};
                    rows.forEach(function (r) { synced[r.key] = r.updated_at; });
                    startAccount(synced, true);
                    // разделы, которых тут нет, убираем и из аккаунта
                    const m = readMeta();
                    rows.forEach(function (r) {
                        if (localValue(r.key) === null) {
                            m.dirty[r.key] = Date.now();
                        }
                    });
                    writeMeta(m);
                    return push().then(function () {
                        toast("В аккаунте теперь записи с этого устройства.");
                    });
                } else {
                    // закрыл окно: выходим, ничего не трогаем
                    return client.auth.signOut();
                }
                return null;
            });
        }).catch(function () {
            setState("error");
        });
    }

    function startAccount(synced, allDirty) {
        const m = { uid: user.id, synced: synced || {}, dirty: {} };
        if (allDirty) {
            KEYS.forEach(function (k) {
                if (localValue(k) !== null) {
                    m.dirty[k] = Date.now();
                }
            });
        }
        writeMeta(m);
    }

    function takeFromAccount(rows) {
        const m = { uid: user.id, synced: {}, dirty: {} };
        KEYS.forEach(function (k) {
            rawRemove.call(localStorage, k);
        });
        rows.forEach(function (r) {
            rawSet.call(localStorage, r.key, r.value);
            m.synced[r.key] = r.updated_at;
        });
        writeMeta(m);
        try {
            sessionStorage.removeItem(RELOAD_KEY);
        } catch (e) {}
        reloadOnce();
    }

    /* ---------- Кнопка и окна ---------- */

    const style = document.createElement("style");
    style.textContent = "@layer base{" + [
        ".acc-wrap{position:relative;display:inline-flex}",
        ".acc-btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:6px;border:1px solid var(--gh-btn-border,#3d444d);background:var(--gh-btn-bg,#212830);color:var(--gh-fg,#f0f6fc);font:inherit;font-size:13px;cursor:pointer;margin-right:8px;white-space:nowrap}",
        ".acc-btn:hover{background:var(--gh-btn-hover,#262c36)}",
        ".acc-btn svg{width:16px;height:16px;flex:none}",
        ".acc-avatar{width:22px;height:22px;border-radius:50%;object-fit:cover;flex:none;background:var(--gh-accent-subtle,rgba(56,139,253,.15));display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600}",
        ".acc-dot{width:8px;height:8px;border-radius:50%;background:var(--gh-fg-muted,#9198a1);flex:none}",
        ".acc-dot.is-ok{background:var(--gh-success,#3fb950)}.acc-dot.is-sync{background:var(--gh-attention,#d29922)}.acc-dot.is-error{background:var(--gh-danger,#f85149)}",
        ".acc-menu{position:absolute;right:8px;top:40px;z-index:1000;min-width:240px;max-width:86vw;padding:12px;border-radius:12px;border:1px solid var(--gh-border,#3d444d);background:var(--gh-canvas-subtle,#151b23);color:var(--gh-fg,#f0f6fc);box-shadow:var(--gh-shadow,0 8px 24px rgba(1,4,9,.8));font-size:13px}",
        ".acc-menu p{margin:0 0 8px;color:var(--gh-fg-muted,#9198a1);line-height:1.4}",
        ".acc-menu strong{color:var(--gh-fg,#f0f6fc);word-break:break-all}",
        ".acc-menu button{width:100%;margin-top:6px}",
        ".acc-modal{position:fixed;inset:0;z-index:1001;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(1,4,9,.6)}",
        ".acc-card{max-width:420px;width:100%;padding:20px;border-radius:12px;border:1px solid var(--gh-border,#3d444d);background:var(--gh-canvas,#0d1117);color:var(--gh-fg,#f0f6fc)}",
        ".acc-card h2{margin:0 0 8px;font-size:18px}.acc-card p{margin:0 0 16px;color:var(--gh-fg-muted,#9198a1);line-height:1.5}",
        ".acc-card .acc-actions{display:flex;flex-direction:column;gap:8px}",
        ".acc-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;margin:0 0 16px;border-radius:12px;background:var(--gh-canvas-subtle,#151b23)}",
        ".acc-tabs button{height:36px;border:0;border-radius:9px;background:transparent;color:var(--gh-fg-muted,#9198a1);font:inherit;font-weight:600;cursor:pointer}",
        ".acc-tabs button[aria-selected=true]{background:var(--gh-canvas,#0d1117);color:var(--gh-fg,#f0f6fc);box-shadow:0 1px 3px rgba(0,0,0,.12)}",
        ".acc-field{display:grid;gap:6px;margin-bottom:12px;font-size:13px;font-weight:600}",
        ".acc-field input{height:42px;padding:0 12px;font:inherit;font-size:15px;font-weight:400}",
        ".acc-err{margin:0 0 12px!important;color:var(--gh-danger,#f85149)!important;font-size:13px}",
        ".acc-ok{margin:0 0 12px!important;color:var(--gh-success,#3fb950)!important;font-size:13px}",
        ".acc-small{font-size:12px!important;margin:12px 0 0!important}",
        ".acc-linkbtn{background:none;border:0;padding:0;color:var(--gh-accent,#4493f8);font:inherit;font-size:13px;cursor:pointer;text-decoration:underline}",
        ".acc-toast{position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:1002;padding:10px 14px;border-radius:8px;background:var(--gh-canvas-subtle,#151b23);border:1px solid var(--gh-border,#3d444d);color:var(--gh-fg,#f0f6fc);font-size:13px;box-shadow:var(--gh-shadow,0 8px 24px rgba(1,4,9,.8));max-width:90vw}",
        "@media (max-width:640px){.acc-btn .acc-label{display:none}.acc-btn{padding:0 8px}}"
    ].join("") + "}";
    document.head.appendChild(style);

    const USER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
    const GOOGLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>';

    const actions = document.querySelector(".gh-header-actions");
    const wrap = document.createElement("div");
    wrap.className = "acc-wrap";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "acc-btn";
    wrap.appendChild(button);
    if (actions) {
        actions.insertBefore(wrap, actions.firstChild);
    }

    let menu = null;
    let state = "idle";

    function setState(s) {
        state = s;
        render();
    }

    function render() {
        button.textContent = "";
        if (!user) {
            button.innerHTML = USER_ICON + '<span class="acc-label">Войти</span>';
            button.title = "Войти или зарегистрироваться: записи будут общими на телефоне и ПК";
            button.setAttribute("aria-label", "Войти или зарегистрироваться");
            return;
        }
        const meta = user.user_metadata || {};
        const pic = meta.avatar_url || meta.picture;
        const name = meta.full_name || meta.name || user.email || "Аккаунт";
        if (pic) {
            const img = document.createElement("img");
            img.className = "acc-avatar";
            img.alt = "";
            img.referrerPolicy = "no-referrer";
            img.src = pic;
            button.appendChild(img);
        } else {
            const a = document.createElement("span");
            a.className = "acc-avatar";
            a.textContent = name.slice(0, 1).toUpperCase();
            button.appendChild(a);
        }
        const dot = document.createElement("span");
        dot.className = "acc-dot is-" + (state === "idle" ? "ok" : state);
        button.appendChild(dot);
        const titles = { ok: "Записи синхронизированы", sync: "Синхронизация…", error: "Не получилось синхронизировать, попробую ещё раз" };
        button.title = titles[state] || titles.ok;
        button.setAttribute("aria-label", "Аккаунт: " + name + ". " + button.title);
        if (menu) {
            fillMenu();
        }
    }

    function fillMenu() {
        menu.textContent = "";
        const p = document.createElement("p");
        const b = document.createElement("strong");
        b.textContent = user.email || "аккаунт Google";
        p.appendChild(b);
        menu.appendChild(p);
        const s = document.createElement("p");
        s.textContent = state === "error"
            ? "Нет связи с аккаунтом. Записи сохранены в браузере и уйдут позже."
            : state === "sync"
                ? "Синхронизация…"
                : lastSync
                    ? "Обновлено в " + new Date(lastSync).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
                    : "";
        menu.appendChild(s);
        const again = document.createElement("button");
        again.type = "button";
        again.className = "secondary-button";
        again.textContent = "Обновить сейчас";
        again.addEventListener("click", function () { syncNow(); });
        menu.appendChild(again);
        const out = document.createElement("button");
        out.type = "button";
        out.className = "secondary-button";
        out.textContent = "Выйти";
        out.addEventListener("click", function () {
            closeMenu();
            push().then(function () { return client.auth.signOut(); });
        });
        menu.appendChild(out);
    }

    function openMenu() {
        menu = document.createElement("div");
        menu.className = "acc-menu";
        fillMenu();
        wrap.appendChild(menu);
        setTimeout(function () {
            document.addEventListener("click", outside);
        }, 0);
    }

    function closeMenu() {
        if (menu) {
            menu.remove();
            menu = null;
        }
        document.removeEventListener("click", outside);
    }

    function outside(e) {
        if (menu && !wrap.contains(e.target)) {
            closeMenu();
        }
    }

    button.addEventListener("click", function () {
        if (!client) {
            toast("Подожди секунду, вход ещё загружается.");
            loadLib();
            return;
        }
        if (!user) {
            openAuth("login");
            return;
        }
        if (menu) {
            closeMenu();
        } else {
            openMenu();
        }
    });

    function toast(text) {
        const t = document.createElement("div");
        t.className = "acc-toast";
        t.setAttribute("role", "status");
        t.textContent = text;
        document.body.appendChild(t);
        setTimeout(function () { t.remove(); }, 4000);
    }

    function askWhichToKeep() {
        return new Promise(function (resolve) {
            const modal = document.createElement("div");
            modal.className = "acc-modal";
            modal.innerHTML = '<div class="acc-card" role="dialog" aria-modal="true" aria-labelledby="accAskTitle">' +
                '<h2 id="accAskTitle">Какие записи оставить?</h2>' +
                '<p>В аккаунте уже есть записи, и на этом устройстве тоже. Выбери, какие будут общими. Другие на этом устройстве заменятся.</p>' +
                '<div class="acc-actions">' +
                '<button type="button" class="primary-button" data-c="account">Взять из аккаунта</button>' +
                '<button type="button" class="secondary-button" data-c="device">Оставить с этого устройства</button>' +
                '<button type="button" class="secondary-button" data-c="cancel">Отмена, не входить</button>' +
                '</div></div>';
            modal.addEventListener("click", function (e) {
                const c = e.target.getAttribute && e.target.getAttribute("data-c");
                if (c) {
                    modal.remove();
                    resolve(c);
                }
            });
            document.body.appendChild(modal);
        });
    }


    /* ---------- Вход и регистрация по почте и паролю ---------- */

    // Пароль вводит сам человек, сайт его не хранит: его проверяет Supabase.
    // После регистрации Supabase присылает письмо со ссылкой: пока почта
    // не подтверждена, войти нельзя.
    const AUTH_ERRORS = [
        [/invalid login credentials/i, "Неверная почта или пароль."],
        [/email not confirmed/i, "Почта ещё не подтверждена. Откройте письмо от Supabase и нажмите ссылку в нём."],
        [/already registered|already been registered|user already exists/i, "Эта почта уже зарегистрирована. Войдите на вкладке «Вход»."],
        [/password should be at least|weak password|password is too weak/i, "Пароль слишком простой. Нужно не меньше 8 знаков, лучше с буквами и цифрами."],
        [/rate limit|too many|security purposes/i, "Слишком много попыток. Подождите немного и попробуйте снова."],
        [/invalid email|unable to validate email/i, "Почта написана с ошибкой."],
        [/failed to fetch|network/i, "Нет связи с сервером. Проверьте интернет."]
    ];

    function authError(err) {
        const text = (err && (err.message || err.msg)) || "";
        for (let i = 0; i < AUTH_ERRORS.length; i++) {
            if (AUTH_ERRORS[i][0].test(text)) {
                return AUTH_ERRORS[i][1];
            }
        }
        return "Не получилось. " + (text ? "Ответ сервера: " + text : "Попробуйте ещё раз.");
    }

    let authModal = null;
    let lastEmail = "";

    function closeAuth() {
        if (authModal) {
            authModal.remove();
            authModal = null;
        }
    }

    function field(label, type, name, auto) {
        return '<label class="acc-field">' + label +
            '<input type="' + type + '" name="' + name + '" autocomplete="' + auto + '" required></label>';
    }

    function openAuth(mode) {
        closeMenu();
        closeAuth();
        if (!client) {
            toast("Подожди секунду, вход ещё загружается.");
            loadLib();
            return;
        }
        authModal = document.createElement("div");
        authModal.className = "acc-modal";
        const card = document.createElement("div");
        card.className = "acc-card";
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-modal", "true");
        authModal.appendChild(card);

        function draw(m, note) {
            mode = m;
            let html = "";
            if (m === "reset") {
                html = '<h2>Восстановить пароль</h2>' +
                    '<form novalidate>' + field("Почта", "email", "email", "email") +
                    '<p class="acc-err" hidden></p><div class="acc-actions">' +
                    '<button type="submit" class="primary-button">Отправить письмо</button>' +
                    '<button type="button" class="secondary-button" data-go="login">Назад ко входу</button></div></form>';
            } else if (m === "newpass") {
                html = '<h2>Новый пароль</h2>' +
                    '<form novalidate>' + field("Новый пароль, не меньше 8 знаков", "password", "password", "new-password") +
                    field("Повторите пароль", "password", "repeat", "new-password") +
                    '<p class="acc-err" hidden></p><div class="acc-actions">' +
                    '<button type="submit" class="primary-button">Сохранить пароль</button></div></form>';
            } else {
                const reg = m === "register";
                html = '<div class="acc-tabs" role="tablist">' +
                    '<button type="button" role="tab" data-go="login" aria-selected="' + !reg + '">Вход</button>' +
                    '<button type="button" role="tab" data-go="register" aria-selected="' + reg + '">Регистрация</button></div>' +
                    '<form novalidate>' + field("Почта", "email", "email", "email") +
                    field(reg ? "Пароль, не меньше 8 знаков" : "Пароль", "password", "password", reg ? "new-password" : "current-password") +
                    (reg ? field("Повторите пароль", "password", "repeat", "new-password") : "") +
                    '<p class="acc-err" hidden></p><div class="acc-actions">' +
                    '<button type="submit" class="primary-button">' + (reg ? "Зарегистрироваться" : "Войти") + '</button>' +
                    '<button type="button" class="secondary-button" data-go="close">Отмена</button></div>' +
                    (reg ? "" : '<p class="acc-small"><button type="button" class="acc-linkbtn" data-go="reset">Забыли пароль?</button></p>') +
                    '</form>';
            }
            card.innerHTML = html;
            const err = card.querySelector(".acc-err");
            if (note) {
                err.textContent = note;
                err.className = "acc-ok";
                err.hidden = false;
            }
            const mail = card.querySelector('input[name="email"]');
            if (mail && lastEmail) {
                mail.value = lastEmail;
            }
            const first = card.querySelector(mail && lastEmail ? 'input[name="password"]' : "input");
            if (first) {
                first.focus();
            }
            card.querySelector("form").addEventListener("submit", function (e) {
                e.preventDefault();
                submit(this, err);
            });
        }

        function fail(err, text) {
            err.className = "acc-err";
            err.textContent = text;
            err.hidden = false;
        }

        function submit(form, err) {
            const email = form.email ? form.email.value.trim() : "";
            if (email) {
                lastEmail = email;
            }
            const pass = form.password ? form.password.value : "";
            const repeat = form.repeat ? form.repeat.value : "";
            const btn = form.querySelector('button[type="submit"]');
            err.hidden = true;

            if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                fail(err, "Напишите почту полностью, например name@mail.ru.");
                return;
            }
            if ((mode === "register" || mode === "newpass") && pass.length < 8) {
                fail(err, "Пароль должен быть не меньше 8 знаков.");
                return;
            }
            if ((mode === "register" || mode === "newpass") && pass !== repeat) {
                fail(err, "Пароли не совпадают.");
                return;
            }
            if (mode === "login" && !pass) {
                fail(err, "Введите пароль.");
                return;
            }

            btn.disabled = true;
            let job;
            if (mode === "login") {
                job = client.auth.signInWithPassword({ email: email, password: pass });
            } else if (mode === "register") {
                job = client.auth.signUp({
                    email: email,
                    password: pass,
                    options: { emailRedirectTo: location.origin + location.pathname }
                });
            } else if (mode === "reset") {
                job = client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
            } else {
                job = client.auth.updateUser({ password: pass });
            }

            job.then(function (r) {
                btn.disabled = false;
                if (r && r.error) {
                    fail(err, authError(r.error));
                    return;
                }
                if (mode === "register") {
                    if (r.data && r.data.session) {
                        closeAuth();
                        toast("Аккаунт создан, вы вошли.");
                    } else {
                        draw("login", "Аккаунт создан. На " + email + " пришло письмо: нажмите ссылку в нём, потом войдите здесь. Письмо может попасть в «Спам».");
                    }
                } else if (mode === "reset") {
                    draw("login", "Если такой аккаунт есть, на " + email + " пришло письмо со ссылкой для нового пароля.");
                } else if (mode === "newpass") {
                    closeAuth();
                    toast("Новый пароль сохранён.");
                } else {
                    closeAuth();
                    toast("Вы вошли.");
                }
            }).catch(function (e) {
                btn.disabled = false;
                fail(err, authError(e));
            });
        }

        card.addEventListener("click", function (e) {
            const go = e.target.getAttribute && e.target.getAttribute("data-go");
            if (go === "close") {
                closeAuth();
            } else if (go) {
                draw(go);
            }
        });
        authModal.addEventListener("click", function (e) {
            if (e.target === authModal && mode !== "newpass") {
                closeAuth();
            }
        });
        document.body.appendChild(authModal);
        draw(mode);
    }

    document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && authModal) {
            closeAuth();
        }
    });

    render();

    /* ---------- Запуск ---------- */

    function onSession(session) {
        const before = user && user.id;
        user = session ? session.user : null;
        render();
        // Другие разделы (например «Квиз») узнают, что человек вошёл или вышел
        if ((user && user.id) !== before) {
            window.dispatchEvent(new Event("accountchange"));
        }
        if (!user) {
            const m = readMeta();
            if (m.uid) {
                writeMeta({ synced: {}, dirty: {} });
            }
            return;
        }
        if (before === user.id) {
            return;
        }
        const m = readMeta();
        if (m.uid !== user.id) {
            firstSignIn();
        } else {
            syncNow();
        }
    }

    function start() {
        if (client || !window.supabase || !window.supabase.createClient) {
            return;
        }
        client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
        client.auth.onAuthStateChange(function (event, session) {

            // Открыли ссылку из письма «новый пароль»: спрашиваем новый пароль
            if (event === "PASSWORD_RECOVERY") {
                setTimeout(function () { openAuth("newpass"); }, 0);
            }
            // сеть и запросы запускаем после обработчика, как советует Supabase
            setTimeout(function () {
                onSession(session);
                if (event === "INITIAL_SESSION") {
                    ready = true;
                    window.dispatchEvent(new Event("accountchange"));
                }
            }, 0);
        });
        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "visible" && user && Date.now() - lastSync > 20000) {
                syncNow();
            }
        });
        window.addEventListener("pagehide", function () {
            if (user) {
                push();
            }
        });
    }

    let loading = false;
    let ready = false;

    function loadLib() {
        if (window.supabase || loading) {
            start();
            return;
        }
        loading = true;
        const s = document.createElement("script");
        s.src = LIB;
        s.async = true;
        s.onload = start;
        s.onerror = function () {
            loading = false;
        };
        document.head.appendChild(s);
    }

    // Для проверок: window.__account
    window.__account = { sync: syncNow, keys: KEYS };

    // Для других разделов: тот же вход, без второго подключения к Supabase.
    // ready() — подключение готово и уже известно, вошёл ли человек
    window.siteAccount = {
        client: function () { return client; },
        user: function () { return user; },
        ready: function () { return ready; },
        open: function (mode) { openAuth(mode || "login"); }
    };

    loadLib();
})();
