/*
    ВКЛАДКИ ПОД НАЗВАНИЕМ САЙТА

    Вкладка открытой страницы получает aria-current="page".
    По нему github.css рисует оранжевую полоску снизу.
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

        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
            meta.setAttribute("content", theme === "light" ? "#f6f8fa" : "#010409");
        }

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
