/*
    ВКЛАДКИ ПОД НАЗВАНИЕМ САЙТА

    Вкладка открытой страницы получает aria-current="page".
    По нему dashboard.css красит её в салатовый.
*/

(function () {
    let page = location.pathname.split("/").pop();

    if (page === "") {
        page = "index.html";
    }

    // На Vercel адрес бывает без .html, например /cards
    if (page.indexOf(".") === -1) {
        page = page + ".html";
    }

    document.querySelectorAll(".gh-tabs a, .gh-bottom-nav a").forEach(function (link) {
        if (link.getAttribute("href") === page) {
            link.setAttribute("aria-current", "page");
        }
    });
})();

/*
    СВЕТЛАЯ И ТЁМНАЯ ТЕМА

    Кнопка с солнцем / луной слева от меню.
    Сначала тема берётся из настроек телефона или компьютера.
    Если нажать кнопку, выбор запоминается (localStorage, ключ siteTheme)
    и действует на всех страницах сайта.
*/

(function () {
    const button = document.getElementById("themeToggle");
    const root = document.documentElement;
    const systemLight = window.matchMedia("(prefers-color-scheme: light)");

    function savedTheme() {
        try {
            const t = localStorage.getItem("siteTheme");
            return t === "light" || t === "dark" ? t : null;
        } catch (e) {
            return null;
        }
    }

    function apply(theme) {
        root.setAttribute("data-theme", theme);

        if (button) {
            button.setAttribute(
                "aria-label",
                theme === "light" ? "Включить тёмную тему" : "Включить светлую тему"
            );
        }
    }

    apply(savedTheme() || (systemLight.matches ? "light" : "dark"));

    if (button) {
        button.addEventListener("click", function () {
            const next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
            apply(next);
            try {
                localStorage.setItem("siteTheme", next);
            } catch (e) {}
        });
    }

    // Пока человек сам не выбрал тему, сайт следует за настройками устройства
    systemLight.addEventListener("change", function () {
        if (!savedTheme()) {
            apply(systemLight.matches ? "light" : "dark");
        }
    });
})();

/*
    ПЛАВНАЯ СМЕНА ЭКРАНА ВНУТРИ СТРАНИЦЫ

    smoothChange(function () { … что поменять … })
    Браузер сам дорисовывает переход: картина вырастает на весь экран,
    лист с карточкой прилетает и улетает (раздел 14 в dashboard.css).
    Старый браузер или выключенная анимация: экран меняется сразу.
*/
window.smoothChange = function (update) {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm || document.hidden || !document.startViewTransition) {
        update();
        return;
    }
    // Переход могут прервать, например быстрым вторым нажатием. Это не ошибка
    const move = document.startViewTransition(update);
    move.ready.catch(function () {});
    move.finished.catch(function () {});
};

/*
    КАРТИНА ЗАРАНЕЕ

    Навёл мышку или коснулся раздела: его картина начинает грузиться
    ещё до нажатия, и переход получается без ожидания.
*/
(function () {
    const PICS = { "books.html": "ishiyama", "cards.html": "ejiri", "finance.html": "mitsui", "plans.html": "dragon" };
    const asked = {};

    function prepare(event) {
        const link = event.target.closest && event.target.closest("a[href]");
        const pic = link && PICS[(link.getAttribute("href") || "").split("#")[0]];
        if (!pic || asked[pic]) {
            return;
        }
        asked[pic] = true;
        const img = new Image();
        img.sizes = "(min-width: 768px) 100vw, 150vw";
        img.srcset = "art/" + pic + "-s.webp 900w, art/" + pic + ".webp 1800w";
    }

    document.addEventListener("pointerover", prepare, { passive: true });
    document.addEventListener("touchstart", prepare, { passive: true });
    document.addEventListener("focusin", prepare);
})();
