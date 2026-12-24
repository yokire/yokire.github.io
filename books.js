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
    5. В читалке: размер и шрифт текста, интервал, поля,
       цвет страницы (белый, тёплый, тёмный), закладки,
       оглавление, ползунок страниц и режим «во весь экран».
       Настройки хранятся в localStorage (ключ readerSettings).

    Чужие библиотеки (грузятся с cdn.jsdelivr.net только когда нужны):
    - StPageFlip (page-flip) 2.0.7, лицензия MIT, листание страниц
      https://github.com/Nodlik/StPageFlip
    - PDF.js (pdfjs-dist) 4.10.38, лицензия Apache-2.0, показ PDF
      https://github.com/mozilla/pdf.js
    - JSZip 3.10.1, лицензия MIT (или GPLv3 на выбор), открывает ePub
      (ePub внутри обычный zip-архив) https://github.com/Stuk/jszip
    Шрифты для чтения: PT Serif и Literata из Google Fonts (лицензия OFL),
    подключаются, когда открывается читалка.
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
        chapter: document.getElementById("readerChapter"),
        slider: document.getElementById("readerSlider"),
        stage: document.getElementById("readerStage"),
        status: document.getElementById("readerStatus"),
        close: document.getElementById("readerClose"),
        prev: document.getElementById("readerPrev"),
        next: document.getElementById("readerNext"),
        tocButton: document.getElementById("tocButton"),
        bookmarkButton: document.getElementById("bookmarkButton"),
        settingsButton: document.getElementById("settingsButton"),
        fullscreenButton: document.getElementById("fullscreenButton"),
        settingsPanel: document.getElementById("settingsPanel"),
        tocPanel: document.getElementById("tocPanel"),
        tocList: document.getElementById("tocList"),
        marksList: document.getElementById("marksList"),
        tabToc: document.getElementById("tabToc"),
        tabMarks: document.getElementById("tabMarks"),
        fontSmaller: document.getElementById("fontSmaller"),
        fontBigger: document.getElementById("fontBigger"),
        fontSizeValue: document.getElementById("fontSizeValue"),
        settingsReset: document.getElementById("settingsReset"),
        pdfNote: document.getElementById("pdfNote"),
        toast: document.getElementById("readerToast")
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
    let pdfLib = null;

    function loadPdfJs() {
        if (!pdfjsPromise) {
            pdfjsPromise = import(LIBS.pdf).then(function (lib) {
                lib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
                pdfLib = lib;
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

    const localDb = {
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

    // С reader-cloud.js каждое сохранение книги уходит ещё и в облако
    const db = window.ReaderCloud ? window.ReaderCloud.wrap(localDb) : localDb;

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
                empty.textContent = "Полка пока пустая";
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
        meta.textContent = percent + "%";
        meta.title = "Прочитано";
        // Полоска под книгой: сколько уже прочитано
        const bar = document.createElement("span");
        bar.className = "book-progress";
        const fill = document.createElement("span");
        fill.style.width = percent + "%";
        bar.appendChild(fill);
        if (percent > 0) {
            meta.className += " book-percent";
            meta.appendChild(bar);
            open.appendChild(meta);
        }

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
            const everywhere = window.ReaderCloud && window.ReaderCloud.active();
            if (!window.confirm("Удалить книгу «" + book.title + "» " + (everywhere ? "со всех устройств?" : "с этого устройства?"))) {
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

    // Обложка, если в самой книге её нет: кусочек гравюры и название
    function makeDrawnCover(book) {
        const div = document.createElement("div");
        div.className = "drawn-cover";

        let hash = 0;
        for (let i = 0; i < book.title.length; i++) {
            hash = (hash * 31 + book.title.charCodeAt(i)) % 360;
        }
        div.style.setProperty("--cover-hue", String(hash));
        div.style.backgroundImage = "url(" + window.artCover(book.title) + ")";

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
        const langEl = byLocalName(opf, "language")[0];

        // Оглавление: в ePub 3 это файл nav, в ePub 2 это toc.ncx
        let navPath = "";
        let ncxPath = "";
        Object.keys(manifest).forEach(function (id) {
            const it = manifest[id];
            if (!navPath && /(^|\s)nav(\s|$)/.test(it.props)) {
                navPath = it.href;
            }
            if (!ncxPath && it.type === "application/x-dtbncx+xml") {
                ncxPath = it.href;
            }
        });
        const spineEl = byLocalName(opf, "spine")[0];
        const tocId = spineEl && spineEl.getAttribute("toc");
        if (tocId && manifest[tocId]) {
            ncxPath = manifest[tocId].href;
        }

        return {
            zip: zip,
            title: cleanText(titleEl && titleEl.textContent),
            author: cleanText(authorEl && authorEl.textContent),
            coverPath: coverPath && zip.file(coverPath) ? coverPath : "",
            spine: spine,
            lang: cleanText(langEl && langEl.textContent).slice(0, 20),
            navPath: navPath && zip.file(navPath) ? navPath : "",
            ncxPath: ncxPath && zip.file(ncxPath) ? ncxPath : ""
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
       НАСТРОЙКИ ЧИТАЛКИ (сохраняются в этом браузере)
       ===================================================== */

    const PAPERS = ["white", "sepia", "dark"];
    const FONTS = {
        pt: '"PT Serif", Georgia, "Times New Roman", serif',
        literata: 'Literata, Georgia, "Times New Roman", serif',
        georgia: 'Georgia, "Times New Roman", serif',
        sans: 'Inter, "Segoe UI", Roboto, Arial, sans-serif'
    };
    // Эти шрифты надо скачать, прежде чем раскладывать текст по страницам
    const WEB_FONTS = { pt: '"PT Serif"', literata: "Literata" };
    const FONTS_CSS = "https://fonts.googleapis.com/css2?family=Literata:ital,wght@0,400;0,700;1,400;1,700&family=PT+Serif:ital,wght@0,400;0,700;1,400;1,700&display=swap";
    const LINES = { tight: 1.4, normal: 1.6, loose: 1.85 };
    const MARGINS = { narrow: 16, medium: 30, wide: 48 };
    const SIZE_MIN = 13;
    const SIZE_MAX = 30;

    function defaultSettings() {
        const phone = window.innerWidth < 700;
        const dark = document.documentElement.getAttribute("data-theme") !== "light";
        return {
            size: phone ? 17 : 19,
            font: "pt",
            line: "normal",
            margin: "medium",
            paper: dark ? "dark" : "sepia"
        };
    }

    function loadSettings() {
        const d = defaultSettings();
        try {
            const saved = JSON.parse(localStorage.getItem("readerSettings") || "null");
            if (saved && typeof saved === "object") {
                if (saved.size >= SIZE_MIN && saved.size <= SIZE_MAX) {
                    d.size = Math.round(saved.size);
                }
                if (FONTS[saved.font]) {
                    d.font = saved.font;
                }
                if (LINES[saved.line]) {
                    d.line = saved.line;
                }
                if (MARGINS[saved.margin]) {
                    d.margin = saved.margin;
                }
                if (PAPERS.indexOf(saved.paper) >= 0) {
                    d.paper = saved.paper;
                }
            }
        } catch (e) {}
        return d;
    }

    let settings = loadSettings();

    function saveSettings() {
        try {
            localStorage.setItem("readerSettings", JSON.stringify(settings));
        } catch (e) {}
    }

    // Настройки становятся CSS-переменными у окна читалки
    function applySettings() {
        const r = els.reader;
        const narrow = window.innerWidth < 600;
        r.setAttribute("data-paper", settings.paper);
        r.style.setProperty("--r-font", FONTS[settings.font]);
        r.style.setProperty("--r-size", settings.size + "px");
        r.style.setProperty("--r-line", String(LINES[settings.line]));
        r.style.setProperty("--r-pad", Math.round(MARGINS[settings.margin] * (narrow ? 0.65 : 1)) + "px");
        syncSettingsPanel();
    }

    function syncSettingsPanel() {
        els.fontSizeValue.textContent = String(settings.size);
        els.fontSmaller.disabled = settings.size <= SIZE_MIN;
        els.fontBigger.disabled = settings.size >= SIZE_MAX;
        Array.prototype.forEach.call(els.settingsPanel.querySelectorAll("[data-set]"), function (b) {
            const on = settings[b.getAttribute("data-set")] === b.getAttribute("data-value");
            b.classList.toggle("active", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        const isPdf = state.kind === "pdf";
        els.pdfNote.hidden = !isPdf;
        els.settingsPanel.querySelector(".r-text-settings").hidden = isPdf;
    }

    let fontLinkPromise = null;

    // Скачивает выбранный шрифт (не дольше 3 секунд, иначе читаем запасным)
    function ensureFonts() {
        const family = WEB_FONTS[settings.font];
        if (!family) {
            return Promise.resolve();
        }
        if (!fontLinkPromise) {
            fontLinkPromise = new Promise(function (resolve) {
                const link = document.createElement("link");
                link.rel = "stylesheet";
                link.href = FONTS_CSS;
                link.onload = resolve;
                link.onerror = resolve;
                document.head.appendChild(link);
            });
        }
        const loading = fontLinkPromise.then(function () {
            if (!document.fonts || !document.fonts.load) {
                return null;
            }
            const size = settings.size + "px ";
            return Promise.all([
                size + family,
                "italic " + size + family,
                "bold " + size + family
            ].map(function (f) {
                return document.fonts.load(f).catch(function () {});
            }));
        });
        const timeout = new Promise(function (resolve) {
            setTimeout(resolve, 3000);
        });
        return Promise.race([loading, timeout]);
    }

    function fontReady() {
        const family = WEB_FONTS[settings.font];
        if (!family || !document.fonts || !document.fonts.check) {
            return true;
        }
        try {
            return document.fonts.check(settings.size + "px " + family);
        } catch (e) {
            return true;
        }
    }

    /* =====================================================
       ЧИТАЛКА
       ===================================================== */

    const state = {
        book: null,
        kind: "",
        flip: null,
        pdfPromise: null,
        pdf: null,
        epubPromise: null,
        pdfPages: [],
        pages: [],
        anchors: [],
        toc: [],
        contentLast: 0,
        layout: null,
        stageSize: null,
        urls: [],
        token: 0,
        renderTimer: 0,
        fontPending: false,
        history: false
    };

    function setStatus(text, isError) {
        els.status.textContent = text || "";
        els.status.className = "reader-status" + (isError ? " error" : "");
        els.status.hidden = !text;
    }

    let toastTimer = 0;

    function toast(text) {
        els.toast.textContent = text;
        els.toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            els.toast.hidden = true;
        }, 1800);
    }

    function isTouch() {
        return window.matchMedia && window.matchMedia("(hover: none)").matches;
    }

    function openReader(id) {
        const token = ++state.token;

        state.book = null;
        state.kind = "";
        state.toc = [];
        state.pdfPromise = null;
        state.epubPromise = null;

        els.reader.hidden = false;
        document.body.classList.add("reader-open");
        els.readerTitle.textContent = "";
        els.readerCount.textContent = "";
        els.chapter.textContent = "";
        els.fullscreenButton.hidden = !(document.fullscreenEnabled && els.reader.requestFullscreen);
        closePanels();
        applySettings();
        showUi();
        setStatus("Открываем книгу…");
        // Фокус на само окно: стрелки на клавиатуре сразу листают страницы
        els.reader.tabIndex = -1;
        els.reader.focus({ preventScroll: true });

        // Кнопка «назад» на телефоне закрывает книгу, а не уходит со страницы
        if (!state.history && window.history && history.pushState) {
            history.pushState({ reader: true }, "");
            state.history = true;
        }

        db.get(id).then(function (book) {
            if (!book || token !== state.token) {
                return;
            }
            state.book = book;
            state.kind = book.type === "pdf" ? "pdf" : "epub";
            book.bookmarks = Array.isArray(book.bookmarks) ? book.bookmarks : [];
            els.readerTitle.textContent = book.title;
            book.openedAt = Date.now();
            db.put(book).catch(function () {});
            syncSettingsPanel();

            return Promise.all([
                loadScript(LIBS.pageFlip),
                state.kind === "epub" ? ensureFonts() : null
            ]).then(function () {
                if (token !== state.token) {
                    return;
                }
                return buildBook({
                    anchor: book.anchor || null,
                    page: book.page || 0,
                    progress: book.progress || 0
                });
            });
        }).catch(function (err) {
            if (token === state.token) {
                setStatus("Не получилось открыть книгу: " + errorText(err), true);
            }
        });
    }

    function closeReader(fromHistory) {
        state.token++;
        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(function () {});
        }
        destroyFlip();
        if (state.pdf) {
            state.pdf.destroy();
        }
        state.pdf = null;
        state.pdfPromise = null;
        state.epubPromise = null;
        state.book = null;
        state.kind = "";
        closePanels();
        hideSelPop();
        els.reader.hidden = true;
        document.body.classList.remove("reader-open");
        if (state.history) {
            state.history = false;
            if (!fromHistory) {
                history.back();
            }
        }
        renderShelf();
    }

    window.addEventListener("popstate", function () {
        if (!els.reader.hidden) {
            closeReader(true);
        }
    });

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
        state.pages = [];
        state.anchors = [];
        state.markCache = null;
    }

    // Размер страницы под экран: на широком экране разворот, на узком одна страница.
    // ratio: ширина / высота страницы; extraH: место под номер страницы
    function computeLayout(ratio, flexibleSingle, extraH) {
        const rect = els.stage.getBoundingClientRect();
        const w = rect.width - 16;
        const h = rect.height - 16;
        const imgH = h - (extraH || 0);

        let singleRatio = ratio;
        if (flexibleSingle) {
            singleRatio = Math.max(0.55, Math.min(0.75, w / h));
        }
        const singleW = Math.min(w, imgH * singleRatio, flexibleSingle ? 680 : Infinity);
        const doubleW = Math.min(w / 2, imgH * ratio);

        const useDouble = w > h * 1.05 && doubleW >= 260;
        const pageW = Math.floor(useDouble ? doubleW : singleW);
        const pageH = Math.floor(pageW / (useDouble ? ratio : singleRatio) + (extraH || 0));

        return {
            width: Math.max(120, pageW),
            height: Math.max(160, pageH),
            spread: useDouble,
            stageW: rect.width,
            stageH: rect.height
        };
    }

    // Запоминаем, где читатель сейчас, чтобы после пересборки открыть то же место
    function capturePosition() {
        const book = state.book;
        if (!state.flip) {
            return {
                anchor: book ? book.anchor || null : null,
                page: book ? book.page || 0 : 0,
                progress: book ? book.progress || 0 : 0
            };
        }
        const idx = state.flip.getCurrentPageIndex();
        const total = state.flip.getPageCount();
        return {
            anchor: state.anchors[idx] || (idx > 0 && book ? book.anchor : null) || null,
            page: idx,
            progress: total > 1 ? idx / (total - 1) : 0
        };
    }

    function cmpAnchor(a, b) {
        return (a.c - b.c) || (a.k - b.k) || (a.w - b.w);
    }

    // На какой странице лежит место в тексте
    // Страницы с текстом идут по порядку, поэтому ищем делением пополам
    function pageForAnchor(anchor) {
        if (!anchor || anchor.c < 0 || state.anchors.length < 2) {
            return 0;
        }
        let lo = 1;
        let hi = state.contentLast;
        let found = 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const a = state.anchors[mid];
            if (a && cmpAnchor(a, anchor) <= 0) {
                found = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return found;
    }

    function buildBook(pos) {
        const token = ++state.token;
        destroyFlip();
        setStatus("Открываем книгу…");

        const work = state.kind === "pdf" ? buildPdfPages(token) : buildEpubPages(token);

        return work.then(function (result) {
            if (!result || token !== state.token) {
                return;
            }

            const pages = result.pages;
            const layout = result.layout;
            state.pages = pages;
            state.layout = layout;
            state.markCache = null;
            if (state.kind === "pdf") {
                state.contentLast = pages.length;
            }

            const holder = document.createElement("div");
            holder.className = "book-holder" + (layout.spread ? " spread" : "");
            holder.style.width = (layout.spread ? layout.width * 2 : layout.width) + "px";
            holder.style.height = layout.height + "px";
            els.stage.appendChild(holder);

            const total = pages.length;
            let start;
            if (state.kind === "pdf") {
                start = pos.page || 0;
            } else if (pos.anchor) {
                start = pageForAnchor(pos.anchor);
            } else {
                start = Math.round((pos.progress || 0) * (total - 1));
            }
            start = Math.max(0, Math.min(total - 1, start || 0));

            // PDF: сначала рисуем страницы, которые откроются, чтобы не было пустых листов
            const firstPages = state.kind === "pdf" ? renderPdfRange(start - 1, start + 2) : Promise.resolve();
            return firstPages.then(function () {
                if (token !== state.token) {
                    holder.remove();
                    return;
                }
                startFlip(holder, pages, layout, start);
            });
        }).catch(function (err) {
            if (token === state.token) {
                setStatus("Не получилось открыть книгу: " + errorText(err), true);
            }
        });
    }

    function startFlip(holder, pages, layout, start) {
        const flip = new window.St.PageFlip(holder, {
            width: layout.width,
            height: layout.height,
            size: "fixed",
            showCover: true,
            usePortrait: true,
            autoSize: true,
            drawShadow: true,
            maxShadowOpacity: 0.45,
            flippingTime: 700,
            mobileScrollSupport: true,
            showPageCorners: layout.spread,
            // На развороте страницу можно потянуть за край (только за край,
            // см. setupFlipZones). На одной странице (телефон) листаем
            // своими жестами: так свайп всегда идёт в нужную сторону
            useMouseEvents: layout.spread,
            startPage: start
        });

        setupFlipZones(holder, layout);

        flip.loadFromHTML(pages);
        state.flip = flip;
        state.stageSize = { w: layout.stageW, h: layout.stageH };

        flip.on("flip", function () {
            onPageChange(false, true);
        });
        flip.on("changeOrientation", function () {
            onPageChange(true);
        });

        setStatus("");
        updateRibbons();
        onPageChange(true);
    }

    /*
        ГДЕ ЛИСТАТЬ, А ГДЕ ВЫДЕЛЯТЬ ТЕКСТ

        Листают только узкие полосы у левого и правого края книги:
        нажать или потянуть там. Середина страницы свободна:
        там текст можно выделить мышкой или долгим нажатием
        и скопировать. Ещё листают стрелки внизу и на клавиатуре,
        а на телефоне быстрый свайп, если текст не выделен.
    */

    function selectedText() {
        const sel = window.getSelection ? window.getSelection() : null;
        if (!sel || sel.isCollapsed || !sel.rangeCount) {
            return "";
        }
        const range = sel.getRangeAt(0);
        if (!els.stage.contains(range.commonAncestorContainer)) {
            return "";
        }
        return sel.toString().trim();
    }

    function setupFlipZones(holder, layout) {
        // Ширина полосы для листания у каждого края
        const zoneW = layout.spread
            ? Math.max(36, Math.min(70, layout.width * 0.12))
            : Math.max(44, Math.min(80, layout.width * 0.17));
        holder.style.setProperty("--zone-w", Math.round(zoneW) + "px");

        // Подсказки у краёв: появляются при наведении и ненадолго при открытии
        ["left", "right"].forEach(function (side) {
            const hint = document.createElement("div");
            hint.className = "flip-hint " + side;
            hint.setAttribute("aria-hidden", "true");
            hint.innerHTML = '<svg viewBox="0 0 24 24"><path d="' +
                (side === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7") + '"></path></svg>';
            holder.appendChild(hint);
        });
        holder.classList.add("show-hints");
        setTimeout(function () {
            holder.classList.remove("show-hints");
        }, 1600);

        function zoneAt(x) {
            const rect = holder.getBoundingClientRect();
            if (x < rect.left + zoneW) {
                return "left";
            }
            if (x > rect.right - zoneW) {
                return "right";
            }
            return "";
        }

        // Курсор и подсветка края под мышкой
        holder.addEventListener("pointermove", function (e) {
            if (e.pointerType !== "mouse") {
                return;
            }
            const zone = zoneAt(e.clientX);
            holder.classList.toggle("hover-left", zone === "left");
            holder.classList.toggle("hover-right", zone === "right");
        });
        holder.addEventListener("mouseleave", function () {
            holder.classList.remove("hover-left", "hover-right");
        });

        // На развороте листает сама библиотека, но нажатие в середине
        // до неё не доходит: там выделяют текст
        if (layout.spread) {
            ["mousedown", "touchstart"].forEach(function (type) {
                holder.addEventListener(type, function (e) {
                    const point = e.touches ? e.touches[0] : e;
                    if (!point || !zoneAt(point.clientX)) {
                        e.stopPropagation();
                    }
                }, { capture: true, passive: true });
            });
        }

        let start = null;

        holder.addEventListener("pointerdown", function (e) {
            start = { x: e.clientX, y: e.clientY, t: Date.now(), zone: zoneAt(e.clientX), type: e.pointerType };
        });

        holder.addEventListener("pointercancel", function () {
            start = null;
        });

        holder.addEventListener("pointerup", function (e) {
            if (!start || !state.flip) {
                return;
            }
            const s = start;
            start = null;
            const dx = e.clientX - s.x;
            const dy = e.clientY - s.y;
            const isTap = Math.abs(dx) < 12 && Math.abs(dy) < 12;

            if (panelOpen()) {
                if (isTap) {
                    closePanels();
                }
                return;
            }

            // Выделили текст: ничего не листаем и панели не трогаем
            if (selectedText()) {
                return;
            }

            if (layout.spread) {
                // Края разворота обрабатывает библиотека; касание середины
                // на сенсорном экране показывает или прячет панели
                if (isTap && !s.zone && s.type !== "mouse") {
                    toggleUi();
                }
                return;
            }

            const quick = Date.now() - s.t < 500;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && (s.zone || quick)) {
                if (dx < 0) {
                    state.flip.flipNext("bottom");
                } else {
                    state.flip.flipPrev("bottom");
                }
                return;
            }

            if (isTap) {
                if (s.zone === "right") {
                    state.flip.flipNext("bottom");
                } else if (s.zone === "left") {
                    state.flip.flipPrev("bottom");
                } else if (s.type !== "mouse") {
                    toggleUi();
                }
            }
        });
    }

    /* ---------- Окошко «Копировать / Перевести» над выделенным текстом ---------- */

    const selPop = document.createElement("div");
    selPop.className = "sel-pop";
    selPop.hidden = true;
    selPop.innerHTML =
        '<button type="button" data-act="copy">Копировать</button>' +
        '<button type="button" data-act="translate">Перевести</button>';
    els.reader.appendChild(selPop);

    // Нажатие на кнопку не должно снимать выделение
    selPop.addEventListener("mousedown", function (e) {
        e.preventDefault();
    });

    selPop.addEventListener("click", function (e) {
        const btn = e.target.closest("button");
        const text = selectedText();
        if (!btn || !text) {
            hideSelPop();
            return;
        }
        if (btn.getAttribute("data-act") === "copy") {
            copyText(text);
        } else {
            // Текст уходит в Google Переводчик только по этой кнопке,
            // в новой вкладке. Сам сайт никуда его не отправляет.
            const url = "https://translate.google.com/?sl=auto&tl=ru&op=translate&text=" +
                encodeURIComponent(text.slice(0, 4500));
            window.open(url, "_blank", "noopener,noreferrer");
        }
    });

    function copyText(text) {
        function fallback() {
            let ok = false;
            try {
                ok = document.execCommand("copy");
            } catch (e) {}
            toast(ok ? "Скопировано" : "Не получилось скопировать: нажмите Ctrl+C");
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                toast("Скопировано");
            }, fallback);
        } else {
            fallback();
        }
    }

    function hideSelPop() {
        selPop.hidden = true;
    }

    function updateSelPop() {
        if (els.reader.hidden || panelOpen()) {
            hideSelPop();
            return;
        }
        const text = selectedText();
        if (!text) {
            hideSelPop();
            return;
        }
        const range = window.getSelection().getRangeAt(0);
        let rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) {
            const rects = range.getClientRects();
            if (!rects.length) {
                hideSelPop();
                return;
            }
            rect = rects[0];
        }

        selPop.hidden = false;
        const popW = selPop.offsetWidth;
        const popH = selPop.offsetHeight;
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        let left = rect.left + rect.width / 2 - popW / 2;
        left = Math.max(8, Math.min(vw - popW - 8, left));

        // На телефоне своё меню браузера стоит над выделением, поэтому наше ниже
        let top = isTouch() ? rect.bottom + 12 : rect.top - popH - 10;
        if (top < 60) {
            top = rect.bottom + 12;
        }
        if (top + popH > vh - 70) {
            top = Math.max(60, rect.top - popH - 10);
        }
        selPop.style.left = Math.round(left) + "px";
        selPop.style.top = Math.round(top) + "px";
        showUi();
    }

    let selTimer = 0;
    document.addEventListener("selectionchange", function () {
        clearTimeout(selTimer);
        selTimer = setTimeout(updateSelPop, 200);
    });

    function visiblePages() {
        if (!state.flip) {
            return [];
        }
        const idx = state.flip.getCurrentPageIndex();
        const total = state.flip.getPageCount();
        const spread = state.flip.getOrientation() === "landscape";
        if (spread && idx > 0 && idx + 1 < total) {
            return [idx, idx + 1];
        }
        return [idx];
    }

    // Номер страницы для подписи: в ePub обложка и «Конец» без номера
    function pageLabel(idx) {
        if (state.kind === "pdf") {
            return String(idx + 1);
        }
        if (idx <= 0 || idx > state.contentLast) {
            return "";
        }
        return String(idx);
    }

    function pageTotal() {
        return state.kind === "pdf" ? state.pages.length : state.contentLast;
    }

    function countText(list) {
        const labels = list.map(pageLabel).filter(Boolean);
        if (!labels.length) {
            return list[0] === 0 ? "Обложка" : "Конец";
        }
        return "Стр. " + labels.join("–") + " из " + pageTotal();
    }

    function chapterFor(idx) {
        let title = "";
        state.toc.forEach(function (item) {
            if (item.page <= idx) {
                title = item.title;
            }
        });
        return title;
    }

    function onPageChange(skipSave, byFlip) {
        if (!state.flip) {
            return;
        }
        const idx = state.flip.getCurrentPageIndex();
        const total = state.flip.getPageCount();
        const list = visiblePages();

        els.readerCount.textContent = countText(list);
        els.chapter.textContent = chapterFor(list[list.length - 1]);

        els.slider.max = String(Math.max(0, total - 1));
        els.slider.value = String(idx);

        els.prev.disabled = idx <= 0;
        els.next.disabled = list[list.length - 1] >= total - 1;

        const marked = list.some(function (i) { return bookmarksOnPage(i).length; });
        els.bookmarkButton.classList.toggle("active", marked);
        els.bookmarkButton.setAttribute("aria-pressed", marked ? "true" : "false");
        els.bookmarkButton.setAttribute("aria-label", marked ? "Убрать закладку" : "Поставить закладку");
        els.bookmarkButton.disabled = !list.some(canBookmark);

        if (state.kind === "pdf") {
            schedulePdfRender(idx);
        }

        hideSelPop();

        if (byFlip && isTouch() && !panelOpen()) {
            hideUi();
        }

        if (!skipSave && state.book) {
            const book = state.book;
            book.page = idx;
            book.progress = total > 1 ? idx / (total - 1) : 0;
            if (state.kind === "epub") {
                book.anchor = state.anchors[idx] || (idx === 0 ? null : book.anchor);
            }
            db.put(book).catch(function () {});
        }
    }

    function goTo(index) {
        if (!state.flip) {
            return;
        }
        const total = state.flip.getPageCount();
        state.flip.turnToPage(Math.max(0, Math.min(total - 1, index)));
        onPageChange();
    }

    /* ---------- Закладки ---------- */

    function canBookmark(idx) {
        if (state.kind === "pdf") {
            return true;
        }
        return Boolean(state.anchors[idx]);
    }

    function bookmarkPage(bm) {
        return state.kind === "pdf" ? bm.page : pageForAnchor(bm.anchor);
    }

    // Какие закладки на какой странице (считаем один раз, потом берём готовое)
    function bookmarksOnPage(idx) {
        if (!state.book || !state.pages.length) {
            return [];
        }
        if (!state.markCache) {
            state.markCache = {};
            state.book.bookmarks.forEach(function (bm) {
                const p = bookmarkPage(bm);
                (state.markCache[p] = state.markCache[p] || []).push(bm);
            });
        }
        return state.markCache[idx] || [];
    }

    function pageSnippet(idx) {
        const page = state.pages[idx];
        const body = page && page.querySelector(".page-body");
        const text = body ? Array.prototype.map.call(body.children, function (el) {
            return el.textContent;
        }).join(" ").replace(/\s+/g, " ").trim() : "";
        return text.length > 90 ? text.slice(0, 90).replace(/\s+\S*$/, "") + "…" : text;
    }

    function toggleBookmark() {
        const book = state.book;
        if (!book || !state.flip) {
            return;
        }
        const list = visiblePages();
        const existing = [];
        list.forEach(function (i) {
            bookmarksOnPage(i).forEach(function (bm) { existing.push(bm); });
        });

        if (existing.length) {
            book.bookmarks = book.bookmarks.filter(function (bm) {
                return existing.indexOf(bm) < 0;
            });
            toast("Закладка убрана");
        } else {
            const idx = list.filter(canBookmark)[0];
            if (idx === undefined) {
                return;
            }
            const bm = {
                id: Date.now().toString(36),
                at: Date.now(),
                chapter: chapterFor(idx)
            };
            if (state.kind === "pdf") {
                bm.page = idx;
                bm.label = "Страница " + (idx + 1);
            } else {
                bm.anchor = state.anchors[idx];
                bm.label = pageSnippet(idx) || "Страница " + idx;
            }
            book.bookmarks.push(bm);
            toast("Закладка поставлена");
        }

        state.markCache = null;
        db.put(book).catch(function () {});
        updateRibbons();
        onPageChange(true);
        if (!els.tocPanel.hidden) {
            renderMarks();
        }
    }

    // Красная ленточка на страницах с закладкой
    function updateRibbons() {
        state.pages.forEach(function (page, i) {
            page.classList.toggle("has-bookmark", bookmarksOnPage(i).length > 0);
        });
    }

    /* ---------- Панели: настройки, оглавление, закладки ---------- */

    function panelOpen() {
        return !els.settingsPanel.hidden || !els.tocPanel.hidden;
    }

    function closePanels() {
        els.settingsPanel.hidden = true;
        els.tocPanel.hidden = true;
        els.settingsButton.classList.remove("active");
        els.tocButton.classList.remove("active");
    }

    function openPanel(panel, button) {
        const wasOpen = !panel.hidden;
        closePanels();
        if (wasOpen) {
            return;
        }
        panel.hidden = false;
        button.classList.add("active");
        hideSelPop();
        showUi();
    }

    els.settingsButton.addEventListener("click", function () {
        syncSettingsPanel();
        openPanel(els.settingsPanel, els.settingsButton);
    });

    els.tocButton.addEventListener("click", function () {
        renderToc();
        renderMarks();
        selectTab(state.toc.length ? "toc" : "marks");
        openPanel(els.tocPanel, els.tocButton);
    });

    function selectTab(name) {
        const toc = name === "toc";
        els.tabToc.setAttribute("aria-selected", toc ? "true" : "false");
        els.tabMarks.setAttribute("aria-selected", toc ? "false" : "true");
        els.tocList.hidden = !toc;
        els.marksList.hidden = toc;
    }

    els.tabToc.addEventListener("click", function () { selectTab("toc"); });
    els.tabMarks.addEventListener("click", function () { selectTab("marks"); });

    function listItem(title, sub, page, onClick) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "r-item";
        const t = document.createElement("span");
        t.className = "r-item-title";
        t.textContent = title;
        b.appendChild(t);
        if (sub) {
            const s = document.createElement("span");
            s.className = "r-item-sub";
            s.textContent = sub;
            b.appendChild(s);
        }
        const p = document.createElement("span");
        p.className = "r-item-page";
        p.textContent = page;
        b.appendChild(p);
        b.addEventListener("click", onClick);
        return b;
    }

    function emptyNote(text) {
        const p = document.createElement("p");
        p.className = "r-empty";
        p.textContent = text;
        return p;
    }

    function renderToc() {
        els.tocList.textContent = "";
        if (!state.toc.length) {
            els.tocList.appendChild(emptyNote("В этой книге нет оглавления."));
            return;
        }
        const current = state.flip ? state.flip.getCurrentPageIndex() : 0;
        let currentItem = null;
        state.toc.forEach(function (item) {
            const b = listItem(item.title, "", pageLabel(item.page), function () {
                closePanels();
                goTo(item.page);
            });
            b.style.paddingLeft = (12 + Math.min(item.depth, 4) * 16) + "px";
            if (item.page <= current) {
                currentItem = b;
            }
            els.tocList.appendChild(b);
        });
        if (currentItem) {
            currentItem.classList.add("current");
        }
    }

    function renderMarks() {
        els.marksList.textContent = "";
        const book = state.book;
        const marks = book ? book.bookmarks.slice() : [];
        if (!marks.length) {
            els.marksList.appendChild(emptyNote("Закладок пока нет. Нажмите на значок закладки вверху, и страница сохранится здесь."));
            return;
        }
        marks.sort(function (a, b) { return bookmarkPage(a) - bookmarkPage(b); });
        marks.forEach(function (bm) {
            const page = bookmarkPage(bm);
            const row = document.createElement("div");
            row.className = "r-mark";
            row.appendChild(listItem(bm.label, bm.chapter || "", pageLabel(page) ? "стр. " + pageLabel(page) : "", function () {
                closePanels();
                goTo(page);
            }));
            const del = document.createElement("button");
            del.type = "button";
            del.className = "r-mark-delete";
            del.setAttribute("aria-label", "Удалить закладку");
            del.textContent = "×";
            del.addEventListener("click", function () {
                book.bookmarks = book.bookmarks.filter(function (x) { return x !== bm; });
                state.markCache = null;
                db.put(book).catch(function () {});
                updateRibbons();
                onPageChange(true);
                renderMarks();
            });
            row.appendChild(del);
            els.marksList.appendChild(row);
        });
    }

    /* ---------- Изменение настроек ---------- */

    let rebuildTimer = 0;

    function changeSetting(key, value) {
        if (settings[key] === value) {
            return;
        }
        settings[key] = value;
        saveSettings();
        applySettings();
        if (key !== "paper" && state.kind === "epub" && state.book) {
            clearTimeout(rebuildTimer);
            rebuildTimer = setTimeout(function () {
                const pos = capturePosition();
                ensureFonts().then(function () {
                    if (state.book) {
                        buildBook(pos);
                    }
                });
            }, 250);
        }
    }

    Array.prototype.forEach.call(els.settingsPanel.querySelectorAll("[data-set]"), function (b) {
        b.addEventListener("click", function () {
            changeSetting(b.getAttribute("data-set"), b.getAttribute("data-value"));
        });
    });

    els.fontSmaller.addEventListener("click", function () {
        changeSetting("size", Math.max(SIZE_MIN, settings.size - 1));
    });

    els.fontBigger.addEventListener("click", function () {
        changeSetting("size", Math.min(SIZE_MAX, settings.size + 1));
    });

    els.settingsReset.addEventListener("click", function () {
        const d = defaultSettings();
        Object.keys(d).forEach(function (k) {
            if (k !== "paper") {
                settings[k] = d[k];
            }
        });
        settings.paper = d.paper;
        saveSettings();
        applySettings();
        if (state.kind === "epub" && state.book) {
            const pos = capturePosition();
            ensureFonts().then(function () {
                if (state.book) {
                    buildBook(pos);
                }
            });
        }
    });

    // Шрифт докачался позже, чем книга открылась: раскладываем страницы заново
    if (document.fonts && document.fonts.addEventListener) {
        document.fonts.addEventListener("loadingdone", function () {
            if (state.fontPending && state.kind === "epub" && state.flip && fontReady()) {
                state.fontPending = false;
                buildBook(capturePosition());
            }
        });
    }

    /* ---------- Панели сами прячутся, чтобы не мешать тексту ---------- */

    let hideTimer = 0;
    let barHover = false;

    function showUi() {
        els.reader.classList.remove("ui-hidden");
        clearTimeout(hideTimer);
        if (!isTouch()) {
            hideTimer = setTimeout(hideUi, 3500);
        }
    }

    function hideUi() {
        if (panelOpen() || barHover || els.reader.hidden || selectedText()) {
            return;
        }
        // Кнопка в фокусе с клавиатуры: панель не прячем
        const active = document.activeElement;
        if (active && active.closest && active.closest(".reader-bar")) {
            try {
                if (active.matches(":focus-visible")) {
                    return;
                }
            } catch (e) {}
        }
        els.reader.classList.add("ui-hidden");
    }

    function toggleUi() {
        if (els.reader.classList.contains("ui-hidden")) {
            showUi();
        } else {
            els.reader.classList.add("ui-hidden");
        }
    }

    let lastMove = 0;
    els.reader.addEventListener("mousemove", function () {
        const now = Date.now();
        if (now - lastMove > 200) {
            lastMove = now;
            showUi();
        }
    });

    Array.prototype.forEach.call(els.reader.querySelectorAll(".reader-bar"), function (bar) {
        bar.addEventListener("mouseenter", function () { barHover = true; showUi(); });
        bar.addEventListener("mouseleave", function () { barHover = false; showUi(); });
        bar.addEventListener("focusin", showUi);
    });

    // Нажатие мимо открытой панели закрывает её
    els.stage.addEventListener("pointerdown", function () {
        if (panelOpen()) {
            closePanels();
        }
    }, true);

    /* ---------- Во весь экран ---------- */

    els.fullscreenButton.addEventListener("click", function () {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(function () {});
        } else if (els.reader.requestFullscreen) {
            els.reader.requestFullscreen().catch(function () {
                toast("Этот браузер не разрешил полный экран");
            });
        }
    });

    document.addEventListener("fullscreenchange", function () {
        const on = Boolean(document.fullscreenElement);
        els.reader.classList.toggle("is-fullscreen", on);
        els.fullscreenButton.setAttribute("aria-label", on ? "Выйти из полного экрана" : "Во весь экран");
    });

    /* ---------- Страницы PDF ---------- */

    const PDF_FOOT = 30;

    function getPdf() {
        if (!state.pdfPromise) {
            state.pdfPromise = openPdf(state.book.file).then(function (pdf) {
                state.pdf = pdf;
                return pdf;
            });
        }
        return state.pdfPromise;
    }

    function buildPdfPages(token) {
        return getPdf().then(function (pdf) {
            if (token !== state.token) {
                return null;
            }
            return pdf.getPage(1).then(function (p1) {
                const vp = p1.getViewport({ scale: 1 });
                const layout = computeLayout(vp.width / vp.height, false, PDF_FOOT);

                const pages = [];
                for (let i = 1; i <= pdf.numPages; i++) {
                    const div = document.createElement("div");
                    div.className = "book-page pdf-page";
                    if (i === 1 || i === pdf.numPages) {
                        div.setAttribute("data-density", "hard");
                    }
                    // Страница показывается картинкой: при листании библиотека
                    // делает копию страницы, и картинка в копии не пропадает
                    const box = document.createElement("div");
                    box.className = "pdf-image";
                    const img = document.createElement("img");
                    img.alt = "";
                    box.appendChild(img);
                    div.appendChild(box);
                    const num = document.createElement("div");
                    num.className = "page-number";
                    num.textContent = String(i);
                    div.appendChild(num);
                    pages.push(div);
                    state.pdfPages.push({ box: box, img: img, text: null, url: "", done: false, busy: null });
                }

                if (!state.toc.length) {
                    loadPdfOutline(pdf);
                }
                return { pages: pages, layout: layout };
            });
        });
    }

    // Оглавление PDF (если оно есть в файле)
    function loadPdfOutline(pdf) {
        const book = state.book;
        pdf.getOutline().then(function (outline) {
            const flat = [];
            (function walk(items, depth) {
                (items || []).forEach(function (item) {
                    if (flat.length < 500) {
                        flat.push({ title: cleanText(item.title) || "Без названия", depth: depth, dest: item.dest });
                        walk(item.items, depth + 1);
                    }
                });
            })(outline, 0);

            return Promise.all(flat.map(function (item) {
                const dest = typeof item.dest === "string" ? pdf.getDestination(item.dest) : Promise.resolve(item.dest);
                return dest.then(function (d) {
                    if (!Array.isArray(d) || d[0] === null || d[0] === undefined) {
                        return null;
                    }
                    return typeof d[0] === "object" ? pdf.getPageIndex(d[0]) : d[0];
                }).catch(function () {
                    return null;
                }).then(function (page) {
                    return typeof page === "number" ? { title: item.title, depth: item.depth, page: page } : null;
                });
            }));
        }).then(function (items) {
            if (state.book === book && items) {
                state.toc = items.filter(Boolean);
                onPageChange(true);
            }
        }).catch(function () {});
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
        const size = state.layout || computeLayout(0.7, false, PDF_FOOT);
        const boxW = size.width;
        const boxH = size.height - PDF_FOOT;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        let pdfPage = null;
        slot.busy = pdf.getPage(i + 1).then(function (page) {
            pdfPage = page;
            const vp1 = page.getViewport({ scale: 1 });
            const scale = Math.min(boxW / vp1.width, boxH / vp1.height) * dpr;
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
                renderPdfText(slot, pdfPage, boxW, boxH, token);
            }
        }).catch(function () {}).then(function () {
            slot.busy = null;
        });
        return slot.busy;
    }

    // Невидимый слой текста поверх картинки PDF: его можно выделить и скопировать.
    // Если в PDF нет текста (например, скан), выделять будет нечего
    function renderPdfText(slot, page, boxW, boxH, token) {
        if (!pdfLib || !pdfLib.TextLayer || !page) {
            return;
        }
        const vp1 = page.getViewport({ scale: 1 });
        const scale = Math.min(boxW / vp1.width, boxH / vp1.height);
        const viewport = page.getViewport({ scale: scale });
        const layer = document.createElement("div");
        layer.className = "textLayer";
        layer.style.setProperty("--scale-factor", String(scale));
        layer.style.left = "calc(50% - " + (viewport.width / 2) + "px)";
        layer.style.top = "calc(50% - " + (viewport.height / 2) + "px)";

        page.getTextContent().then(function (content) {
            if (token !== state.token || !slot.done) {
                return;
            }
            const tl = new pdfLib.TextLayer({ textContentSource: content, container: layer, viewport: viewport });
            return tl.render().then(function () {
                if (token !== state.token || !slot.done) {
                    return;
                }
                if (slot.text) {
                    slot.text.remove();
                }
                slot.box.appendChild(layer);
                slot.text = layer;
            });
        }).catch(function () {});
    }

    // Далёкие страницы чистим, чтобы толстая книга не съела память телефона
    function freeFarPdfPages(index) {
        state.pdfPages.forEach(function (slot, i) {
            if (slot.done && Math.abs(i - index) > 10) {
                slot.img.removeAttribute("src");
                URL.revokeObjectURL(slot.url);
                slot.url = "";
                slot.done = false;
                if (slot.text) {
                    slot.text.remove();
                    slot.text = null;
                }
            }
        });
    }

    /* ---------- Текст ePub: главы, абзацы, курсив и жирный ---------- */

    const BLOCK_TAGS = {
        p: 1, div: 1, section: 1, article: 1, main: 1, aside: 1, header: 1, footer: 1,
        h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, ul: 1, ol: 1, li: 1, blockquote: 1,
        pre: 1, table: 1, thead: 1, tbody: 1, tr: 1, td: 1, th: 1, figure: 1,
        figcaption: 1, dl: 1, dt: 1, dd: 1, body: 1, hr: 1, nav: 1, center: 1
    };
    const SKIP_TAGS = { script: 1, style: 1, head: 1, title: 1, noscript: 1, template: 1 };
    const ITALIC_TAGS = { em: 1, i: 1, cite: 1, dfn: 1, var: 1 };
    const BOLD_TAGS = { strong: 1, b: 1 };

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

    function styleFlags(node, style) {
        const tag = node.localName;
        const css = (node.getAttribute && node.getAttribute("style")) || "";
        return {
            b: style.b || Boolean(BOLD_TAGS[tag]) || /font-weight\s*:\s*(bold|[6-9]00)/i.test(css),
            i: style.i || Boolean(ITALIC_TAGS[tag]) || /font-style\s*:\s*italic/i.test(css)
        };
    }

    function hasText(runs) {
        return runs.some(function (r) { return r.t && r.t.trim(); });
    }

    // Превращает главу в список блоков: заголовки, абзацы (с курсивом и жирным), картинки.
    // ids: где в главе стоят метки (#id), на них ссылается оглавление
    function collectBlocks(root, out, ids) {
        let runs = [];

        function flush() {
            if (hasText(runs)) {
                out.push({ type: "p", runs: runs });
            }
            runs = [];
        }

        function noteId(node) {
            const id = node.getAttribute("id") || (node.localName === "a" && node.getAttribute("name"));
            if (id && !(id in ids)) {
                ids[id] = out.length;
            }
        }

        function addImage(node) {
            const href = imageHref(node);
            if (href) {
                flush();
                out.push({ type: "img", href: href });
            }
        }

        function addInline(node, style) {
            if (node.nodeType === 3) {
                runs.push({ t: node.nodeValue, b: style.b, i: style.i });
                return;
            }
            if (node.nodeType !== 1 || SKIP_TAGS[node.localName]) {
                return;
            }
            noteId(node);
            const tag = node.localName;
            if (tag === "br") {
                runs.push({ br: true });
                return;
            }
            if (tag === "img" || tag === "image" || tag === "svg") {
                addImage(node);
                return;
            }
            const st = styleFlags(node, style);
            Array.prototype.forEach.call(node.childNodes, function (child) {
                if (isBlock(child)) {
                    flush();
                    handleBlock(child);
                } else {
                    addInline(child, st);
                }
            });
        }

        function handleBlock(node) {
            noteId(node);
            const tag = node.localName;
            if (tag === "img" || tag === "svg") {
                addImage(node);
                return;
            }
            if (tag === "hr") {
                out.push({ type: "hr" });
                return;
            }
            if (Array.prototype.some.call(node.childNodes, isBlock)) {
                collectBlocks(node, out, ids);
                return;
            }

            const outer = runs;
            runs = [];
            const st = styleFlags(node, { b: false, i: false });
            Array.prototype.forEach.call(node.childNodes, function (child) {
                addInline(child, st);
            });
            const mine = runs;
            runs = outer;

            if (!hasText(mine)) {
                return;
            }
            if (/^h[1-6]$/.test(tag)) {
                out.push({ type: "h", level: Number(tag.charAt(1)), runs: mine });
            } else {
                out.push({ type: tag === "pre" ? "pre" : "p", runs: mine });
            }
        }

        Array.prototype.forEach.call(root.childNodes, function (node) {
            if (isBlock(node)) {
                flush();
                handleBlock(node);
            } else {
                addInline(node, { b: false, i: false });
            }
        });
        flush();
    }

    // Абзац режется на кусочки-слова, у каждого свой стиль
    function tokenize(block) {
        if (block.tokens) {
            return block.tokens;
        }
        const pre = block.type === "pre";
        const raw = [];
        block.runs.forEach(function (r) {
            if (r.br) {
                raw.push({ br: true });
                return;
            }
            const text = pre ? r.t : r.t.replace(/\s+/g, " ");
            text.split(/(\s+)/).forEach(function (piece) {
                if (piece) {
                    raw.push({ t: piece, b: r.b, i: r.i, s: !piece.trim() });
                }
            });
        });
        const tokens = [];
        raw.forEach(function (tk) {
            const prev = tokens[tokens.length - 1];
            if (!pre && tk.s && (!prev || prev.s || prev.br)) {
                return;
            }
            if (!pre && tk.br && prev && prev.s) {
                tokens.pop();
            }
            tokens.push(tk);
        });
        while (tokens.length && (tokens[0].s || tokens[0].br)) {
            tokens.shift();
        }
        while (tokens.length && (tokens[tokens.length - 1].s || tokens[tokens.length - 1].br)) {
            tokens.pop();
        }
        block.tokens = tokens;
        return tokens;
    }

    function fillEl(el, tokens) {
        el.textContent = "";
        let i = 0;
        while (i < tokens.length) {
            const tk = tokens[i];
            if (tk.br) {
                el.appendChild(document.createElement("br"));
                i++;
                continue;
            }
            let text = "";
            const b = tk.b;
            const it = tk.i;
            while (i < tokens.length && !tokens[i].br && tokens[i].b === b && tokens[i].i === it) {
                text += tokens[i].t;
                i++;
            }
            let node = document.createTextNode(text);
            if (it) {
                const em = document.createElement("em");
                em.appendChild(node);
                node = em;
            }
            if (b) {
                const strong = document.createElement("strong");
                strong.appendChild(node);
                node = strong;
            }
            el.appendChild(node);
        }
    }

    function childrenNamed(el, name) {
        return Array.prototype.filter.call(el.children || [], function (c) {
            return c.localName === name;
        });
    }

    // Оглавление книги: из nav (ePub 3) или toc.ncx (ePub 2)
    function readEpubToc(epub) {
        const out = [];

        function add(title, href, base, depth) {
            if (!href || out.length >= 1000) {
                return;
            }
            const parts = String(href).split("#");
            out.push({
                title: cleanText(title) || "Без названия",
                path: resolvePath(base, parts[0] || base.split("/").pop()),
                frag: parts[1] ? decodeURIComponent(parts[1]) : "",
                depth: depth
            });
        }

        if (epub.navPath) {
            return epub.zip.file(epub.navPath).async("string").then(function (text) {
                const doc = parseXml(text, "application/xhtml+xml");
                const navs = byLocalName(doc, "nav");
                const nav = navs.filter(function (n) {
                    return (n.getAttribute("epub:type") || n.getAttributeNS("http://www.idpf.org/2007/ops", "type") || "") === "toc";
                })[0] || navs[0];
                const ol = nav && (childrenNamed(nav, "ol")[0] || byLocalName(nav, "ol")[0]);
                (function walk(list, depth) {
                    if (!list) {
                        return;
                    }
                    childrenNamed(list, "li").forEach(function (li) {
                        const a = childrenNamed(li, "a")[0] || byLocalName(li, "a")[0];
                        if (a) {
                            add(a.textContent, a.getAttribute("href"), epub.navPath, depth);
                        }
                        walk(childrenNamed(li, "ol")[0], depth + 1);
                    });
                })(ol, 0);
                return out;
            }).catch(function () { return out; });
        }

        if (epub.ncxPath) {
            return epub.zip.file(epub.ncxPath).async("string").then(function (text) {
                const doc = parseXml(text);
                const map = byLocalName(doc, "navMap")[0];
                (function walk(parent, depth) {
                    if (!parent) {
                        return;
                    }
                    childrenNamed(parent, "navPoint").forEach(function (np) {
                        const label = byLocalName(np, "text")[0];
                        const content = childrenNamed(np, "content")[0];
                        add(label && label.textContent, content && content.getAttribute("src"), epub.ncxPath, depth);
                        walk(np, depth + 1);
                    });
                })(map, 0);
                return out;
            }).catch(function () { return out; });
        }

        return Promise.resolve(out);
    }

    // Загружает все главы книги один раз за открытие
    function getEpub() {
        if (state.epubPromise) {
            return state.epubPromise;
        }
        state.epubPromise = openEpub(state.book.file).then(function (epub) {
            const chapters = [];
            const pathIndex = {};
            let chain = Promise.resolve();

            epub.spine.forEach(function (path) {
                chain = chain.then(function () {
                    return epub.zip.file(path).async("string").then(function (text) {
                        const doc = parseXml(text, "application/xhtml+xml");
                        const body = byLocalName(doc, "body")[0] || doc.documentElement;
                        const blocks = [];
                        const ids = {};
                        collectBlocks(body, blocks, ids);
                        blocks.forEach(function (b) {
                            if (b.type === "img") {
                                b.path = resolvePath(path, b.href);
                            }
                        });
                        // Глава, где только обложка, не нужна: обложка уже есть
                        const onlyCover = blocks.length === 1 && blocks[0].type === "img" && blocks[0].path === epub.coverPath;
                        if (blocks.length && !onlyCover) {
                            pathIndex[path] = chapters.length;
                            chapters.push({ path: path, blocks: blocks, ids: ids });
                        }
                    });
                });
            });

            return chain.then(function () {
                return readEpubToc(epub);
            }).then(function (toc) {
                epub.chapters = chapters;
                epub.pathIndex = pathIndex;
                epub.tocRaw = toc;
                return epub;
            });
        });
        state.epubPromise.catch(function () {
            state.epubPromise = null;
        });
        return state.epubPromise;
    }

    function imageUrl(epub, path) {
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

    // Раскладывает текст по страницам нужного размера
    function buildEpubPages(token) {
        return getEpub().then(function (epub) {
            if (token !== state.token) {
                return null;
            }
            // Ссылки на картинки делаем заново: старые очищены при пересборке
            epub.imageUrls = {};
            state.fontPending = !fontReady();

            const layout = computeLayout(0.68, true, 0);
            const lineH = settings.size * LINES[settings.line];

            const measure = document.createElement("div");
            measure.className = "book-measure";
            els.stage.appendChild(measure);

            const pages = [];
            const anchors = [];
            let body = null;

            function newPage(anchor) {
                const page = document.createElement("div");
                page.className = "book-page text-page";
                page.style.width = layout.width + "px";
                page.style.height = layout.height + "px";
                const inner = document.createElement("div");
                inner.className = "page-inner";
                body = document.createElement("div");
                body.className = "page-body";
                if (epub.lang) {
                    body.lang = epub.lang;
                }
                const num = document.createElement("div");
                num.className = "page-number";
                inner.appendChild(body);
                inner.appendChild(num);
                page.appendChild(inner);
                measure.appendChild(page);
                pages.push(page);
                anchors.push(anchor);
                // Высота для картинок: не больше страницы
                page.style.setProperty("--body-h", body.clientHeight + "px");
            }

            function overflows() {
                return body.scrollHeight > body.clientHeight + 1;
            }

            function spaceLeft() {
                const last = body.lastElementChild;
                if (!last) {
                    return body.clientHeight;
                }
                return body.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
            }

            function makeTextEl(block) {
                if (block.type === "h") {
                    return document.createElement(block.level <= 2 ? "h2" : "h3");
                }
                return document.createElement(block.type === "pre" ? "pre" : "p");
            }

            // Кладёт абзац на страницы, разрезая по словам, если не влезает
            function placeText(block, c, k) {
                let rest = tokenize(block);
                let offset = 0;
                let continued = false;

                // Заголовок внизу страницы переносим на следующую
                if (block.type === "h" && body.childNodes.length && spaceLeft() < lineH * 4) {
                    newPage({ c: c, k: k, w: 0 });
                }

                while (rest.length) {
                    const el = makeTextEl(block);
                    if (continued) {
                        el.classList.add("cont");
                    }
                    fillEl(el, rest);
                    body.appendChild(el);
                    if (!overflows()) {
                        return;
                    }

                    // Ищем, сколько слов влезает (двоичный поиск)
                    let lo = 0;
                    let hi = rest.length;
                    while (lo < hi) {
                        const mid = Math.ceil((lo + hi) / 2);
                        fillEl(el, rest.slice(0, mid));
                        if (overflows()) {
                            hi = mid - 1;
                        } else {
                            lo = mid;
                        }
                    }

                    // Заголовок не режем: переносим целиком
                    if (block.type === "h" && lo < rest.length) {
                        lo = 0;
                    }

                    if (lo === 0) {
                        body.removeChild(el);
                        if (!body.childNodes.length) {
                            // Даже одно слово не влезает: кладём как есть
                            fillEl(el, rest);
                            body.appendChild(el);
                            newPage({ c: c, k: k + 1, w: 0 });
                            return;
                        }
                        newPage({ c: c, k: k, w: offset });
                        continue;
                    }

                    fillEl(el, rest.slice(0, lo));
                    offset += lo;
                    rest = rest.slice(lo);
                    while (rest.length && (rest[0].s || rest[0].br)) {
                        rest = rest.slice(1);
                        offset++;
                    }
                    continued = true;
                    if (rest.length) {
                        newPage({ c: c, k: k, w: offset });
                    }
                }
            }

            function placeImage(block, anchor) {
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
                            newPage(anchor);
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
            anchors.push(null);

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
            epub.chapters.forEach(function (chapter, c) {
                chain = chain.then(function () {
                    if (token !== state.token) {
                        return;
                    }
                    // Каждая глава с новой страницы
                    if (!body || body.childNodes.length) {
                        newPage({ c: c, k: 0, w: 0 });
                    } else {
                        anchors[anchors.length - 1] = { c: c, k: 0, w: 0 };
                    }
                    let inner = Promise.resolve();
                    chapter.blocks.forEach(function (block, k) {
                        inner = inner.then(function () {
                            if (token !== state.token) {
                                return;
                            }
                            if (block.type === "img") {
                                return placeImage(block, { c: c, k: k, w: 0 });
                            }
                            if (block.type === "hr") {
                                const hr = document.createElement("hr");
                                body.appendChild(hr);
                                if (overflows()) {
                                    body.removeChild(hr);
                                }
                                return;
                            }
                            placeText(block, c, k);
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
                if (body && !body.childNodes.length && pages.length > 1) {
                    pages.pop().remove();
                    anchors.pop();
                }

                // Номера страниц: обложка без номера, первая страница текста = 1
                pages.forEach(function (p, i) {
                    const num = p.querySelector(".page-number");
                    if (num) {
                        num.textContent = String(i);
                    }
                });

                // Задняя обложка
                const back = document.createElement("div");
                back.className = "book-page back-page";
                back.setAttribute("data-density", "hard");
                const end = document.createElement("span");
                end.textContent = "Конец";
                back.appendChild(end);
                pages.push(back);
                anchors.push(null);

                state.anchors = anchors;
                state.contentLast = pages.length - 2;

                // Оглавление: главы и метки → страницы
                state.toc = (epub.tocRaw || []).map(function (item) {
                    const c = epub.pathIndex[item.path];
                    if (c === undefined) {
                        return null;
                    }
                    const k = item.frag && item.frag in epub.chapters[c].ids ? epub.chapters[c].ids[item.frag] : 0;
                    return {
                        title: item.title,
                        depth: item.depth,
                        page: pageForAnchor({ c: c, k: k, w: 0 })
                    };
                }).filter(Boolean);

                return { pages: pages, layout: layout };
            });
        });
    }

    /* ---------- Управление читалкой ---------- */

    els.close.addEventListener("click", function () {
        closeReader(false);
    });

    els.prev.addEventListener("click", function () {
        if (state.flip) {
            state.flip.flipPrev("bottom");
        }
    });

    els.next.addEventListener("click", function () {
        if (state.flip) {
            state.flip.flipNext("bottom");
        }
    });

    els.bookmarkButton.addEventListener("click", toggleBookmark);

    // Ползунок: пока тянешь, видно номер страницы; отпустил: переход
    els.slider.addEventListener("input", function () {
        const idx = Number(els.slider.value);
        els.readerCount.textContent = countText([idx]);
        els.chapter.textContent = chapterFor(idx);
    });

    els.slider.addEventListener("change", function () {
        goTo(Number(els.slider.value));
    });

    document.addEventListener("keydown", function (e) {
        if (els.reader.hidden) {
            return;
        }
        const tag = e.target && e.target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") {
            if (e.key === "Escape") {
                e.target.blur();
            }
            return;
        }
        if (e.key === "Escape") {
            if (panelOpen()) {
                closePanels();
            } else if (selectedText()) {
                window.getSelection().removeAllRanges();
                hideSelPop();
            } else {
                closeReader(false);
            }
        } else if ((e.key === "ArrowLeft" || e.key === "PageUp") && state.flip) {
            e.preventDefault();
            state.flip.flipPrev("bottom");
        } else if ((e.key === "ArrowRight" || e.key === "PageDown") && state.flip) {
            e.preventDefault();
            state.flip.flipNext("bottom");
        }
    });

    // Повернули телефон или поменяли размер окна: пересобираем страницы
    let resizeTimer = 0;
    window.addEventListener("resize", function () {
        if (els.reader.hidden || !state.book) {
            return;
        }
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            if (!state.flip || !state.stageSize) {
                return;
            }
            const rect = els.stage.getBoundingClientRect();
            if (Math.abs(rect.width - state.stageSize.w) < 40 && Math.abs(rect.height - state.stageSize.h) < 40) {
                return;
            }
            applySettings();
            buildBook(capturePosition());
        }, 300);
    });

    if (window.ReaderCloud) {
        // сначала PIN и книги из облака, потом полка
        window.ReaderCloud.start(localDb, renderShelf, function (text) {
            showMessage(text, "");
        });
    } else {
        renderShelf();
    }
})();
