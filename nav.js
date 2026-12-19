/*
    МЕНЮ В ПРАВОМ ВЕРХНЕМ УГЛУ

    На компьютере меню открывается, когда наводишь мышку
    (это делает theme.css). Здесь то, что нужно для телефона
    и клавиатуры:
    - нажатие на кнопку «Меню» открывает и закрывает список;
    - нажатие в любом другом месте закрывает его;
    - клавиша Esc закрывает меню;
    - пункт текущей страницы подсвечивается.
*/

(function () {
    const menu = document.getElementById("siteMenu");

    if (!menu) {
        return;
    }

    const toggle = document.getElementById("menuToggle");

    function setOpen(open) {
        menu.classList.toggle("open", open);
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
    }

    toggle.addEventListener("click", function (event) {
        event.stopPropagation();
        setOpen(!menu.classList.contains("open"));
    });

    // Нажатие мимо меню закрывает его
    document.addEventListener("click", function (event) {
        if (!menu.contains(event.target)) {
            setOpen(false);
        }
    });

    // Esc закрывает меню и возвращает фокус на кнопку
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && menu.classList.contains("open")) {
            setOpen(false);
            toggle.focus();
        }
    });

    // Если клавишей Tab ушли из меню, оно закрывается
    menu.addEventListener("focusout", function (event) {
        if (!menu.contains(event.relatedTarget)) {
            setOpen(false);
        }
    });

    // Подсветить пункт текущей страницы
    let page = location.pathname.split("/").pop();

    if (page === "") {
        page = "index.html";
    }

    menu.querySelectorAll("a").forEach(function (link) {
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
            meta.setAttribute("content", theme === "light" ? "#f5f6fb" : "#0a0b10");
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
