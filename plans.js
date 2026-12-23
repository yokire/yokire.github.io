/*
    ПЛАНЫ: что посмотреть и во что поиграть

    Список аниме, фильмов, сериалов и игр. У каждой записи:
    название, тип, статус (хочу / смотрю или играю / готово),
    обложка (ссылка на картинку или своё фото), ссылка на страницу
    с информацией и заметка.

    Всё хранится в этом браузере (localStorage, ключ plansData).
    Свою картинку сайт уменьшает до 360 пикселей в ширину,
    чтобы влезло побольше записей.
*/

(function () {
    const STORAGE_KEY = "plansData";

    const TYPES = [
        { id: "anime", name: "Аниме", hue: 330 },
        { id: "film", name: "Фильм", hue: 210 },
        { id: "series", name: "Сериал", hue: 150 },
        { id: "game", name: "Игра", hue: 30 }
    ];

    const TYPE_FILTERS = [
        { id: "all", name: "Все" },
        { id: "anime", name: "Аниме" },
        { id: "film", name: "Фильмы" },
        { id: "series", name: "Сериалы" },
        { id: "game", name: "Игры" }
    ];

    // Слово «смотрю» для игры звучит странно, поэтому у игр «играю»
    const STATUSES = [
        { id: "planned", name: "Хочу" },
        { id: "progress", name: "Смотрю / играю" },
        { id: "done", name: "Готово" },
        { id: "dropped", name: "Брошено" }
    ];

    function statusName(statusId, typeId) {
        if (statusId === "progress") {
            return typeId === "game" ? "Играю" : "Смотрю";
        }
        if (statusId === "done") {
            return typeId === "game" ? "Пройдено" : "Просмотрено";
        }
        const s = STATUSES.find(function (x) { return x.id === statusId; });
        return s ? s.name : "";
    }

    function typeOf(id) {
        return TYPES.find(function (t) { return t.id === id; }) || TYPES[0];
    }

    /* ---------- Хранение ---------- */

    function load() {
        let data = null;
        try {
            data = JSON.parse(localStorage.getItem(STORAGE_KEY));
        } catch (e) {
            data = null;
        }
        if (!data || !Array.isArray(data.items)) {
            data = { version: 1, items: [] };
        }
        return data;
    }

    const data = load();

    function save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            return true;
        } catch (e) {
            return false;
        }
    }

    /* ---------- Фильтры ---------- */

    let typeFilter = "all";
    let statusFilter = "all";
    let searchText = "";
    let sortMode = "new";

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

    function renderFilters() {
        const typeBox = document.getElementById("typeFilters");
        typeBox.textContent = "";
        TYPE_FILTERS.forEach(function (f) {
            const count = f.id === "all"
                ? data.items.length
                : data.items.filter(function (x) { return x.type === f.id; }).length;
            const b = makeEl("button", "pl-chip" + (typeFilter === f.id ? " is-active" : ""));
            b.type = "button";
            b.setAttribute("aria-pressed", typeFilter === f.id ? "true" : "false");
            b.appendChild(makeEl("span", "", f.name));
            b.appendChild(makeEl("span", "pl-count", String(count)));
            b.addEventListener("click", function () {
                typeFilter = f.id;
                render();
            });
            typeBox.appendChild(b);
        });

        // Вкладки статусов, как на GitHub: открытые / закрытые
        const statusBox = document.getElementById("statusTabs");
        statusBox.textContent = "";
        const inType = data.items.filter(function (x) {
            return typeFilter === "all" || x.type === typeFilter;
        });
        [{ id: "all", name: "Все" }].concat(STATUSES).forEach(function (s) {
            const count = s.id === "all"
                ? inType.length
                : inType.filter(function (x) { return x.status === s.id; }).length;
            const b = makeEl("button", "pl-status-tab" + (statusFilter === s.id ? " is-active" : ""));
            b.type = "button";
            b.setAttribute("aria-pressed", statusFilter === s.id ? "true" : "false");
            b.appendChild(makeEl("span", "pl-status-dot pl-dot-" + s.id));
            b.appendChild(makeEl("span", "", s.name));
            b.appendChild(makeEl("span", "pl-count", String(count)));
            b.addEventListener("click", function () {
                statusFilter = s.id;
                render();
            });
            statusBox.appendChild(b);
        });
    }

    function visibleItems() {
        const q = searchText.trim().toLowerCase();
        const list = data.items.filter(function (x) {
            return (typeFilter === "all" || x.type === typeFilter) &&
                (statusFilter === "all" || x.status === statusFilter) &&
                (!q || x.title.toLowerCase().indexOf(q) !== -1 || (x.note || "").toLowerCase().indexOf(q) !== -1);
        });

        list.sort(function (a, b) {
            if (sortMode === "title") {
                return a.title.localeCompare(b.title, "ru");
            }
            if (sortMode === "rating") {
                return (b.rating || 0) - (a.rating || 0) || b.added - a.added;
            }
            return (b.updated || b.added) - (a.updated || a.added);
        });
        return list;
    }

    /* ---------- Сетка обложек ---------- */

    // Обложка-заглушка: цвет по типу и название крупно
    function drawnCover(item) {
        const t = typeOf(item.type);
        const cover = makeEl("span", "pl-drawn");
        cover.style.setProperty("--pl-hue", t.hue);
        cover.appendChild(makeEl("span", "pl-drawn-type", t.name));
        cover.appendChild(makeEl("span", "pl-drawn-title", item.title));
        return cover;
    }

    function coverEl(item) {
        if (!item.cover) {
            return drawnCover(item);
        }
        const img = makeEl("img");
        img.alt = "";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        img.src = item.cover;
        // Картинка по ссылке не открылась — показываем заглушку
        img.addEventListener("error", function () {
            if (img.parentNode) {
                img.parentNode.replaceChild(drawnCover(item), img);
            }
        });
        return img;
    }

    function renderGrid() {
        const grid = document.getElementById("planGrid");
        grid.textContent = "";
        const list = visibleItems();

        document.getElementById("planEmpty").hidden = list.length > 0;
        document.getElementById("planEmptyText").textContent = data.items.length
            ? "Под эти фильтры ничего не подходит."
            : "Список пока пуст. Нажмите «Добавить», чтобы записать первое аниме, фильм, сериал или игру.";

        list.forEach(function (item) {
            const card = makeEl("article", "pl-card");

            const open = makeEl("button", "pl-card-open");
            open.type = "button";
            open.setAttribute("aria-label", "Изменить: " + item.title);
            open.addEventListener("click", function () {
                openEditor(item.id);
            });

            // Внутри кнопки можно только строчные теги, поэтому span
            const cover = makeEl("span", "pl-cover");
            cover.appendChild(coverEl(item));
            cover.appendChild(makeEl("span", "pl-badge pl-type-" + item.type, typeOf(item.type).name));
            if (item.rating) {
                cover.appendChild(makeEl("span", "pl-rating", "★ " + item.rating));
            }
            open.appendChild(cover);
            card.appendChild(open);

            const body = makeEl("div", "pl-card-body");
            body.appendChild(makeEl("h3", "pl-title", item.title));

            const meta = makeEl("div", "pl-meta");
            const status = makeEl("span", "pl-status");
            status.appendChild(makeEl("span", "pl-status-dot pl-dot-" + item.status));
            status.appendChild(makeEl("span", "", statusName(item.status, item.type)));
            meta.appendChild(status);

            if (item.link) {
                const link = makeEl("a", "pl-link", "Инфо ↗");
                link.href = item.link;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.title = "Открыть страницу о нём";
                meta.appendChild(link);
            }
            body.appendChild(meta);
            card.appendChild(body);
            grid.appendChild(card);
        });
    }

    function render() {
        renderFilters();
        renderGrid();
    }

    /* ---------- Окно «Добавить / изменить» ---------- */

    const dialog = document.getElementById("planDialog");
    const form = document.getElementById("planForm");
    const fTitle = document.getElementById("planTitle");
    const fLink = document.getElementById("planLink");
    const fCoverUrl = document.getElementById("planCoverUrl");
    const fCoverFile = document.getElementById("planCoverFile");
    const fNote = document.getElementById("planNote");
    const fRating = document.getElementById("planRating");
    const preview = document.getElementById("planCoverPreview");
    const formError = document.getElementById("planFormError");

    let editingId = null;
    let editType = "anime";
    let editStatus = "planned";
    let editCover = "";

    function renderSegment(boxId, options, current, onPick, nameFn) {
        const box = document.getElementById(boxId);
        box.textContent = "";
        options.forEach(function (o) {
            const b = makeEl("button", "pl-seg" + (o.id === current ? " is-active" : ""), nameFn ? nameFn(o) : o.name);
            b.type = "button";
            b.setAttribute("aria-pressed", o.id === current ? "true" : "false");
            b.addEventListener("click", function () {
                onPick(o.id);
            });
            box.appendChild(b);
        });
    }

    function refreshSegments() {
        renderSegment("planTypes", TYPES, editType, function (id) {
            editType = id;
            refreshSegments();
            refreshPreview();
        });
        renderSegment("planStatuses", STATUSES, editStatus, function (id) {
            editStatus = id;
            refreshSegments();
        }, function (o) {
            return statusName(o.id, editType);
        });
    }

    function refreshPreview() {
        preview.textContent = "";
        preview.appendChild(coverEl({
            title: fTitle.value.trim() || "Название",
            type: editType,
            cover: editCover
        }));
        document.getElementById("planCoverClear").hidden = !editCover;
    }

    function openEditor(id) {
        const item = id ? data.items.find(function (x) { return x.id === id; }) : null;
        editingId = item ? item.id : null;
        editType = item ? item.type : (typeFilter !== "all" ? typeFilter : "anime");
        editStatus = item ? item.status : "planned";
        editCover = item ? item.cover || "" : "";

        document.getElementById("planDialogTitle").textContent = item ? "Изменить запись" : "Новая запись";
        fTitle.value = item ? item.title : "";
        fLink.value = item ? item.link || "" : "";
        fCoverUrl.value = item && item.cover && item.cover.indexOf("data:") !== 0 ? item.cover : "";
        fCoverFile.value = "";
        fNote.value = item ? item.note || "" : "";
        fRating.value = item && item.rating ? String(item.rating) : "";
        formError.hidden = true;
        document.getElementById("planDelete").hidden = !item;

        refreshSegments();
        refreshPreview();

        if (typeof dialog.showModal === "function") {
            dialog.showModal();
        } else {
            dialog.setAttribute("open", "");
        }
        fTitle.focus();
    }

    function closeEditor() {
        if (typeof dialog.close === "function") {
            dialog.close();
        } else {
            dialog.removeAttribute("open");
        }
    }

    // Ссылка должна начинаться с http:// или https://
    function cleanUrl(text) {
        const v = text.trim();
        if (!v) {
            return "";
        }
        try {
            const u = new URL(v);
            return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
        } catch (e) {
            return null;
        }
    }

    fTitle.addEventListener("input", refreshPreview);

    fCoverUrl.addEventListener("change", function () {
        const url = cleanUrl(fCoverUrl.value);
        if (url === null) {
            showFormError("Ссылка на обложку должна начинаться с https://");
            return;
        }
        formError.hidden = true;
        editCover = url;
        refreshPreview();
    });

    document.getElementById("planCoverUpload").addEventListener("click", function () {
        fCoverFile.click();
    });

    // Своя картинка: уменьшаем до 360px в ширину и храним в браузере
    fCoverFile.addEventListener("change", function () {
        const file = fCoverFile.files && fCoverFile.files[0];
        if (!file) {
            return;
        }
        if (!/^image\//.test(file.type)) {
            showFormError("Это не картинка. Выберите файл JPG, PNG или WebP.");
            return;
        }
        const reader = new FileReader();
        reader.onload = function () {
            const img = new Image();
            img.onload = function () {
                const scale = Math.min(1, 360 / img.width);
                const canvas = document.createElement("canvas");
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
                editCover = canvas.toDataURL("image/jpeg", 0.82);
                fCoverUrl.value = "";
                formError.hidden = true;
                refreshPreview();
            };
            img.onerror = function () {
                showFormError("Не получилось открыть эту картинку.");
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });

    document.getElementById("planCoverClear").addEventListener("click", function () {
        editCover = "";
        fCoverUrl.value = "";
        fCoverFile.value = "";
        refreshPreview();
    });

    function showFormError(text) {
        formError.textContent = text;
        formError.hidden = false;
    }

    form.addEventListener("submit", function (event) {
        event.preventDefault();

        const title = fTitle.value.trim().replace(/\s+/g, " ");
        if (!title) {
            showFormError("Впишите название.");
            fTitle.focus();
            return;
        }
        const link = cleanUrl(fLink.value);
        if (link === null) {
            showFormError("Ссылка на информацию должна начинаться с https://");
            fLink.focus();
            return;
        }
        if (fCoverUrl.value.trim()) {
            const coverUrl = cleanUrl(fCoverUrl.value);
            if (coverUrl === null) {
                showFormError("Ссылка на обложку должна начинаться с https://");
                fCoverUrl.focus();
                return;
            }
            editCover = coverUrl;
        }
        const rating = parseInt(fRating.value, 10);

        const now = Date.now();
        const values = {
            title: title.slice(0, 120),
            type: editType,
            status: editStatus,
            cover: editCover,
            link: link,
            note: fNote.value.trim().slice(0, 500),
            rating: rating >= 1 && rating <= 10 ? rating : 0,
            updated: now
        };

        const before = JSON.stringify(data.items);
        if (editingId) {
            const item = data.items.find(function (x) { return x.id === editingId; });
            Object.assign(item, values);
        } else {
            values.id = "p" + now.toString(36) + Math.random().toString(36).slice(2, 6);
            values.added = now;
            data.items.push(values);
        }

        if (!save()) {
            // Не влезло в память браузера: возвращаем как было
            data.items = JSON.parse(before);
            showFormError("Память браузера заполнена. Уберите свою картинку или вставьте ссылку на обложку вместо файла.");
            return;
        }

        closeEditor();
        render();
    });

    document.getElementById("planCancel").addEventListener("click", closeEditor);

    document.getElementById("planDelete").addEventListener("click", function () {
        const item = data.items.find(function (x) { return x.id === editingId; });
        if (!item || !confirm("Удалить «" + item.title + "» из планов?")) {
            return;
        }
        data.items = data.items.filter(function (x) { return x.id !== editingId; });
        save();
        closeEditor();
        render();
    });

    /* ---------- Верхняя панель ---------- */

    document.getElementById("addPlanButton").addEventListener("click", function () {
        openEditor(null);
    });

    document.getElementById("planSearch").addEventListener("input", function (event) {
        searchText = event.target.value;
        renderGrid();
    });

    document.getElementById("planSort").addEventListener("change", function (event) {
        sortMode = event.target.value;
        renderGrid();
    });

    render();
})();
