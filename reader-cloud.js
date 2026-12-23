/*
    ЧИТАЛКА ПОД PIN И КНИГИ НА ВСЕХ УСТРОЙСТВАХ

    Страница «Книги» открывается только после PIN-кода (от 8 знаков).
    PIN проверяет сервер (Supabase, проект yokire's Project), а не браузер:
    в браузере его нет даже в виде отпечатка. После 5 неверных попыток
    с одного адреса (или 20 со всех) вход закрывается на 15 минут.

    После входа книги, место, где остановился, и закладки хранятся
    в облаке. На другом устройстве вводишь тот же PIN, книги скачиваются
    сами, и книга открывается там, где ты остановился.

    Устройство помнит вход 60 дней. Кнопка «Закрыть читалку» выходит
    на этом устройстве. Книга больше 50 МБ остаётся только на том
    устройстве, куда её загрузили.

    Как устроено:
    - функции reader_* в базе (вход, список книг, сохранение);
    - функция reader-files выдаёт короткие ссылки на файл книги
      в закрытой корзине reader-books;
    - books.js работает с книгами через ReaderCloud.wrap(localDb),
      поэтому каждое сохранение книги само уходит в облако.
*/

(function () {
    "use strict";

    const URL_BASE = "https://ynfbaomylyabvsxlskjm.supabase.co";
    const KEY = "sb_publishable_dckvAtttmtNnGTgh7bWv2Q_ZD8mHGDj";
    const TOKEN_KEY = "readerToken";
    const MAX_FILE = 50 * 1024 * 1024;
    const SKIP = { file: 1, cover: 1, cloudAt: 1, cloudLocal: 1 };

    let token = null;
    let localDb = null;
    let onlineOk = false;
    const pushTimers = {};
    const coverCache = {};
    let lastPull = 0;

    function readToken() {
        try {
            const t = localStorage.getItem(TOKEN_KEY);
            return /^[a-f0-9]{64}$/.test(t || "") ? t : null;
        } catch (e) {
            return null;
        }
    }

    function saveToken(t) {
        try {
            if (t) {
                localStorage.setItem(TOKEN_KEY, t);
            } else {
                localStorage.removeItem(TOKEN_KEY);
            }
        } catch (e) {}
    }

    /* ---------- Запросы к серверу ---------- */

    function rpc(name, args) {
        return fetch(URL_BASE + "/rest/v1/rpc/" + name, {
            method: "POST",
            headers: { "apikey": KEY, "Content-Type": "application/json" },
            body: JSON.stringify(args || {})
        }).then(function (r) {
            return r.text().then(function (text) {
                let data = null;
                try {
                    data = text ? JSON.parse(text) : null;
                } catch (e) {
                    data = text;
                }
                if (!r.ok) {
                    const msg = (data && data.message) || "";
                    const err = new Error(msg || "http " + r.status);
                    err.code = /reader_auth/.test(msg) ? "auth"
                        : /reader_locked/.test(msg) ? "locked"
                            : /reader_pin_short/.test(msg) ? "short"
                                : /reader_pin_exists/.test(msg) ? "exists"
                                    : "server";
                    throw err;
                }
                return data;
            });
        }, function () {
            const err = new Error("offline");
            err.code = "offline";
            throw err;
        });
    }

    function files(action, id) {
        return fetch(URL_BASE + "/functions/v1/reader-files", {
            method: "POST",
            headers: { "apikey": KEY, "Content-Type": "application/json" },
            body: JSON.stringify({ token: token, action: action, id: id })
        }).then(function (r) {
            return r.json().then(function (j) {
                if (!r.ok) {
                    const err = new Error(j && j.error || "files");
                    err.code = r.status === 401 ? "auth" : "server";
                    throw err;
                }
                return j;
            });
        });
    }

    // Если сервер сказал, что вход устарел, снова просим PIN
    function guard(p) {
        return p.catch(function (err) {
            if (err && err.code === "auth") {
                saveToken(null);
                token = null;
                showLock();
            }
            throw err;
        });
    }

    /* ---------- Книга ↔ облако ---------- */

    function blobToDataUrl(blob) {
        return new Promise(function (resolve) {
            const r = new FileReader();
            r.onload = function () { resolve(r.result); };
            r.onerror = function () { resolve(null); };
            r.readAsDataURL(blob);
        });
    }

    function dataUrlToBlob(url) {
        if (typeof url !== "string" || url.indexOf("data:") !== 0) {
            return null;
        }
        const parts = url.split(",");
        const mime = (/data:([^;]+)/.exec(parts[0]) || [])[1] || "image/jpeg";
        const bin = atob(parts[1] || "");
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        return new Blob([bytes], { type: mime });
    }

    function metaOf(book) {
        const meta = {};
        Object.keys(book).forEach(function (k) {
            if (!SKIP[k]) {
                meta[k] = book[k];
            }
        });
        if (!book.cover) {
            return Promise.resolve(meta);
        }
        if (coverCache[book.id]) {
            meta.coverData = coverCache[book.id];
            return Promise.resolve(meta);
        }
        return blobToDataUrl(book.cover).then(function (d) {
            if (d && d.length < 300000) {
                coverCache[book.id] = d;
                meta.coverData = d;
            }
            return meta;
        });
    }

    function bookFromCloud(row, file) {
        const m = row.meta || {};
        const book = {};
        Object.keys(m).forEach(function (k) {
            if (k !== "coverData") {
                book[k] = m[k];
            }
        });
        book.id = row.id;
        book.file = file;
        book.cover = dataUrlToBlob(m.coverData);
        if (m.coverData) {
            coverCache[row.id] = m.coverData;
        }
        book.cloudAt = row.updated_at;
        return book;
    }

    // Отправить книгу в облако: сначала описание, потом файл, если его там ещё нет
    function pushBook(book, needFile) {
        if (!token || !book || book.cloudLocal === "big") {
            return Promise.resolve();
        }
        return metaOf(book).then(function (meta) {
            return guard(rpc("reader_save_book", { p_token: token, p_id: book.id, p_meta: meta, p_size: book.size || 0 }));
        }).then(function (ts) {
            const job = needFile && book.file
                ? uploadFile(book)
                : Promise.resolve();
            return job.then(function () {
                book.cloudAt = ts;
                return localDb.put(book);
            });
        }).then(function () {
            onlineOk = true;
        }).catch(function () {
            // не вышло: попробуем при следующей синхронизации
        });
    }

    function uploadFile(book) {
        if ((book.size || book.file.size) > MAX_FILE) {
            book.cloudLocal = "big";
            return Promise.resolve();
        }
        return guard(files("upload", book.id)).then(function (j) {
            return fetch(j.url, {
                method: "PUT",
                headers: { "Content-Type": book.type === "pdf" ? "application/pdf" : "application/epub+zip", "x-upsert": "true" },
                body: book.file
            });
        }).then(function (r) {
            if (!r.ok) {
                throw new Error("upload");
            }
            return guard(rpc("reader_file_saved", { p_token: token, p_id: book.id }));
        });
    }

    function downloadFile(row) {
        return guard(files("download", row.id)).then(function (j) {
            return fetch(j.url);
        }).then(function (r) {
            if (!r.ok) {
                throw new Error("download");
            }
            return r.blob();
        }).then(function (blob) {
            const type = row.meta && row.meta.type === "pdf" ? "application/pdf" : "application/epub+zip";
            return blob.type ? blob : new Blob([blob], { type: type });
        });
    }

    function schedulePush(book) {
        clearTimeout(pushTimers[book.id]);
        pushTimers[book.id] = setTimeout(function () {
            delete pushTimers[book.id];
            pushBook(book, false);
        }, 2500);
    }

    /* ---------- Синхронизация полки ---------- */

    // Возвращает true, если книги на устройстве поменялись
    function sync(status) {
        if (!token) {
            return Promise.resolve(false);
        }
        lastPull = Date.now();
        return Promise.all([guard(rpc("reader_books", { p_token: token })), localDb.all()]).then(function (res) {
            onlineOk = true;
            const rows = res[0] || [];
            const local = {};
            res[1].forEach(function (b) { local[b.id] = b; });
            const inCloud = {};
            let changed = false;
            const jobs = [];

            rows.forEach(function (row) {
                inCloud[row.id] = row;
                const mine = local[row.id];
                if (row.deleted) {
                    // удалили на другом устройстве
                    if (mine && mine.cloudAt) {
                        changed = true;
                        jobs.push(localDb.remove(row.id));
                    }
                    return;
                }
                if (!mine) {
                    if (!row.has_file) {
                        return;
                    }
                    if (status) {
                        status("Скачиваю «" + ((row.meta && row.meta.title) || "книгу") + "»…");
                    }
                    jobs.push(downloadFile(row).then(function (file) {
                        changed = true;
                        return localDb.put(bookFromCloud(row, file));
                    }).catch(function () {}));
                    return;
                }
                if (pushTimers[row.id]) {
                    return; // тут есть свежие изменения, они уйдут сами
                }
                if (mine.cloudAt !== row.updated_at && row.meta && Object.keys(row.meta).length) {
                    // в облаке новее: место чтения, закладки, название
                    const fresh = bookFromCloud(row, mine.file);
                    if (!fresh.cover && mine.cover) {
                        fresh.cover = mine.cover;
                    }
                    changed = changed || fresh.page !== mine.page || fresh.progress !== mine.progress || fresh.anchor !== mine.anchor || fresh.title !== mine.title;
                    jobs.push(localDb.put(fresh));
                }
                if (!row.has_file && mine.file && mine.cloudLocal !== "big") {
                    jobs.push(pushBook(mine, true));
                }
            });

            // книги, которых в облаке ещё нет
            Object.keys(local).forEach(function (id) {
                if (!inCloud[id] && local[id].cloudLocal !== "big") {
                    if (local[id].cloudAt) {
                        return;
                    }
                    if (status) {
                        status("Отправляю «" + local[id].title + "» в облако…");
                    }
                    jobs.push(pushBook(local[id], true));
                }
            });

            return Promise.all(jobs).then(function () { return changed; });
        }).catch(function (err) {
            if (err && err.code === "offline") {
                onlineOk = false;
            }
            return false;
        });
    }

    /* ---------- Обёртка над книгами в браузере ---------- */

    function wrap(db) {
        localDb = db;
        return {
            all: function () { return db.all(); },
            get: function (id) {
                // перед открытием книги быстро берём место чтения с других устройств
                if (!token || Date.now() - lastPull < 5000) {
                    return db.get(id);
                }
                const timeout = new Promise(function (resolve) { setTimeout(resolve, 3000); });
                return Promise.race([sync(), timeout]).then(function () { return db.get(id); });
            },
            put: function (book) {
                const isNew = !book.cloudAt;
                return db.put(book).then(function (r) {
                    if (token) {
                        if (isNew) {
                            pushBook(book, true);
                        } else {
                            schedulePush(book);
                        }
                    }
                    return r;
                });
            },
            remove: function (id) {
                return db.remove(id).then(function (r) {
                    if (token) {
                        clearTimeout(pushTimers[id]);
                        delete pushTimers[id];
                        guard(rpc("reader_delete_book", { p_token: token, p_id: id })).then(function () {
                            return files("delete", id);
                        }).catch(function () {});
                    }
                    return r;
                });
            }
        };
    }

    /* ---------- Окно PIN ---------- */

    const style = document.createElement("style");
    style.textContent = [
        ".rl-lock{position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--gh-canvas,#0d1117)}",
        ".rl-card{width:100%;max-width:380px;padding:24px;border-radius:12px;border:1px solid var(--gh-border,#3d444d);background:var(--gh-canvas-subtle,#151b23);color:var(--gh-fg,#f0f6fc)}",
        ".rl-card h2{margin:0 0 8px;font-size:20px}.rl-card p{margin:0 0 16px;color:var(--gh-fg-muted,#9198a1);line-height:1.5;font-size:14px}",
        ".rl-card label{display:block;margin:0 0 6px;font-size:13px;font-weight:600}",
        ".rl-card input{width:100%;box-sizing:border-box;margin:0 0 12px;padding:10px 12px;border-radius:6px;border:1px solid var(--gh-border,#3d444d);background:var(--gh-canvas,#0d1117);color:var(--gh-fg,#f0f6fc);font:inherit;font-size:16px}",
        ".rl-card .rl-error{color:var(--gh-danger,#f85149);margin:0 0 12px;font-size:13px}",
        ".rl-card button{width:100%}",
        ".rl-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px;font-size:13px;color:var(--gh-fg-muted,#9198a1)}",
        ".rl-bar .rl-dot{width:8px;height:8px;border-radius:50%;background:var(--gh-success,#3fb950)}",
        ".rl-bar .rl-dot.is-off{background:var(--gh-attention,#d29922)}",
        ".rl-bar button{margin-left:auto}"
    ].join("");
    document.head.appendChild(style);

    let lockEl = null;
    let resolveUnlock = null;

    function showLock() {
        if (lockEl) {
            return;
        }
        lockEl = document.createElement("div");
        lockEl.className = "rl-lock";
        lockEl.innerHTML = '<form class="rl-card" novalidate>' +
            '<h2 class="rl-title">Читалка закрыта</h2>' +
            '<p class="rl-text">Проверяю…</p>' +
            '<div class="rl-fields" hidden>' +
            '<label for="rlPin">PIN-код</label>' +
            '<input id="rlPin" type="password" autocomplete="current-password" minlength="8" maxlength="64">' +
            '<div class="rl-repeat" hidden><label for="rlPin2">Ещё раз</label>' +
            '<input id="rlPin2" type="password" autocomplete="new-password" minlength="8" maxlength="64"></div>' +
            '<p class="rl-error" hidden></p>' +
            '<button class="primary-button" type="submit">Открыть</button>' +
            '</div></form>';
        document.body.appendChild(lockEl);
        const form = lockEl.querySelector("form");
        const text = lockEl.querySelector(".rl-text");
        const fields = lockEl.querySelector(".rl-fields");
        const repeat = lockEl.querySelector(".rl-repeat");
        const pin = lockEl.querySelector("#rlPin");
        const pin2 = lockEl.querySelector("#rlPin2");
        const error = lockEl.querySelector(".rl-error");
        const submit = lockEl.querySelector("button");
        let setup = false;

        function fail(t) {
            error.textContent = t;
            error.hidden = false;
        }

        function ready(hasPin) {
            setup = !hasPin;
            fields.hidden = false;
            repeat.hidden = !setup;
            lockEl.querySelector(".rl-title").textContent = setup ? "Придумай PIN для читалки" : "Читалка закрыта";
            text.textContent = setup
                ? "От 8 знаков, можно буквы и цифры. С этим PIN читалка откроется на любом устройстве, а книги и место, где ты остановился, будут общими."
                : "Введи PIN, чтобы открыть книги. Это устройство запомнит вход на 60 дней.";
            pin.autocomplete = setup ? "new-password" : "current-password";
            submit.textContent = setup ? "Сохранить PIN" : "Открыть";
            pin.focus();
        }

        rpc("reader_status").then(function (s) {
            ready(!!(s && s.has_pin));
        }).catch(function () {
            text.textContent = "Нет связи с сервером. Проверь интернет и обнови страницу.";
        });

        form.addEventListener("submit", function (e) {
            e.preventDefault();
            error.hidden = true;
            const v = pin.value;
            if (v.length < 8) {
                fail("PIN должен быть не короче 8 знаков.");
                return;
            }
            if (setup && v !== pin2.value) {
                fail("PIN в двух полях не совпадает.");
                return;
            }
            submit.disabled = true;
            rpc(setup ? "reader_setup" : "reader_login", { p_pin: v }).then(function (t) {
                submit.disabled = false;
                if (!t) {
                    pin.value = "";
                    fail("Неверный PIN.");
                    return;
                }
                token = t;
                saveToken(t);
                lockEl.remove();
                lockEl = null;
                if (resolveUnlock) {
                    resolveUnlock();
                    resolveUnlock = null;
                }
            }).catch(function (err) {
                submit.disabled = false;
                if (err.code === "locked") {
                    fail("Слишком много неверных попыток. Попробуй через 15 минут.");
                } else if (err.code === "exists") {
                    ready(true);
                    fail("PIN уже есть. Введи его.");
                } else if (err.code === "offline") {
                    fail("Нет связи с сервером. Проверь интернет.");
                } else {
                    fail("Не получилось. Попробуй ещё раз.");
                }
            });
        });
    }

    function addBar(renderShelf) {
        const head = document.querySelector(".books-head");
        if (!head || document.querySelector(".rl-bar")) {
            return;
        }
        const bar = document.createElement("div");
        bar.className = "rl-bar";
        const dot = document.createElement("span");
        dot.className = "rl-dot" + (onlineOk ? "" : " is-off");
        const label = document.createElement("span");
        label.textContent = onlineOk ? "Книги общие на всех устройствах" : "Нет связи: книги пока только на этом устройстве";
        const out = document.createElement("button");
        out.type = "button";
        out.className = "secondary-button small-button";
        out.textContent = "Закрыть читалку";
        out.addEventListener("click", function () {
            const t = token;
            token = null;
            saveToken(null);
            rpc("reader_logout", { p_token: t }).catch(function () {}).then(function () {
                location.reload();
            });
        });
        bar.appendChild(dot);
        bar.appendChild(label);
        bar.appendChild(out);
        head.parentNode.insertBefore(bar, head.nextSibling);
        bar.refresh = function () {
            dot.className = "rl-dot" + (onlineOk ? "" : " is-off");
            label.textContent = onlineOk ? "Книги общие на всех устройствах" : "Нет связи: книги пока только на этом устройстве";
        };
    }

    /* ---------- Запуск ---------- */

    // books.js вызывает start: сначала PIN, потом книги с облака, потом полка
    function start(db, renderShelf, status) {
        localDb = localDb || db;
        token = readToken();
        const unlocked = token
            ? rpc("reader_token_ok", { p_token: token }).then(function (ok) {
                if (!ok) {
                    saveToken(null);
                    token = null;
                }
            }, function () {
                // нет связи, но устройство уже входило: книги на нём открываем
            })
            : Promise.resolve();

        return unlocked.then(function () {
            if (token) {
                return null;
            }
            return new Promise(function (resolve) {
                resolveUnlock = resolve;
                showLock();
            });
        }).then(function () {
            return renderShelf();
        }).then(function () {
            return sync(status);
        }).then(function (changed) {
            addBar(renderShelf);
            if (status) {
                status("");
            }
            document.addEventListener("visibilitychange", function () {
                if (document.visibilityState === "visible" && token && Date.now() - lastPull > 15000) {
                    sync().then(function (c) {
                        const bar = document.querySelector(".rl-bar");
                        if (bar && bar.refresh) {
                            bar.refresh();
                        }
                        if (c && document.getElementById("reader") && document.getElementById("reader").hidden) {
                            renderShelf();
                        }
                    });
                }
            });
            return changed ? renderShelf() : null;
        });
    }

    function active() {
        return !!token;
    }

    // Сразу закрываем страницу, пока не ясно, вошёл ли человек
    if (!readToken()) {
        if (document.body) {
            showLock();
        } else {
            document.addEventListener("DOMContentLoaded", showLock);
        }
    }

    window.ReaderCloud = { wrap: wrap, start: start, active: active };
})();
