/*
    АККАУНТ: ВХОД ЧЕРЕЗ GOOGLE И ОБЩИЕ ЗАПИСИ НА ТЕЛЕФОНЕ И ПК

    Кнопка «Войти» справа вверху. После входа записи разделов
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
    const KEYS = ["financeData", "financePin", "plansData", "plansClearedV1", "myFlashcardDecks", "readerSettings", "myTests", "testMistakes"];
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
        return !!(
            (fin && hasNumber(fin.months)) ||
            localValue("financePin") ||
            (plans && Array.isArray(plans.items) && plans.items.length) ||
            (Array.isArray(decks) && decks.length) ||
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
    style.textContent = [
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
        ".acc-toast{position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:1002;padding:10px 14px;border-radius:8px;background:var(--gh-canvas-subtle,#151b23);border:1px solid var(--gh-border,#3d444d);color:var(--gh-fg,#f0f6fc);font-size:13px;box-shadow:var(--gh-shadow,0 8px 24px rgba(1,4,9,.8));max-width:90vw}",
        "@media (max-width:640px){.acc-btn .acc-label{display:none}.acc-btn{padding:0 8px}}"
    ].join("");
    document.head.appendChild(style);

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
            button.innerHTML = GOOGLE_ICON + '<span class="acc-label">Войти</span>';
            button.title = "Войти через Google: записи будут общими на телефоне и ПК";
            button.setAttribute("aria-label", "Войти через Google");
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
        p.appendChild(document.createTextNode("Вы вошли как "));
        const b = document.createElement("strong");
        b.textContent = user.email || "аккаунт Google";
        p.appendChild(b);
        menu.appendChild(p);
        const s = document.createElement("p");
        s.textContent = state === "error"
            ? "Не получилось связаться с аккаунтом. Записи сохранены в браузере и уйдут позже."
            : state === "sync"
                ? "Синхронизация…"
                : "Записи общие на всех устройствах, где ты вошёл." + (lastSync ? " Последняя синхронизация в " + new Date(lastSync).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) + "." : "");
        menu.appendChild(s);
        const again = document.createElement("button");
        again.type = "button";
        again.className = "secondary-button";
        again.textContent = "Синхронизировать сейчас";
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
            client.auth.signInWithOAuth({
                provider: "google",
                options: { redirectTo: location.origin + location.pathname }
            }).then(function (r) {
                if (r && r.error) {
                    toast("Вход через Google пока не включён.");
                }
            });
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

    render();

    /* ---------- Запуск ---------- */

    function onSession(session) {
        const before = user && user.id;
        user = session ? session.user : null;
        render();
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
            // сеть и запросы запускаем после обработчика, как советует Supabase
            setTimeout(function () { onSession(session); }, 0);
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

    loadLib();
})();
