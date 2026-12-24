/*
    ВРЕМЕНА ГОДА

    Сайт живёт вместе с природой. Весной, летом, осенью и зимой у каждого
    раздела своя гравюра, свои цвета (раздел 2 в dashboard.css) и своя
    погода (art.js): лепестки, дождь и салют, кленовые листья, снег.

    Время года берётся из календаря. Кнопкой в меню можно выбрать другое:
    выбор запоминается (localStorage, ключ siteSeason). Если снова выбрать
    то, что сейчас на дворе, сайт опять меняется сам.

    Этот файл стоит в самом начале страницы: цвета и картина должны быть
    на месте до того, как страница покажется.

    Хочешь поменять картину: положи в папку art файлы имя.webp (шириной 1800)
    и имя-s.webp (900) и впиши имя сюда. Погода и видимая часть картины
    настраиваются по этому же имени в art.js и в разделе 5 dashboard.css.
*/

(function () {
    "use strict";

    const root = document.documentElement;
    const now = new Date();

    // На главной четыре картины: утро, день, вечер, ночь
    const PICS = {
        spring: {
            home: ["yoshino", "yoshino", "arashiyama", "arashiyama"],
            books: "gotenyama", cards: "umezawa", finance: "mitsui", plans: "rider", quiz: "arashiyama"
        },
        summer: {
            home: ["redfuji", "wave", "ryogoku", "ryogokunight"],
            books: "karasaki", cards: "kazusa", finance: "onden", plans: "dragon", quiz: "ryogoku"
        },
        autumn: {
            home: ["tatsuta", "tatsuta", "mii", "nagakubo"],
            books: "ishiyama", cards: "ejiri", finance: "nihonbashi", plans: "daimotsu", quiz: "mii"
        },
        winter: {
            home: ["koishikawa", "koishikawa", "kanbara", "kanbara"],
            books: "hira", cards: "gion", finance: "kameyama", plans: "ronin", quiz: "kanbara"
        }
    };
    const NAMES = Object.keys(PICS);
    // Какая ширина нужна картине: по ней браузер берёт большой или маленький файл
    const SIZES = "(min-width: 768px) 100vw, 150vw";

    function files(name) {
        return "art/" + name + "-s.webp 900w, art/" + name + ".webp 1800w";
    }

    function read(key) {
        try {
            return localStorage.getItem(key);
        } catch (e) {
            return null;
        }
    }

    function write(key, value) {
        try {
            if (value === null) {
                localStorage.removeItem(key);
            } else {
                localStorage.setItem(key, value);
            }
        } catch (e) {}
    }

    /* ---------- Что сейчас на дворе ---------- */

    function byCalendar() {
        const m = now.getMonth();
        return m >= 2 && m <= 4 ? "spring" : m >= 5 && m <= 7 ? "summer" : m >= 8 && m <= 10 ? "autumn" : "winter";
    }

    const hour = now.getHours();
    const part = hour >= 5 && hour < 11 ? 0 : hour >= 11 && hour < 17 ? 1 : hour >= 17 && hour < 22 ? 2 : 3;

    // Новогоднее: с 1 декабря по 14 января, часть зимнего вида
    const newYearDays = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 14);

    /* ---------- Картины ---------- */

    function pic(art, name) {
        const p = PICS[name || season.name][art];
        return Array.isArray(p) ? p[part] : p;
    }

    // Ставит картины на страницу: в шапку большую, на плитки маленькие
    function paint() {
        document.querySelectorAll("[data-art]").forEach(function (box) {
            const name = pic(box.getAttribute("data-art"));
            if (box.getAttribute("data-scene") === name) {
                return;
            }
            box.setAttribute("data-scene", name);
            const img = box.querySelector(".art img");
            const mover = img.closest(".art-move");
            if (mover) {
                // Пока большая картина грузится, под ней видна маленькая
                mover.style.backgroundImage = "url(art/" + name + "-s.webp)";
                img.srcset = files(name);
                img.src = "art/" + name + ".webp";
            } else {
                img.src = "art/" + name + "-s.webp";
            }
        });
    }

    // Грузит картины другого времени года заранее, чтобы смена была плавной
    function preload(name) {
        const waits = [];
        document.querySelectorAll("[data-art]").forEach(function (box) {
            const file = pic(box.getAttribute("data-art"), name);
            const img = new Image();
            if (box.querySelector(".art-move")) {
                img.sizes = SIZES;
                img.srcset = files(file);
            } else {
                img.src = "art/" + file + "-s.webp";
            }
            waits.push(img.decode().catch(function () {}));
        });
        // Медленный интернет: дольше полутора секунд не ждём
        return Promise.race([
            Promise.all(waits),
            new Promise(function (done) { setTimeout(done, 1500); })
        ]);
    }

    /* ---------- Включить ---------- */

    function apply(name) {
        season.name = name;
        root.setAttribute("data-season", name);
        season.newYear = name === "winter" && newYearDays;
        root.setAttribute("data-festive", season.newYear && read("siteFestive") !== "off" ? "on" : "off");
        paint();
    }

    function set(name) {
        write("siteSeason", name === byCalendar() ? null : name);
        apply(name);
        window.dispatchEvent(new Event("seasonchange"));
    }

    function setFestive(on) {
        write("siteFestive", on ? null : "off");
        apply(season.name);
        window.dispatchEvent(new Event("seasonchange"));
    }

    const season = window.season = {
        list: NAMES,
        name: "",
        newYear: false,
        part: ["morning", "day", "evening", "night"][part],
        pic: pic,
        paint: paint,
        preload: preload,
        set: set,
        setFestive: setFestive
    };

    const saved = read("siteSeason");
    apply(NAMES.indexOf(saved) !== -1 ? saved : byCalendar());

    // Картину этой страницы начинаем качать сразу, не дожидаясь стилей
    const page = location.pathname.split("/").pop().replace(".html", "");
    const early = document.createElement("link");
    early.rel = "preload";
    early.as = "image";
    early.fetchPriority = "high";
    early.imageSizes = SIZES;
    early.imageSrcset = files(pic(PICS.spring[page] ? page : "home"));
    document.head.appendChild(early);

    /* ---------- Светлая или тёмная тема ---------- */

    const theme = read("siteTheme");
    root.setAttribute("data-theme", theme === "light" || theme === "dark"
        ? theme
        : window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");

    /* ---------- Первый показ страницы ---------- */

    // Раздвижные двери один раз за визит, если на устройстве не выключена анимация
    try {
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && !sessionStorage.getItem("introSeen")) {
            root.classList.add("fx-intro");
            sessionStorage.setItem("introSeen", "1");
        }
    } catch (e) {}

    // Пришли с другой страницы сайта: картина уже переехала сюда,
    // второй раз её не раскрываем
    window.addEventListener("pagereveal", function (e) {
        if (e.viewTransition) {
            root.classList.add("vt");
        }
    });
})();
