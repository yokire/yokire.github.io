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
