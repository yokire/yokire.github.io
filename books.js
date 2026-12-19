/*
    ЧИТАТЬ КНИГУ (страница «Экспериментальный»)

    Что здесь происходит:
    1. Кнопка «Загрузить книгу» принимает файлы ePub и PDF.
    2. Книга сохраняется только в этом браузере (IndexedDB).
       На сервер и в интернет файлы не отправляются.
    3. На полке книга стоит с обложкой:
       - ePub: обложка из самой книги;
       - PDF: первая страница;
       - если обложки нет, рисуется своя с названием.
    4. При нажатии открывается читалка: страницы листаются
       как в настоящей книге. На широком экране разворот
       из двух страниц, на телефоне одна страница.
       Сайт запоминает, на какой странице вы остановились.

    Чужие библиотеки (грузятся с cdn.jsdelivr.net только когда нужны):
    - StPageFlip (page-flip) 2.0.7, лицензия MIT, листание страниц
      https://github.com/Nodlik/StPageFlip
    - PDF.js (pdfjs-dist) 4.10.38, лицензия Apache-2.0, показ PDF
      https://github.com/mozilla/pdf.js
    - JSZip 3.10.1, лицензия MIT (или GPLv3 на выбор), открывает ePub
      (ePub внутри обычный zip-архив) https://github.com/Stuk/jszip
*/

(function () {
    "use strict";

    const LIBS = {
        pageFlip: "https://cdn.jsdelivr.net/npm/page-flip@2.0.7/dist/js/page-flip.browser.js",
        jszip: "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
        pdf: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs",
        pdfWorker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs"
    };

    // Самый большой файл, который можно загрузить
    const MAX_SIZE = 150 * 1024 * 1024;

    const els = {
        addButton: document.getElementById("addBookButton"),
        input: document.getElementById("bookInput"),
        shelf: document.getElementById("bookShelf"),
        message: document.getElementById("booksMessage"),
        reader: document.getElementById("reader"),
        readerTitle: document.getElementById("readerTitle"),
        readerCount: document.getElementById("readerCount"),
        stage: document.getElementById("readerStage"),
        status: document.getElementById("readerStatus"),
        close: document.getElementById("readerClose"),
        prev: document.getElementById("readerPrev"),
        next: document.getElementById("readerNext")
    };

    if (!els.shelf) {
        return;
    }

    /* =====================================================
       ЗАГРУЗКА ЧУЖИХ БИБЛИОТЕК
       ===================================================== */

    const loaded = {};

    function loadScript(url) {
        if (!loaded[url]) {
            loaded[url] = new Promise(function (resolve, reject) {
                const s = document.createElement("script");
                s.src = url;
                s.async = true;
                s.onload = resolve;
                s.onerror = function () {
                    delete loaded[url];
                    reject(new Error("lib"));
                };
                document.head.appendChild(s);
            });
        }
        return loaded[url];
    }

    let pdfjsPromise = null;

    function loadPdfJs() {
        if (!pdfjsPromise) {
            pdfjsPromise = import(LIBS.pdf).then(function (lib) {
                lib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
                return lib;
            }).catch(function () {
                pdfjsPromise = null;
                throw new Error("lib");
            });
        }
        return pdfjsPromise;
    }

    /* =====================================================
       ХРАНИЛИЩЕ КНИГ В БРАУЗЕРЕ (IndexedDB)
       Одна запись = одна книга: файл, обложка, где остановились
       ===================================================== */

    let dbPromise = null;

    function openDb() {
        if (!dbPromise) {
            dbPromise = new Promise(function (resolve, reject) {
                if (!window.indexedDB) {
                    reject(new Error("noidb"));
                    return;
                }
                const req = indexedDB.open("bookShelf", 1);
                req.onupgradeneeded = function () {
                    req.result.createObjectStore("books", { keyPath: "id" });
                };
                req.onsuccess = function () {
                    resolve(req.result);
                };
                req.onerror = function () {
                    reject(req.error || new Error("noidb"));
                };
            });
        }
        return dbPromise;
    }

    function dbRequest(mode, work) {
        return openDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                const tx = db.transaction("books", mode);
                const store = tx.objectStore("books");
                let result;
                const req = work(store);
                if (req) {
                    req.onsuccess = function () {
                        result = req.result;
                    };
                }
                tx.oncomplete = function () {
                    resolve(result);
                };
                tx.onerror = function () {
                    reject(tx.error);
                };
                tx.onabort = function () {
                    reject(tx.error || new Error("abort"));
                };
            });
        });
    }

    const db = {
        all: function () {
            return dbRequest("readonly", function (s) { return s.getAll(); });
        },
        get: function (id) {
            return dbRequest("readonly", function (s) { return s.get(id); });
        },
        put: function (book) {
            return dbRequest("readwrite", function (s) { return s.put(book); });
        },
        remove: function (id) {
            return dbRequest("readwrite", function (s) { return s.delete(id); });
        }
    };

    /* =====================================================
       СООБЩЕНИЯ ПОД КНОПКОЙ
       ===================================================== */

    function showMessage(text, kind) {
        els.message.textContent = text;
        els.message.className = "books-message" + (kind ? " " + kind : "");
        els.message.hidden = !text;
    }

    function formatSize(bytes) {
        if (bytes < 1024 * 1024) {
            return Math.max(1, Math.round(bytes / 1024)) + " КБ";
        }
        return (bytes / 1024 / 1024).toFixed(1).replace(".", ",") + " МБ";
    }

    /* =====================================================
       ПОЛКА
       ===================================================== */

    const shelfUrls = [];

    function renderShelf() {
        return db.all().then(function (books) {
            shelfUrls.splice(0).forEach(function (u) { URL.revokeObjectURL(u); });
            els.shelf.textContent = "";

            if (!books.length) {
                const empty = document.createElement("div");
                empty.className = "empty-message";
                empty.textContent = "Полка пока пустая. Нажмите «Загрузить книгу» и выберите файл ePub или PDF.";
                els.shelf.appendChild(empty);
                return;
            }

            books.sort(function (a, b) {
                return (b.openedAt || b.addedAt) - (a.openedAt || a.addedAt);
            });

            books.forEach(function (book) {
                els.shelf.appendChild(makeShelfItem(book));
            });
        }).catch(function () {
            showMessage("Этот браузер не даёт сохранять книги. Попробуйте другой браузер или выйдите из режима инкогнито.", "error");
        });
    }

    function makeShelfItem(book) {
        const item = document.createElement("div");
        item.className = "book-item";

        const open = document.createElement("button");
        open.type = "button";
        open.className = "book-open";
        open.setAttribute("aria-label", "Читать «" + book.title + "»");

        const cover = document.createElement("div");
        cover.className = "book-cover";

        if (book.cover) {
            const img = document.createElement("img");
            const url = URL.createObjectURL(book.cover);
            shelfUrls.push(url);
            img.src = url;
            img.alt = "";
            cover.appendChild(img);
        } else {
            cover.appendChild(makeDrawnCover(book));
        }

        const format = document.createElement("span");
        format.className = "book-format";
        format.textContent = book.type === "pdf" ? "PDF" : "ePub";
        cover.appendChild(format);

        open.appendChild(cover);

        const title = document.createElement("span");
        title.className = "book-title";
        title.textContent = book.title;
        open.appendChild(title);

        if (book.author) {
            const author = document.createElement("span");
            author.className = "book-meta";
            author.textContent = book.author;
            open.appendChild(author);
        }

        const meta = document.createElement("span");
        meta.className = "book-meta";
        const percent = Math.round((book.progress || 0) * 100);
        meta.textContent = percent > 0 ? "Прочитано " + percent + "%" : "Не начата";
        open.appendChild(meta);

        open.addEventListener("click", function () {
            openReader(book.id);
        });

        const del = document.createElement("button");
        del.type = "button";
        del.className = "book-delete";
        del.setAttribute("aria-label", "Удалить «" + book.title + "»");
        del.title = "Удалить книгу";
        del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"></path></svg>';
        del.addEventListener("click", function () {
            if (!window.confirm("Удалить книгу «" + book.title + "» с этого устройства?")) {
                return;
            }
            db.remove(book.id).then(function () {
                showMessage("Книга «" + book.title + "» удалена.", "");
                renderShelf();
            });
        });

        item.appendChild(open);
        item.appendChild(del);
        return item;
    }

    // Обложка, если в самой книге её нет: цветная, с названием
    function makeDrawnCover(book) {
        const div = document.createElement("div");
        div.className = "drawn-cover";

        let hash = 0;
        for (let i = 0; i < book.title.length; i++) {
            hash = (hash * 31 + book.title.charCodeAt(i)) % 360;
        }
        div.style.setProperty("--cover-hue", String(hash));

        const t = document.createElement("span");
        t.className = "drawn-cover-title";
        t.textContent = book.title;
        div.appendChild(t);

        if (book.author) {
            const a = document.createElement("span");
            a.className = "drawn-cover-author";
            a.textContent = book.author;
            div.appendChild(a);
        }
        return div;
    }

    /* =====================================================
       ДОБАВЛЕНИЕ КНИГИ
       ===================================================== */

    els.addButton.addEventListener("click", function () {
        els.input.click();
    });

    els.input.addEventListener("change", function () {
        const files = Array.prototype.slice.call(els.input.files || []);
        els.input.value = "";
        if (!files.length) {
            return;
        }

        let chain = Promise.resolve();
        const added = [];
        const errors = [];

        els.addButton.disabled = true;
        showMessage("Добавляем книгу на полку…", "");

        files.forEach(function (file) {
            chain = chain.then(function () {
                return addBook(file).then(function (book) {
                    added.push(book.title);
                }).catch(function (err) {
                    errors.push(file.name + ": " + errorText(err));
                });
            });
        });

        chain.then(function () {
            els.addButton.disabled = false;
            let text = "";
            if (added.length) {
                text = added.length === 1
                    ? "Книга «" + added[0] + "» на полке."
                    : "На полку добавлено книг: " + added.length + ".";
            }
            if (errors.length) {
                text += (text ? " " : "") + errors.join(" ");
            }
            showMessage(text, errors.length ? "error" : "ok");
            return renderShelf();
        });
    });

    function errorText(err) {
        const code = err && err.message;
        const texts = {
            format: "это не ePub и не PDF. Подходят только файлы .epub и .pdf.",
            broken: "файл повреждён или это не настоящая книга ePub/PDF.",
            size: "файл больше 150 МБ.",
            empty: "файл пустой.",
            password: "PDF защищён паролем, такие пока не открываются.",
            drm: "книга защищена от копирования (DRM), такие не открываются.",
            lib: "не загрузилась программа для чтения. Проверьте интернет и попробуйте ещё раз.",
            quota: "в браузере не хватает места. Удалите ненужные книги.",
            noidb: "этот браузер не даёт сохранять книги."
        };
        if (err && err.name === "QuotaExceededError") {
            return texts.quota;
        }
        return texts[code] || "не получилось добавить книгу.";
    }

    function readBytes(blob, count) {
        return blob.slice(0, count).arrayBuffer().then(function (buf) {
            return new Uint8Array(buf);
        });
    }

    function addBook(file) {
        const name = file.name || "";
        const ext = name.toLowerCase().split(".").pop();

        if (ext !== "epub" && ext !== "pdf") {
            return Promise.reject(new Error("format"));
        }
        if (!file.size) {
            return Promise.reject(new Error("empty"));
        }
        if (file.size > MAX_SIZE) {
            return Promise.reject(new Error("size"));
        }

        const baseTitle = name.replace(/\.(epub|pdf)$/i, "").replace(/[_]+/g, " ").trim() || "Без названия";

        return readBytes(file, 5).then(function (head) {
            const isPdf = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46; // %PDF
            const isZip = head[0] === 0x50 && head[1] === 0x4b; // PK

            if (ext === "pdf" && !isPdf) {
                throw new Error("broken");
            }
            if (ext === "epub" && !isZip) {
                throw new Error("broken");
            }

            return ext === "pdf" ? inspectPdf(file, baseTitle) : inspectEpub(file, baseTitle);
        }).then(function (info) {
            const book = {
                id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
                type: ext,
                title: info.title,
                author: info.author || "",
                size: file.size,
                file: file,
                cover: info.cover || null,
                addedAt: Date.now(),
                openedAt: 0,
                page: 0,
                progress: 0
            };
            return db.put(book).then(function () {
                return book;
            });
        });
    }

    // Маленькая копия картинки для обложки на полке
    function canvasToBlob(canvas, quality) {
        return new Promise(function (resolve) {
            canvas.toBlob(function (b) { resolve(b); }, "image/jpeg", quality || 0.85);
        });
    }

    function shrinkImage(blob) {
        return new Promise(function (resolve) {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = function () {
                const w = Math.min(400, img.naturalWidth || 400);
                const h = Math.round(w * (img.naturalHeight / img.naturalWidth)) || 600;
                const c = document.createElement("canvas");
                c.width = w;
                c.height = h;
                const ctx = c.getContext("2d");
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                URL.revokeObjectURL(url);
                canvasToBlob(c).then(resolve);
            };
            img.onerror = function () {
                URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        });
    }

    /* ---------- PDF ---------- */

    function openPdf(file) {
        return loadPdfJs().then(function (pdfjs) {
            return file.arrayBuffer().then(function (data) {
                return pdfjs.getDocument({ data: data }).promise;
            });
        }).catch(function (err) {
            if (err && err.name === "PasswordException") {
                throw new Error("password");
            }
            if (err && err.message === "lib") {
                throw err;
            }
            throw new Error("broken");
        });
    }

    function inspectPdf(file, baseTitle) {
        return openPdf(file).then(function (pdf) {
            return pdf.getPage(1).then(function (page) {
                const vp1 = page.getViewport({ scale: 1 });
                const scale = 400 / vp1.width;
                const vp = page.getViewport({ scale: scale });
                const c = document.createElement("canvas");
                c.width = Math.round(vp.width);
                c.height = Math.round(vp.height);
                const ctx = c.getContext("2d");
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, c.width, c.height);
                return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                    return canvasToBlob(c);
                });
            }).then(function (cover) {
                return pdf.getMetadata().catch(function () { return null; }).then(function (meta) {
                    const info = (meta && meta.info) || {};
                    pdf.destroy();
                    return {
                        title: baseTitle,
                        author: cleanText(info.Author || ""),
                        cover: cover
                    };
                });
            });
        });
    }

    /* ---------- ePub ---------- */

    function cleanText(text) {
        return String(text || "").replace(/\s+/g, " ").trim().slice(0, 200);
    }

    // Путь файла внутри архива относительно другого файла
    function resolvePath(base, href) {
        const clean = decodeURIComponent(String(href).split("#")[0].split("?")[0]);
        if (clean.charAt(0) === "/") {
            return clean.slice(1);
        }
        const parts = base.split("/");
        parts.pop();
        clean.split("/").forEach(function (p) {
            if (p === "..") {
                parts.pop();
            } else if (p !== "." && p !== "") {
                parts.push(p);
            }
        });
        return parts.join("/");
    }

    function parseXml(text, type) {
        const doc = new DOMParser().parseFromString(text, type || "application/xml");
        if (doc.getElementsByTagName("parsererror").length && type !== "text/html") {
            return new DOMParser().parseFromString(text, "text/html");
        }
        return doc;
    }

    function byLocalName(root, name) {
        const all = root.getElementsByTagName("*");
        const out = [];
        for (let i = 0; i < all.length; i++) {
            if (all[i].localName === name) {
                out.push(all[i]);
            }
        }
        return out;
    }

    // Читает оглавление ePub: название, автор, обложка, порядок глав
    function openEpub(file) {
        return loadScript(LIBS.jszip).then(function () {
            return window.JSZip.loadAsync(file);
        }).catch(function (err) {
            if (err && err.message === "lib") {
                throw err;
            }
            throw new Error("broken");
        }).then(function (zip) {
            const container = zip.file("META-INF/container.xml");
            if (!container) {
                throw new Error("broken");
            }
            return container.async("string").then(function (text) {
                const rootfile = byLocalName(parseXml(text), "rootfile")[0];
                const opfPath = rootfile && rootfile.getAttribute("full-path");
                const opfFile = opfPath && zip.file(opfPath);
                if (!opfFile) {
                    throw new Error("broken");
                }
                return Promise.all([opfFile.async("string"), checkDrm(zip)]).then(function (res) {
                    return readOpf(zip, opfPath, res[0]);
                });
            });
        });
    }

    // Книги с защитой от копирования прочитать нельзя
    function checkDrm(zip) {
        const enc = zip.file("META-INF/encryption.xml");
        if (!enc) {
            return Promise.resolve();
        }
        return enc.async("string").then(function (text) {
            const doc = parseXml(text);
            const methods = byLocalName(doc, "EncryptionMethod").map(function (m) {
                return m.getAttribute("Algorithm") || "";
            });
            // Шифрование только шрифтов не мешает читать текст
            const onlyFonts = methods.every(function (a) {
                return /font|obfuscation|idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/i.test(a);
            });
            if (methods.length && !onlyFonts) {
                throw new Error("drm");
            }
        });
    }

    function readOpf(zip, opfPath, text) {
        const opf = parseXml(text);
        const manifest = {};
        let coverId = "";

        byLocalName(opf, "item").forEach(function (item) {
            manifest[item.getAttribute("id")] = {
                href: resolvePath(opfPath, item.getAttribute("href") || ""),
                type: item.getAttribute("media-type") || "",
                props: item.getAttribute("properties") || ""
            };
        });

        byLocalName(opf, "meta").forEach(function (m) {
            if (m.getAttribute("name") === "cover") {
                coverId = m.getAttribute("content") || "";
            }
        });

        let coverPath = "";
        Object.keys(manifest).forEach(function (id) {
            const it = manifest[id];
            if (!coverPath && /cover-image/.test(it.props)) {
                coverPath = it.href;
            }
        });
        if (!coverPath && coverId && manifest[coverId] && /^image\//.test(manifest[coverId].type)) {
            coverPath = manifest[coverId].href;
        }
        if (!coverPath) {
            Object.keys(manifest).forEach(function (id) {
                const it = manifest[id];
                if (!coverPath && /^image\//.test(it.type) && /cover/i.test(id + " " + it.href)) {
                    coverPath = it.href;
                }
            });
        }

        const spine = byLocalName(opf, "itemref").filter(function (ref) {
            return ref.getAttribute("linear") !== "no";
        }).map(function (ref) {
            const it = manifest[ref.getAttribute("idref")];
            return it ? it.href : null;
        }).filter(function (href) {
            return href && zip.file(href);
        });

        const titleEl = byLocalName(opf, "title")[0];
        const authorEl = byLocalName(opf, "creator")[0];

        return {
            zip: zip,
            title: cleanText(titleEl && titleEl.textContent),
            author: cleanText(authorEl && authorEl.textContent),
            coverPath: coverPath && zip.file(coverPath) ? coverPath : "",
            spine: spine
        };
    }

    function inspectEpub(file, baseTitle) {
        return openEpub(file).then(function (epub) {
            if (!epub.spine.length) {
                throw new Error("broken");
            }
            const coverPromise = epub.coverPath
                ? epub.zip.file(epub.coverPath).async("blob").then(shrinkImage)
                : Promise.resolve(null);
            return coverPromise.then(function (cover) {
                return {
                    title: epub.title || baseTitle,
                    author: epub.author,
                    cover: cover
                };
            });
        });
    }

    /* =====================================================
       ЧИТАЛКА
       ===================================================== */

    const state = {
        book: null,
        flip: null,
        pdf: null,
        pdfPages: [],
        pageSize: null,
        stageSize: null,
        urls: [],
        token: 0,
        renderTimer: 0
    };

    function setStatus(text, isError) {
        els.status.textContent = text || "";
        els.status.className = "reader-status" + (isError ? " error" : "");
        els.status.hidden = !text;
    }

    function openReader(id) {
        const token = ++state.token;

        els.reader.hidden = false;
        document.body.classList.add("reader-open");
        els.readerTitle.textContent = "";
        els.readerCount.textContent = "";
        setStatus("Открываем книгу…");
        els.close.focus();

        db.get(id).then(function (book) {
            if (!book || token !== state.token) {
                return;
            }
            state.book = book;
            els.readerTitle.textContent = book.title;
            book.openedAt = Date.now();
            db.put(book);

            return loadScript(LIBS.pageFlip).then(function () {
                return buildBook(token, book.progress || 0, book.page || 0, true);
            });
        }).catch(function (err) {
            if (token === state.token) {
                setStatus("Не получилось открыть книгу: " + errorText(err), true);
            }
        });
    }

    function closeReader() {
        state.token++;
        destroyFlip();
        if (state.pdf) {
            state.pdf.destroy();
            state.pdf = null;
        }
        state.epub = null;
        state.book = null;
        els.reader.hidden = true;
        document.body.classList.remove("reader-open");
        renderShelf();
    }

    function destroyFlip() {
        clearTimeout(state.renderTimer);
        if (state.flip) {
            try {
                state.flip.destroy();
            } catch (e) {}
            state.flip = null;
        }
        Array.prototype.slice.call(els.stage.querySelectorAll(".book-holder, .book-measure")).forEach(function (n) {
            n.remove();
        });
        state.urls.splice(0).forEach(function (u) { URL.revokeObjectURL(u); });
        state.pdfPages.forEach(function (slot) {
            if (slot.url) {
                URL.revokeObjectURL(slot.url);
            }
        });
        state.pdfPages = [];
    }

    // Размер страницы под экран: на широком экране разворот, на узком одна страница
    // ratio: ширина / высота страницы. Для ePub на телефоне страница
    // занимает почти весь экран (singleRatio не задан)
    function computeLayout(ratio, flexibleSingle) {
        const rect = els.stage.getBoundingClientRect();
        const w = rect.width - 16;
        const h = rect.height - 16;

        let singleRatio = ratio;
        if (flexibleSingle) {
            singleRatio = Math.max(0.55, Math.min(0.75, w / h));
        }
        let single = { w: Math.min(w, h * singleRatio, 640), h: 0 };
        single.h = single.w / singleRatio;

        let double = { w: Math.min(w / 2, h * ratio), h: 0 };
        double.h = double.w / ratio;

        const useDouble = w > h * 1.05 && double.w >= 260;
        const size = useDouble ? double : single;

        return {
            width: Math.floor(size.w),
            height: Math.floor(size.h),
            spread: useDouble,
            stageW: rect.width,
            stageH: rect.height
        };
    }

    function buildBook(token, progress, page, firstTime) {
        destroyFlip();
        setStatus("Открываем книгу…");

        const book = state.book;
        const work = book.type === "pdf" ? buildPdfPages(token) : buildEpubPages(token);

        return work.then(function (result) {
            if (!result || token !== state.token) {
                return;
            }

            const pages = result.pages;
            const layout = result.layout;
            const holder = document.createElement("div");
            holder.className = "book-holder" + (layout.spread ? " spread" : "");
            holder.style.width = (layout.spread ? layout.width * 2 : layout.width) + "px";
            holder.style.height = layout.height + "px";
            els.stage.appendChild(holder);

            const total = pages.length;
            let start = book.type === "pdf" ? page : Math.round(progress * (total - 1));
            start = Math.max(0, Math.min(total - 1, start || 0));

            // PDF: сначала рисуем страницы, которые откроются, чтобы не было пустых листов
            const firstPages = book.type === "pdf" ? renderPdfRange(start - 1, start + 2) : Promise.resolve();
            return firstPages.then(function () {
                if (token !== state.token) {
                    holder.remove();
                    return;
                }
                startFlip(holder, pages, layout, start, firstTime);
            });
        });
    }

    function startFlip(holder, pages, layout, start, firstTime) {
        const flip = new window.St.PageFlip(holder, {
            width: layout.width,
            height: layout.height,
            size: "fixed",
            showCover: true,
            usePortrait: true,
            autoSize: true,
            drawShadow: true,
            maxShadowOpacity: 0.45,
            flippingTime: 750,
            mobileScrollSupport: true,
            showPageCorners: layout.spread,
            // На развороте листать можно, потянув за угол страницы.
            // На одной странице (телефон) листаем своими жестами ниже:
            // так свайп всегда идёт в нужную сторону
            useMouseEvents: layout.spread,
            startPage: start
        });

        if (!layout.spread) {
            addSwipe(holder);
        }

        flip.loadFromHTML(pages);
        state.flip = flip;
        state.stageSize = { w: layout.stageW, h: layout.stageH };

        flip.on("flip", function () {
            onPageChange();
        });
        flip.on("changeOrientation", function () {
            onPageChange();
        });

        setStatus("");
        onPageChange(firstTime);
    }

    // Свайп влево: следующая страница, вправо: предыдущая.
    // Касание правой части страницы листает вперёд, левой назад
    function addSwipe(holder) {
        let start = null;

        holder.addEventListener("pointerdown", function (e) {
            start = { x: e.clientX, y: e.clientY };
        });

        holder.addEventListener("pointerup", function (e) {
            if (!start || !state.flip) {
                return;
            }
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            start = null;

            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                if (dx < 0) {
                    state.flip.flipNext("bottom");
                } else {
                    state.flip.flipPrev("bottom");
                }
                return;
            }

            if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
                const rect = holder.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width;
                if (x > 0.6) {
                    state.flip.flipNext("bottom");
                } else if (x < 0.4) {
                    state.flip.flipPrev("bottom");
                }
            }
        });

        holder.addEventListener("pointercancel", function () {
            start = null;
        });
    }

    function onPageChange(skipSave) {
        if (!state.flip) {
            return;
        }
        const index = state.flip.getCurrentPageIndex();
        const total = state.flip.getPageCount();
        const spread = state.flip.getOrientation() === "landscape";

        let label = "Страница " + (index + 1);
        if (spread && index > 0 && index + 1 < total) {
            label = "Страницы " + (index + 1) + "–" + (index + 2);
        }
        els.readerCount.textContent = label + " из " + total;

        els.prev.disabled = index <= 0;
        els.next.disabled = index >= total - (spread && index > 0 ? 2 : 1);

        if (state.book && state.book.type === "pdf") {
            schedulePdfRender(index);
        }

        if (!skipSave && state.book) {
            state.book.page = index;
            state.book.progress = total > 1 ? index / (total - 1) : 0;
            db.put(state.book).catch(function () {});
        }
    }

    /* ---------- Страницы PDF ---------- */

    function buildPdfPages(token) {
        const book = state.book;
        const ready = state.pdf ? Promise.resolve(state.pdf) : openPdf(book.file);

        return ready.then(function (pdf) {
            if (token !== state.token) {
                pdf.destroy();
                return null;
            }
            state.pdf = pdf;
            return pdf.getPage(1).then(function (p1) {
                const vp = p1.getViewport({ scale: 1 });
                const layout = computeLayout(vp.width / vp.height);
                state.pageSize = layout;

                const pages = [];
                for (let i = 1; i <= pdf.numPages; i++) {
                    const div = document.createElement("div");
                    div.className = "book-page pdf-page";
                    if (i === 1 || i === pdf.numPages) {
                        div.setAttribute("data-density", "hard");
                    }
                    // Страница показывается картинкой: при листании библиотека
                    // делает копию страницы, и картинка в копии не пропадает
                    const img = document.createElement("img");
                    img.alt = "";
                    div.appendChild(img);
                    pages.push(div);
                    state.pdfPages.push({ div: div, img: img, url: "", done: false, busy: false });
                }
                return { pages: pages, layout: layout };
            });
        });
    }

    function schedulePdfRender(index) {
        clearTimeout(state.renderTimer);
        renderPdfRange(index - 1, index + 2);
        state.renderTimer = setTimeout(function () {
            renderPdfRange(index - 3, index + 5);
            freeFarPdfPages(index);
        }, 400);
    }

    function renderPdfRange(from, to) {
        const jobs = [];
        for (let i = Math.max(0, from); i <= Math.min(state.pdfPages.length - 1, to); i++) {
            jobs.push(renderPdfPage(i));
        }
        return Promise.all(jobs);
    }

    function renderPdfPage(i) {
        const slot = state.pdfPages[i];
        const pdf = state.pdf;
        if (!slot || slot.done || !pdf) {
            return Promise.resolve();
        }
        if (slot.busy) {
            return slot.busy;
        }
        const token = state.token;
        const size = state.pageSize;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        slot.busy = pdf.getPage(i + 1).then(function (page) {
            const vp1 = page.getViewport({ scale: 1 });
            const scale = (size.width * dpr) / vp1.width;
            const vp = page.getViewport({ scale: scale });
            const c = document.createElement("canvas");
            c.width = Math.round(vp.width);
            c.height = Math.round(vp.height);
            const ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, c.width, c.height);
            return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                return canvasToBlob(c, 0.92);
            });
        }).then(function (blob) {
            if (token === state.token && blob) {
                slot.url = URL.createObjectURL(blob);
                slot.img.src = slot.url;
                slot.done = true;
            }
        }).catch(function () {}).then(function () {
            slot.busy = null;
        });
        return slot.busy;
    }

    // Далёкие страницы чистим, чтобы толстая книга не съела память телефона
    function freeFarPdfPages(index) {
        state.pdfPages.forEach(function (slot, i) {
            if (slot.done && Math.abs(i - index) > 10) {
                slot.img.removeAttribute("src");
                URL.revokeObjectURL(slot.url);
                slot.url = "";
                slot.done = false;
            }
        });
    }

    /* ---------- Страницы ePub ---------- */

    // Блоки, из которых состоит текст книги
    const BLOCK_TAGS = {
        p: 1, div: 1, section: 1, article: 1, main: 1, aside: 1, header: 1, footer: 1,
        h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, ul: 1, ol: 1, li: 1, blockquote: 1,
        pre: 1, table: 1, thead: 1, tbody: 1, tr: 1, td: 1, th: 1, figure: 1,
        figcaption: 1, dl: 1, dt: 1, dd: 1, body: 1, hr: 1, nav: 1, center: 1
    };
    const SKIP_TAGS = { script: 1, style: 1, head: 1, title: 1, noscript: 1, template: 1 };

    function isBlock(node) {
        return node.nodeType === 1 && (BLOCK_TAGS[node.localName] || node.localName === "img" ||
            (node.localName === "svg" && byLocalName(node, "image").length));
    }

    function imageHref(node) {
        if (node.localName === "img") {
            return node.getAttribute("src");
        }
        const image = node.localName === "image" ? node : byLocalName(node, "image")[0];
        if (!image) {
            return null;
        }
        return image.getAttribute("href") || image.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
            image.getAttribute("xlink:href");
    }

    // Превращает главу в список блоков: заголовки, абзацы, картинки
    function collectBlocks(root, out) {
        let inline = "";

        function flush() {
            const text = inline.replace(/\s+/g, " ").trim();
            if (text) {
                out.push({ type: "p", text: text });
            }
            inline = "";
        }

        function inlineImages(node) {
            if (node.nodeType !== 1) {
                return;
            }
            const imgs = node.localName === "img" ? [node] : byLocalName(node, "img").concat(byLocalName(node, "image"));
            imgs.forEach(function (img) {
                const href = imageHref(img);
                if (href) {
                    out.push({ type: "img", href: href });
                }
            });
        }

        Array.prototype.forEach.call(root.childNodes, function (node) {
            if (node.nodeType === 3) {
                inline += node.nodeValue;
                return;
            }
            if (node.nodeType !== 1 || SKIP_TAGS[node.localName]) {
                return;
            }
            if (!isBlock(node)) {
                // Строчный элемент (выделение, ссылка): его текст идёт в текущий абзац
                const hasImg = byLocalName(node, "img").length || byLocalName(node, "image").length;
                if (hasImg) {
                    flush();
                    inlineImages(node);
                }
                inline += node.textContent;
                return;
            }

            flush();
            const tag = node.localName;

            if (tag === "img" || tag === "svg") {
                const href = imageHref(node);
                if (href) {
                    out.push({ type: "img", href: href });
                }
                return;
            }
            if (tag === "hr") {
                out.push({ type: "hr" });
                return;
            }

            const hasBlockChild = Array.prototype.some.call(node.childNodes, isBlock);
            if (hasBlockChild) {
                collectBlocks(node, out);
                return;
            }

            inlineImages(node);
            const text = (tag === "pre" ? node.textContent : node.textContent.replace(/\s+/g, " ")).trim();
            if (!text) {
                return;
            }
            if (/^h[1-6]$/.test(tag)) {
                out.push({ type: "h", level: Number(tag.charAt(1)), text: text });
            } else {
                out.push({ type: tag === "pre" ? "pre" : "p", text: text });
            }
        });

        flush();
    }

    function loadEpubContent(token) {
        if (state.epub) {
            return Promise.resolve(state.epub);
        }
        return openEpub(state.book.file).then(function (epub) {
            const chapters = [];
            let chain = Promise.resolve();
            epub.spine.forEach(function (path) {
                chain = chain.then(function () {
                    if (token !== state.token) {
                        return;
                    }
                    return epub.zip.file(path).async("string").then(function (text) {
                        const doc = parseXml(text, "application/xhtml+xml");
                        const body = byLocalName(doc, "body")[0] || doc.documentElement;
                        const blocks = [];
                        collectBlocks(body, blocks);
                        blocks.forEach(function (b) {
                            if (b.type === "img") {
                                b.path = resolvePath(path, b.href);
                            }
                        });
                        if (blocks.length) {
                            chapters.push(blocks);
                        }
                    });
                });
            });
            return chain.then(function () {
                epub.chapters = chapters;
                state.epub = epub;
                return epub;
            });
        });
    }

    function imageUrl(epub, path) {
        epub.imageUrls = epub.imageUrls || {};
        if (epub.imageUrls[path]) {
            return Promise.resolve(epub.imageUrls[path]);
        }
        const f = epub.zip.file(path);
        if (!f) {
            return Promise.resolve(null);
        }
        return f.async("blob").then(function (blob) {
            const ext = path.split(".").pop().toLowerCase();
            const types = { svg: "image/svg+xml", png: "image/png", gif: "image/gif", webp: "image/webp" };
            const typed = new Blob([blob], { type: types[ext] || "image/jpeg" });
            const url = URL.createObjectURL(typed);
            epub.imageUrls[path] = url;
            state.urls.push(url);
            return url;
        });
    }

    function buildEpubPages(token) {
        return loadEpubContent(token).then(function (epub) {
            if (token !== state.token) {
                return null;
            }
            // Ссылки на картинки делаем заново: старые очищены при пересборке
            epub.imageUrls = {};

            const layout = computeLayout(0.68, true);
            state.pageSize = layout;

            const measure = document.createElement("div");
            measure.className = "book-measure";
            els.stage.appendChild(measure);

            const pages = [];
            let current = null;
            let body = null;

            function newPage() {
                current = document.createElement("div");
                current.className = "book-page text-page";
                current.style.width = layout.width + "px";
                current.style.height = layout.height + "px";
                const inner = document.createElement("div");
                inner.className = "page-inner";
                body = document.createElement("div");
                body.className = "page-body";
                const num = document.createElement("div");
                num.className = "page-number";
                inner.appendChild(body);
                inner.appendChild(num);
                current.appendChild(inner);
                measure.appendChild(current);
                pages.push(current);
                // Высота для картинок: не больше страницы
                current.style.setProperty("--body-h", body.clientHeight + "px");
            }

            function overflows() {
                return body.scrollHeight > body.clientHeight + 1;
            }

            function makeTextEl(block, text) {
                let el;
                if (block.type === "h") {
                    el = document.createElement(block.level <= 2 ? "h2" : "h3");
                } else if (block.type === "pre") {
                    el = document.createElement("pre");
                } else {
                    el = document.createElement("p");
                }
                el.textContent = text;
                return el;
            }

            // Кладёт абзац на страницы, разрезая по словам, если не влезает
            function placeText(block) {
                let words = block.text.split(/(\s+)/);
                let continued = false;

                while (words.length) {
                    const el = makeTextEl(block, words.join(""));
                    if (continued) {
                        el.classList.add("cont");
                    }
                    body.appendChild(el);
                    if (!overflows()) {
                        return;
                    }

                    // Ищем, сколько слов влезает (двоичный поиск)
                    let lo = 0;
                    let hi = words.length;
                    while (lo < hi) {
                        const mid = Math.ceil((lo + hi) / 2);
                        el.textContent = words.slice(0, mid).join("");
                        if (overflows()) {
                            hi = mid - 1;
                        } else {
                            lo = mid;
                        }
                    }

                    // Заголовок не режем: переносим целиком
                    if (block.type === "h" && lo < words.length) {
                        lo = 0;
                    }

                    if (lo === 0) {
                        body.removeChild(el);
                        if (!body.childNodes.length) {
                            // Даже одно слово не влезает: кладём как есть
                            el.textContent = words.join("");
                            body.appendChild(el);
                            newPage();
                            return;
                        }
                    } else {
                        el.textContent = words.slice(0, lo).join("");
                        words = words.slice(lo);
                        while (words.length && !words[0].trim()) {
                            words.shift();
                        }
                        continued = true;
                    }
                    newPage();
                }
            }

            function placeImage(block) {
                return imageUrl(epub, block.path).then(function (url) {
                    if (!url || token !== state.token) {
                        return;
                    }
                    const fig = document.createElement("figure");
                    fig.className = "page-figure";
                    const img = document.createElement("img");
                    img.alt = "";
                    img.src = url;
                    fig.appendChild(img);
                    const ready = img.decode ? img.decode().catch(function () {}) : Promise.resolve();
                    return ready.then(function () {
                        body.appendChild(fig);
                        if (overflows() && body.childNodes.length > 1) {
                            body.removeChild(fig);
                            newPage();
                            body.appendChild(fig);
                        }
                    });
                });
            }

            // Первая страница: обложка
            const coverPage = document.createElement("div");
            coverPage.className = "book-page cover-page";
            coverPage.setAttribute("data-density", "hard");
            pages.push(coverPage);

            const coverReady = epub.coverPath
                ? imageUrl(epub, epub.coverPath).then(function (url) {
                    const img = document.createElement("img");
                    img.alt = "";
                    img.src = url;
                    coverPage.appendChild(img);
                })
                : Promise.resolve().then(function () {
                    coverPage.appendChild(makeDrawnCover(state.book));
                });

            let chain = coverReady;
            epub.chapters.forEach(function (blocks) {
                chain = chain.then(function () {
                    if (token !== state.token) {
                        return;
                    }
                    // Каждая глава с новой страницы
                    if (!body || body.childNodes.length) {
                        newPage();
                    }
                    let inner = Promise.resolve();
                    blocks.forEach(function (block) {
                        inner = inner.then(function () {
                            if (block.type === "img") {
                                return placeImage(block);
                            }
                            if (block.type === "hr") {
                                const hr = document.createElement("hr");
                                body.appendChild(hr);
                                if (overflows()) {
                                    body.removeChild(hr);
                                }
                                return;
                            }
                            placeText(block);
                        });
                    });
                    return inner;
                });
            });

            return chain.then(function () {
                if (token !== state.token) {
                    measure.remove();
                    return null;
                }
                // Пустую последнюю страницу убираем
                if (body && !body.childNodes.length) {
                    pages.pop().remove();
                }

                // Задняя обложка
                const back = document.createElement("div");
                back.className = "book-page back-page";
                back.setAttribute("data-density", "hard");
                const end = document.createElement("span");
                end.textContent = "Конец";
                back.appendChild(end);
                pages.push(back);

                pages.forEach(function (p, i) {
                    const num = p.querySelector(".page-number");
                    if (num) {
                        num.textContent = String(i + 1);
                    }
                });

                return { pages: pages, layout: layout };
            });
        });
    }

    /* ---------- Управление читалкой ---------- */

    els.close.addEventListener("click", closeReader);

    els.prev.addEventListener("click", function () {
        if (state.flip) {
            state.flip.flipPrev();
        }
    });

    els.next.addEventListener("click", function () {
        if (state.flip) {
            state.flip.flipNext();
        }
    });

    document.addEventListener("keydown", function (e) {
        if (els.reader.hidden) {
            return;
        }
        if (e.key === "Escape") {
            closeReader();
        } else if (e.key === "ArrowLeft" && state.flip) {
            state.flip.flipPrev();
        } else if (e.key === "ArrowRight" && state.flip) {
            state.flip.flipNext();
        }
    });

    // Повернули телефон или поменяли размер окна: пересобираем страницы
    let resizeTimer = 0;
    window.addEventListener("resize", function () {
        if (els.reader.hidden || !state.flip || !state.stageSize) {
            return;
        }
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            const rect = els.stage.getBoundingClientRect();
            if (Math.abs(rect.width - state.stageSize.w) < 40 && Math.abs(rect.height - state.stageSize.h) < 40) {
                return;
            }
            const book = state.book;
            buildBook(state.token, book.progress || 0, book.page || 0, true);
        }, 300);
    });

    renderShelf();
})();
