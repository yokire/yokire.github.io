/*
    ПЛАН ТВ: что посмотреть и во что поиграть

    Один общий список. На каждой обложке галочка: серая значит
    «буду смотреть», яркая зелёная со свечением значит «просмотрено»
    (у игр «пройдено»). Одно нажатие переключает её, запись остаётся
    на своём месте. Сверху видно, сколько уже просмотрено.
    Оценка и своё мнение есть только у отмеченных записей.

    Список аниме, фильмов, сериалов и игр. У каждой записи:
    название, тип, статус (хочу / смотрю или играю / готово),
    обложка (ссылка на картинку или своё фото), ссылка на страницу
    с информацией и описание.

    Части одной франшизы (сезоны, трилогии, продолжения) связаны
    общим названием серии. На странице они стоят одним блоком
    по порядку номеров: часть 1, часть 2 и так далее.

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

    // Отметка «просмотрено». Старые статусы из прошлых версий:
    // «готово» и «брошено» считаются просмотренными, остальное нет.
    function listOf(item) {
        return item.status === "done" || item.status === "dropped" ? "done" : "planned";
    }

    function watchedWord(type) {
        return type === "game" ? "Прошёл" : "Посмотрел";
    }

    function watchedBadge(type) {
        return type === "game" ? "Пройдено" : "Просмотрено";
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

    /* ---------- Пример: все «Мстители» по порядку ---------- */

    // Добавляется один раз. Если удалить, сам больше не появится.
    const EXAMPLE_KEY = "plansExampleAvengers";
    const WIKI = "https://en.wikipedia.org/wiki/";
    const POSTER = "https://upload.wikimedia.org/wikipedia/en/";

    const AVENGERS = [
        {
            title: "Мстители",
            year: 2012,
            cover: POSTER + "8/8a/The_Avengers_%282012_film%29_poster.jpg",
            link: WIKI + "The_Avengers_(2012_film)",
            note: "Ник Фьюри собирает Железного человека, Капитана Америку, Тора, Халка, Чёрную вдову и Соколиного глаза в одну команду. Им нужно остановить Локи, который ведёт армию пришельцев на Нью-Йорк."
        },
        {
            title: "Мстители: Эра Альтрона",
            year: 2015,
            cover: POSTER + "f/ff/Avengers_Age_of_Ultron_poster.jpg",
            link: WIKI + "Avengers:_Age_of_Ultron",
            note: "Тони Старк и Брюс Бэннер создают искусственный разум Альтрон, чтобы он защищал Землю. Альтрон решает, что главная угроза миру это сами люди, и команде приходится разгребать ошибку Старка."
        },
        {
            title: "Мстители: Война бесконечности",
            year: 2018,
            cover: POSTER + "4/4d/Avengers_Infinity_War_poster.jpg",
            link: WIKI + "Avengers:_Infinity_War",
            note: "Танос собирает шесть Камней Бесконечности, чтобы одним щелчком стереть половину жизни во Вселенной. Мстители вместе со Стражами Галактики пытаются его остановить."
        },
        {
            title: "Мстители: Финал",
            year: 2019,
            cover: POSTER + "0/0d/Avengers_Endgame_poster.jpg",
            link: WIKI + "Avengers:_Endgame",
            note: "Уцелевшие герои ищут способ вернуть всех, кого забрал щелчок Таноса. Последняя глава истории первых Мстителей."
        },
        {
            title: "Мстители: Судный день",
            year: 2026,
            cover: POSTER + "e/ee/Avengers_Doomsday_poster.jpg",
            link: WIKI + "Avengers:_Doomsday",
            note: "Первая большая встреча героев после «Финала». Против всех выходит Доктор Дум, его играет Роберт Дауни-младший. В кино с 18 декабря 2026."
        },
        {
            title: "Мстители: Секретные войны",
            year: 2027,
            cover: "",
            link: WIKI + "Avengers:_Secret_Wars",
            upcoming: true,
            note: "Продолжение «Судного дня». Пока только анонс: выход назначен на 17 декабря 2027."
        }
    ];

    function addExampleOnce() {
        let done = false;
        try {
            done = localStorage.getItem(EXAMPLE_KEY) === "1";
        } catch (e) {
            return;
        }
        if (done) {
            return;
        }
        const now = Date.now();
        AVENGERS.forEach(function (film, i) {
            data.items.push({
                id: "pavengers" + (i + 1),
                title: film.title,
                type: "film",
                status: "planned",
                series: "Мстители",
                part: i + 1,
                year: film.year,
                upcoming: !!film.upcoming,
                cover: film.cover,
                link: film.link,
                note: film.note,
                rating: 0,
                added: now - (AVENGERS.length - i),
                updated: now - (AVENGERS.length - i)
            });
        });
        if (save()) {
            try {
                localStorage.setItem(EXAMPLE_KEY, "1");
            } catch (e) {
                // ничего: пример просто добавится ещё раз в следующий раз
            }
        }
    }

    addExampleOnce();

    /* ---------- Большой список аниме (anime-list.js) ---------- */

    // Каждый этап добавляется один раз. Сезоны одной франшизы
    // становятся одной серией, серия сразу свёрнута, чтобы
    // страница не растягивалась на километр.
    const STAGES_KEY = "plansAnimeStages";
    const MAL_SEARCH = "https://myanimelist.net/anime.php?q=";

    function slug(text) {
        return text.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40);
    }

    // Ссылка «Инфо» ищет сезон на MyAnimeList только по-английски:
    // «Сезон 2» превращается в «Season 2», русские названия частей
    // заменяются английским запросом из anime-list.js.
    function infoLink(en, s, i) {
        let q = en;
        if (s[5]) {
            q = s[5];
        } else if (i > 0) {
            const m = /^Сезон (\d+)$/.exec(s[0]);
            if (m) {
                q += " Season " + m[1];
            } else if (/^[\x20-\x7e]+$/.test(s[0])) {
                q += " " + s[0];
            } else if (s[1]) {
                q += " " + s[1];
            }
        }
        return MAL_SEARCH + encodeURIComponent(q);
    }

    const animeLinks = {};

    (window.ANIME_STAGES || []).forEach(function (stage) {
        stage.list.forEach(function (fr) {
            fr[2].forEach(function (s, i) {
                animeLinks["anime-" + slug(fr[1]) + "-" + (i + 1)] = infoLink(fr[1], s, i);
            });
        });
    });

    function importAnimeStages() {
        const stages = window.ANIME_STAGES;
        if (!Array.isArray(stages) || !stages.length) {
            return;
        }
        let done = [];
        try {
            done = JSON.parse(localStorage.getItem(STAGES_KEY)) || [];
        } catch (e) {
            done = [];
        }
        const ids = {};
        data.items.forEach(function (x) { ids[x.id] = true; });
        if (!Array.isArray(data.collapsed)) {
            data.collapsed = [];
        }
        const newStages = [];
        let now = Date.now();

        stages.forEach(function (stage) {
            if (done.indexOf(stage.id) !== -1) {
                return;
            }
            newStages.push(stage.id);
            stage.list.forEach(function (fr) {
                const ru = fr[0];
                const en = fr[1];
                const series = ru + " (" + en + ")";
                const key = seriesKey(series);
                fr[2].forEach(function (s, i) {
                    const id = "anime-" + slug(en) + "-" + (i + 1);
                    if (ids[id]) {
                        return;
                    }
                    ids[id] = true;
                    const eps = s[2] ? s[2] + " " + plural(s[2], ["серия", "серии", "серий"]) + ". " : "";
                    now += 1;
                    data.items.push({
                        id: id,
                        title: ru + ": " + s[0],
                        type: "anime",
                        status: "planned",
                        series: series,
                        part: i + 1,
                        year: s[1] || null,
                        upcoming: !!s[4],
                        cover: manualCover(id),
                        link: infoLink(en, s, i),
                        note: eps + s[3],
                        rating: 0,
                        added: now,
                        updated: now
                    });
                });
                if (data.collapsed.indexOf(key) === -1) {
                    data.collapsed.push(key);
                }
            });
        });

        if (newStages.length && save()) {
            try {
                localStorage.setItem(STAGES_KEY, JSON.stringify(done.concat(newStages)));
            } catch (e) {
                // этап добавится ещё раз, но записи с теми же id пропустятся
            }
        }
    }

    importAnimeStages();

    /* ---------- OVA и спешлы к аниме (anime-extras.js) ---------- */

    // Дополнительные выпуски встают в серию своей франшизы сразу после
    // сезона, после которого вышли. Номера сезона у них нет, место в серии
    // задаёт поле order, а вид (OVA, спешл) показывается вместо «Сезон N».
    function importAnimeExtras() {
        const packs = window.ANIME_EXTRAS;
        if (!Array.isArray(packs) || !packs.length) {
            return;
        }
        let done = [];
        try {
            done = JSON.parse(localStorage.getItem(STAGES_KEY)) || [];
        } catch (e) {
            done = [];
        }
        const ruByEn = {};
        (window.ANIME_STAGES || []).forEach(function (stage) {
            stage.list.forEach(function (fr) {
                ruByEn[fr[1]] = fr[0];
            });
        });
        const ids = {};
        data.items.forEach(function (x) { ids[x.id] = true; });
        const newPacks = [];
        let now = Date.now();

        packs.forEach(function (pack) {
            if (done.indexOf(pack.id) !== -1) {
                return;
            }
            newPacks.push(pack.id);
            pack.list.forEach(function (fr) {
                const en = fr[0];
                const ru = ruByEn[en];
                if (!ru) {
                    return;
                }
                const series = ru + " (" + en + ")";
                fr[1].forEach(function (x, i) {
                    const id = "anime-" + slug(en) + "-x" + x[8];
                    if (ids[id]) {
                        return;
                    }
                    ids[id] = true;
                    let eps = "";
                    if (x[4]) {
                        eps = x[4] + " " + plural(x[4], ["серия", "серии", "серий"]);
                        if (x[5]) {
                            eps += " по " + x[5] + " мин";
                        }
                        eps += ". ";
                    }
                    now += 1;
                    data.items.push({
                        id: id,
                        title: ru + ": " + x[2],
                        type: "anime",
                        status: "planned",
                        series: series,
                        part: 0,
                        extra: x[1],
                        order: x[0] + 0.5 + i / 100,
                        year: x[3] || null,
                        upcoming: false,
                        cover: x[9] || "",
                        link: MAL_SEARCH + encodeURIComponent(x[7]),
                        note: eps + x[6],
                        rating: 0,
                        added: now,
                        updated: now
                    });
                });
            });
        });

        if (newPacks.length && save()) {
            try {
                localStorage.setItem(STAGES_KEY, JSON.stringify(done.concat(newPacks)));
            } catch (e) {
                // добавится ещё раз, но записи с теми же id пропустятся
            }
        }
    }

    importAnimeExtras();

    /* ---------- Обложки для списка аниме ---------- */

    // Обложки подобраны вручную в anime-covers.js. Раньше сайт искал
    // их сам и часто брал не тот сезон, поэтому один раз меняем
    // найденные поиском обложки на подобранные и чиним ссылки «Инфо»
    // с русским словом «Сезон». Свою обложку или ссылку, которую
    // ты поставил в окне «Изменить», сайт не трогает.
    const COVERS_KEY = "plansAnimeCoversV1";

    // Обложки OVA и спешлов из anime-extras.js по id записи
    const extraCovers = {};
    (window.ANIME_EXTRAS || []).forEach(function (pack) {
        pack.list.forEach(function (fr) {
            fr[1].forEach(function (x) {
                extraCovers["anime-" + slug(fr[0]) + "-x" + x[8]] = x[9];
            });
        });
    });

    function manualCover(id) {
        const c = (window.ANIME_COVERS || {})[id];
        return c ? c[1] : (extraCovers[id] || "");
    }

    function wasAutoCover(url) {
        return /^https:\/\/(cdn\.myanimelist\.net|s\d+\.anilist\.co)\//.test(url || "");
    }

    function applyManualCovers() {
        if (localStorage.getItem(COVERS_KEY)) {
            return;
        }
        let changed = false;
        data.items.forEach(function (item) {
            if (item.id.indexOf("anime-") !== 0) {
                return;
            }
            const link = animeLinks[item.id];
            if (link && item.link !== link && (item.link || "").indexOf(MAL_SEARCH) === 0) {
                item.link = link;
                changed = true;
            }
            const own = item.cover && !wasAutoCover(item.cover);
            if (own) {
                return;
            }
            const url = manualCover(item.id);
            if (item.cover !== url || item.coverMiss) {
                item.cover = url;
                delete item.coverMiss;
                changed = true;
            }
        });
        if ((!changed || save()) && window.ANIME_COVERS) {
            try {
                localStorage.setItem(COVERS_KEY, "1");
            } catch (e) {
                // проверим ещё раз при следующем открытии
            }
        }
    }

    applyManualCovers();

    /* ---------- Серии ---------- */

    function seriesKey(name) {
        return (name || "").trim().replace(/\s+/g, " ").toLowerCase();
    }

    // Для аниме и сериалов пишем «Сезон», для фильмов и игр «Часть»
    function partWord(type) {
        return type === "anime" || type === "series" ? "Сезон" : "Часть";
    }

    function plural(n, forms) {
        const a = n % 100;
        const b = n % 10;
        if (a > 10 && a < 20) {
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

    function partsInSeries(key) {
        return data.items
            .filter(function (x) { return x.series && seriesKey(x.series) === key; })
            .sort(byPart);
    }

    // По номеру части, без номера в конце, потом по году
    function byPart(a, b) {
        const pa = a.extra ? a.order : (a.part || 9999);
        const pb = b.extra ? b.order : (b.part || 9999);
        return pa - pb || (a.year || 9999) - (b.year || 9999) || a.added - b.added;
    }

    function seriesNames() {
        const seen = {};
        const names = [];
        data.items.forEach(function (x) {
            const k = seriesKey(x.series);
            if (k && !seen[k]) {
                seen[k] = true;
                names.push(x.series.trim());
            }
        });
        return names.sort(function (a, b) { return a.localeCompare(b, "ru"); });
    }

    function isCollapsed(key) {
        return Array.isArray(data.collapsed) && data.collapsed.indexOf(key) !== -1;
    }

    function setCollapsed(key, value) {
        const list = Array.isArray(data.collapsed) ? data.collapsed : [];
        data.collapsed = list.filter(function (k) { return k !== key; });
        if (value) {
            data.collapsed.push(key);
        }
        save();
    }

    /* ---------- Фильтры ---------- */

    let typeFilter = "all";
    let searchText = "";
    let sortMode = "title";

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

        // Сверху счётчик: сколько всего и сколько уже просмотрено
        const box = document.getElementById("statusTabs");
        box.textContent = "";
        const inType = data.items.filter(function (x) {
            return typeFilter === "all" || x.type === typeFilter;
        });
        const done = inType.filter(function (x) { return listOf(x) === "done"; }).length;
        box.appendChild(makeEl("span", "pl-total", "Всего " + inType.length));
        const badge = makeEl("span", "pl-watched-count" + (done ? " is-lit" : ""));
        badge.appendChild(makeEl("span", "", "✓ " + (typeFilter === "game" ? "Пройдено" : "Просмотрено")));
        badge.appendChild(makeEl("strong", "", done + " из " + inType.length));
        box.appendChild(badge);
    }

    function visibleItems() {
        const q = searchText.trim().toLowerCase();
        const list = data.items.filter(function (x) {
            return (typeFilter === "all" || x.type === typeFilter) &&
                (!q || x.title.toLowerCase().indexOf(q) !== -1 ||
                    (x.series || "").toLowerCase().indexOf(q) !== -1 ||
                    (x.note || "").toLowerCase().indexOf(q) !== -1 ||
                    (x.review || "").toLowerCase().indexOf(q) !== -1);
        });

        list.sort(function (a, b) {
            if (sortMode === "title") {
                // Серия стоит по своему названию, внутри по номерам частей
                return (a.series || a.title).localeCompare(b.series || b.title, "ru") || byPart(a, b);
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

    // У части записей обложки не было (например, у сезона, который ещё
    // не вышел). Один раз ставим подобранную обложку туда, где пусто.
    function fillEmptyCovers() {
        const key = "plansAnimeCoversV2";
        if (localStorage.getItem(key)) {
            return;
        }
        let changed = false;
        data.items.forEach(function (item) {
            if (item.id.indexOf("anime-") === 0 && !item.cover) {
                const url = manualCover(item.id);
                if (url) {
                    item.cover = url;
                    delete item.coverMiss;
                    changed = true;
                }
            }
        });
        if (!changed || save()) {
            try {
                localStorage.setItem(key, "1");
            } catch (e) {
                // попробуем при следующем открытии
            }
        }
    }

    fillEmptyCovers();

    // Сервер картинок Kitsu иногда отвечает с ошибкой, и одна и та же
    // обложка то грузится, то нет. Поэтому при ошибке сайт пробует ещё
    // раз, потом другие размеры той же картинки и подобранную обложку,
    // и только потом рисует заглушку.
    function coverCandidates(item) {
        const list = [item.cover];
        const m = /^(https:\/\/media\.kitsu\.(?:app|io)\/anime\/poster_images\/\d+\/)large(\.jpg)$/.exec(item.cover);
        if (m) {
            list.push(m[1] + "medium" + m[2], m[1] + "small" + m[2], m[1] + "original" + m[2]);
        }
        const manual = item.id ? manualCover(item.id) : "";
        if (manual && list.indexOf(manual) === -1) {
            list.push(manual);
        }
        return list;
    }

    function coverEl(item) {
        if (!item.cover) {
            return drawnCover(item);
        }
        const img = makeEl("img");
        img.alt = "";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        const urls = coverCandidates(item);
        let step = 0;
        let retried = false;
        img.src = urls[0];
        img.addEventListener("error", function () {
            if (!retried) {
                // первая ошибка: через пару секунд ещё раз ту же ссылку
                retried = true;
                const again = urls[step];
                setTimeout(function () {
                    img.src = again;
                }, 2500);
                return;
            }
            step += 1;
            if (step < urls.length) {
                img.src = urls[step];
                return;
            }
            // ни одна ссылка не открылась — показываем заглушку
            if (img.parentNode) {
                img.parentNode.replaceChild(drawnCover(item), img);
            }
        });
        return img;
    }

    // У непросмотренного кнопка «Посмотрел», у просмотренного оценка
    function actionEl(item, inPart) {
        if (listOf(item) === "done") {
            if (item.rating) {
                return makeEl("span", "pl-score", "★ " + item.rating + " из 10");
            }
            const rate = makeEl("button", "pl-move", "Оценить");
            rate.type = "button";
            rate.addEventListener("click", function () {
                openEditor(item.id);
            });
            return rate;
        }
        if (item.upcoming) {
            return inPart ? null : makeEl("span", "pl-soon", "Ещё не вышло");
        }
        return makeEl("span", "pl-later", item.type === "game" ? "Буду играть" : "Буду смотреть");
    }

    // Галочка на обложке: серая «буду смотреть», зелёная «просмотрено»
    function checkEl(item) {
        if (item.upcoming) {
            return null;
        }
        const watched = listOf(item) === "done";
        const label = watched
            ? watchedBadge(item.type) + ". Нажмите, чтобы снять"
            : (item.type === "game" ? "Отметить как пройденное" : "Отметить как просмотренное");
        const b = makeEl("button", "pl-check-toggle" + (watched ? " is-on" : ""), "✓");
        b.type = "button";
        b.title = label;
        b.setAttribute("aria-label", item.title + ": " + label);
        b.setAttribute("aria-pressed", watched ? "true" : "false");
        b.addEventListener("click", function () {
            moveTo(item.id, watched ? "planned" : "done", true);
        });
        return b;
    }

    // Обложка-кнопка и галочка рядом (кнопку в кнопку класть нельзя)
    function coverWrap(open, item, className) {
        const wrap = makeEl("div", "pl-cover-wrap " + className);
        wrap.appendChild(open);
        addIf(wrap, checkEl(item));
        return wrap;
    }

    function reviewEl(item) {
        return listOf(item) === "done" && item.review
            ? makeEl("p", "pl-review", item.review)
            : null;
    }

    function addIf(parent, child) {
        if (child) {
            parent.appendChild(child);
        }
    }

    function linkEl(item) {
        const link = makeEl("a", "pl-link", "Инфо ↗");
        link.href = item.link;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.title = "Открыть страницу о нём";
        return link;
    }

    // Отдельная запись: обложка и подпись
    function makeCard(item) {
        const card = makeEl("article", "pl-card" + (listOf(item) === "done" ? " is-watched" : ""));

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
        if (item.rating && listOf(item) === "done") {
            cover.appendChild(makeEl("span", "pl-rating", "★ " + item.rating));
        }
        open.appendChild(cover);
        card.appendChild(coverWrap(open, item, "pl-card-cover"));

        const body = makeEl("div", "pl-card-body");
        body.appendChild(makeEl("h3", "pl-title", item.title));

        const meta = makeEl("div", "pl-meta");
        meta.appendChild(actionEl(item, false));
        if (item.link) {
            meta.appendChild(linkEl(item));
        }
        body.appendChild(meta);
        addIf(body, reviewEl(item));
        card.appendChild(body);
        return card;
    }

    // Одна часть внутри серии: маленькая обложка, номер, год, описание
    function makePart(item) {
        const watched = listOf(item) === "done";
        const row = makeEl("li", "pl-part" + (item.upcoming ? " is-upcoming" : "") + (watched ? " is-watched" : ""));

        const open = makeEl("button", "pl-part-open");
        open.type = "button";
        open.setAttribute("aria-label", "Изменить: " + item.title);
        open.addEventListener("click", function () {
            openEditor(item.id);
        });
        const cover = makeEl("span", "pl-cover");
        cover.appendChild(coverEl(item));
        if (item.rating && listOf(item) === "done") {
            cover.appendChild(makeEl("span", "pl-rating", "★ " + item.rating));
        }
        open.appendChild(cover);
        row.appendChild(coverWrap(open, item, "pl-part-cover"));

        const text = makeEl("div", "pl-part-text");
        const top = makeEl("div", "pl-part-top");
        if (item.extra) {
            top.appendChild(makeEl("span", "pl-part-num", item.extra));
        } else if (item.part) {
            top.appendChild(makeEl("span", "pl-part-num", partWord(item.type) + " " + item.part));
        }
        if (item.year) {
            top.appendChild(makeEl("span", "", String(item.year)));
        }
        if (item.upcoming) {
            top.appendChild(makeEl("span", "pl-soon", "Ещё не вышло"));
        }
        if (watched) {
            top.appendChild(makeEl("span", "pl-watched pl-watched-inline", "✓ " + watchedBadge(item.type)));
        }
        text.appendChild(top);
        text.appendChild(makeEl("h4", "pl-part-title", item.title));
        if (item.note) {
            text.appendChild(makeEl("p", "pl-part-note", item.note));
        }
        addIf(text, reviewEl(item));
        const meta = makeEl("div", "pl-meta pl-part-meta");
        addIf(meta, actionEl(item, true));
        if (item.link) {
            meta.appendChild(linkEl(item));
        }
        text.appendChild(meta);
        row.appendChild(text);
        return row;
    }

    // Блок серии: шапка с прогрессом и все части по порядку
    function makeSeries(key, shown) {
        const all = partsInSeries(key);
        // Обложка и вид серии берутся у первого сезона, а не у OVA
        const first = all.find(function (x) { return !x.extra; }) || all[0];
        // Название берём у самой первой добавленной части
        const name = all.slice().sort(function (x, y) { return x.added - y.added; })[0].series.trim();
        const collapsed = isCollapsed(key);
        const released = all.filter(function (x) { return !x.upcoming; });
        const done = released.filter(function (x) { return x.status === "done"; }).length;
        const sameType = all.every(function (x) { return x.type === first.type; });
        const forms = sameType && partWord(first.type) === "Сезон"
            ? ["сезон", "сезона", "сезонов"]
            : ["часть", "части", "частей"];

        const box = makeEl("section", "pl-series" + (collapsed ? " is-collapsed" : ""));

        const head = makeEl("button", "pl-series-head");
        head.type = "button";
        head.setAttribute("aria-expanded", collapsed ? "false" : "true");
        head.addEventListener("click", function () {
            setCollapsed(key, !collapsed);
            renderGrid();
        });

        const thumb = makeEl("span", "pl-cover pl-series-thumb");
        thumb.appendChild(coverEl(first));
        head.appendChild(thumb);

        const info = makeEl("span", "pl-series-info");
        info.appendChild(makeEl("span", "pl-series-kind", sameType ? typeOf(first.type).name + " · серия" : "Серия"));
        info.appendChild(makeEl("span", "pl-series-name", name));
        const extras = all.filter(function (x) { return x.extra; }).length;
        const mainCount = all.length - extras;
        let line = mainCount + " " + plural(mainCount, forms);
        if (extras) {
            line += " + " + extras + " " + plural(extras, ["доп. выпуск", "доп. выпуска", "доп. выпусков"]);
        }
        line += " · " + (first.type === "game" ? "пройдено " : "просмотрено ") + done + " из " + released.length;
        if (shown.length < all.length) {
            line += " · показано " + shown.length;
        }
        info.appendChild(makeEl("span", "pl-series-line", line));
        const bar = makeEl("span", "pl-progress");
        const fill = makeEl("span", "pl-progress-fill");
        fill.style.width = (released.length ? Math.round(done / released.length * 100) : 0) + "%";
        bar.appendChild(fill);
        info.appendChild(bar);
        head.appendChild(info);

        head.appendChild(makeEl("span", "pl-chevron", collapsed ? "Показать" : "Свернуть"));
        box.appendChild(head);

        if (!collapsed) {
            const list = makeEl("ol", "pl-parts");
            shown.slice().sort(byPart).forEach(function (item) {
                list.appendChild(makePart(item));
            });
            box.appendChild(list);
        }

        if (!collapsed) {

            const add = makeEl("button", "secondary-button small-button pl-add-part", "Добавить " + (forms[0] === "сезон" ? "сезон" : "часть"));
            add.type = "button";
            add.addEventListener("click", function () {
                openEditor(null, { series: name, type: first.type });
            });
            box.appendChild(add);
        }
        return box;
    }

    function renderGrid() {
        const grid = document.getElementById("planGrid");
        grid.textContent = "";
        const list = visibleItems();

        document.getElementById("planEmpty").hidden = list.length > 0;
        document.getElementById("planEmptyText").textContent = data.items.length
            ? "Под эти фильтры ничего не подходит."
            : "Список пока пуст. Нажмите «Добавить», чтобы записать первое аниме, фильм, сериал или игру.";

        // Серия встаёт туда, где в списке её первая часть
        const groups = {};
        const order = [];
        list.forEach(function (item) {
            const key = seriesKey(item.series);
            if (!key) {
                order.push({ item: item });
                return;
            }
            if (!groups[key]) {
                groups[key] = [];
                order.push({ key: key });
            }
            groups[key].push(item);
        });

        order.forEach(function (entry) {
            grid.appendChild(entry.key ? makeSeries(entry.key, groups[entry.key]) : makeCard(entry.item));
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
    const fSeries = document.getElementById("planSeries");
    const fPart = document.getElementById("planPart");
    const fYear = document.getElementById("planYear");
    const fUpcoming = document.getElementById("planUpcoming");
    const fReview = document.getElementById("planReview");
    const reviewBox = document.getElementById("planReviewBox");
    const moveButton = document.getElementById("planMove");
    const preview = document.getElementById("planCoverPreview");
    const formError = document.getElementById("planFormError");

    let editingId = null;
    let editType = "anime";
    let editStatus = "planned";
    let editCover = "";
    let lastSaveOk = false;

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
        document.getElementById("planPartLabel").textContent = "Номер " + (partWord(editType) === "Сезон" ? "сезона" : "части");
        refreshListParts();
    }

    // Оценка и мнение есть только у просмотренных
    function refreshListParts() {
        reviewBox.hidden = editStatus !== "done";
        moveButton.hidden = !editingId || (editStatus === "planned" && fUpcoming.checked);
        moveButton.textContent = editStatus === "done"
            ? "Снять отметку"
            : "✓ " + watchedWord(editType);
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

    // preset.series и preset.type: для кнопки «Добавить часть» в серии
    // preset.rate: сразу после отметки «просмотрено»
    function openEditor(id, preset) {
        const item = id ? data.items.find(function (x) { return x.id === id; }) : null;
        editingId = item ? item.id : null;
        editType = item ? item.type : (preset && preset.type) || (typeFilter !== "all" ? typeFilter : "anime");
        editStatus = item ? listOf(item) : "planned";
        editCover = item ? item.cover || "" : "";

        const rateMode = !!(item && preset && preset.rate);
        document.getElementById("planDialogTitle").textContent = rateMode
            ? "Оценка и мнение"
            : item ? "Изменить запись" : "Новая запись";
        fTitle.value = item ? item.title : "";
        fLink.value = item ? item.link || "" : "";
        fCoverUrl.value = item && item.cover && item.cover.indexOf("data:") !== 0 ? item.cover : "";
        fCoverFile.value = "";
        fNote.value = item ? item.note || "" : "";
        fRating.value = item && item.rating ? String(item.rating) : "";
        fSeries.value = item ? item.series || "" : (preset && preset.series) || "";
        fPart.value = item && item.part ? String(item.part) : "";
        fYear.value = item && item.year ? String(item.year) : "";
        fUpcoming.checked = !!(item && item.upcoming);
        fReview.value = item ? item.review || "" : "";
        if (!item && fSeries.value) {
            fPart.value = String(nextPart(fSeries.value));
        }

        // Подсказки с уже знакомыми сериями
        const names = document.getElementById("planSeriesList");
        names.textContent = "";
        seriesNames().forEach(function (n) {
            const o = document.createElement("option");
            o.value = n;
            names.appendChild(o);
        });
        formError.hidden = true;
        document.getElementById("planDelete").hidden = !item;

        refreshSegments();
        refreshPreview();

        if (typeof dialog.showModal === "function") {
            dialog.showModal();
        } else {
            dialog.setAttribute("open", "");
        }
        if (rateMode) {
            fRating.focus();
        } else {
            fTitle.focus();
        }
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

    // Следующий свободный номер в серии
    function nextPart(name) {
        const key = seriesKey(name);
        let max = 0;
        data.items.forEach(function (x) {
            if (x.id !== editingId && seriesKey(x.series) === key && x.part > max) {
                max = x.part;
            }
        });
        return max + 1;
    }

    fSeries.addEventListener("change", function () {
        if (fSeries.value.trim() && !fPart.value.trim()) {
            fPart.value = String(nextPart(fSeries.value));
        }
    });

    // В номер и год можно писать только цифры
    [fPart, fYear].forEach(function (input) {
        input.addEventListener("input", function () {
            const clean = input.value.replace(/[^0-9]/g, "");
            if (clean !== input.value) {
                input.value = clean;
            }
        });
    });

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
        const series = fSeries.value.trim().replace(/\s+/g, " ").slice(0, 80);
        const part = parseInt(fPart.value, 10);
        const year = parseInt(fYear.value, 10);

        const now = Date.now();
        const values = {
            title: title.slice(0, 120),
            type: editType,
            status: editStatus,
            review: editStatus === "done" ? fReview.value.trim().slice(0, 1000) : "",
            cover: editCover,
            link: link,
            note: fNote.value.trim().slice(0, 500),
            rating: editStatus === "done" && rating >= 1 && rating <= 10 ? rating : 0,
            series: series,
            part: series && part >= 1 && part <= 999 ? part : 0,
            year: year >= 1900 && year <= 2100 ? year : 0,
            upcoming: editStatus === "done" ? false : fUpcoming.checked,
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

        lastSaveOk = true;
        closeEditor();
        render();
    });

    document.getElementById("planCancel").addEventListener("click", closeEditor);

    fUpcoming.addEventListener("change", refreshListParts);

    // Поставить или снять отметку «просмотрено»
    // quiet: с галочки на обложке, без окна оценки
    function moveTo(id, list, quiet) {
        const item = data.items.find(function (x) { return x.id === id; });
        if (!item) {
            return;
        }
        item.status = list;
        item.updated = Date.now();
        if (list === "done") {
            item.upcoming = false;
        }
        save();
        render();
        if (list === "done" && !quiet) {
            openEditor(id, { rate: true });
        }
    }

    // Кнопка в окне сохраняет вписанное и ставит или снимает отметку
    moveButton.addEventListener("click", function () {
        const id = editingId;
        const target = editStatus === "done" ? "planned" : "done";
        editStatus = target;
        lastSaveOk = false;
        form.dispatchEvent(new Event("submit", { cancelable: true }));
        if (!lastSaveOk) {
            editStatus = target === "done" ? "planned" : "done";
            refreshListParts();
            return;
        }
        if (target === "done") {
            openEditor(id, { rate: true });
        }
    });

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
