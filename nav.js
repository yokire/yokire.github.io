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
        window.dispatchEvent(new Event("themechange"));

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
            window.changeLook(function () {
                apply(next);
            }, button);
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
    Возвращает обещание: выполнится, когда переход закончился.
*/
window.smoothChange = function (update) {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm || document.hidden || !document.startViewTransition) {
        update();
        return Promise.resolve();
    }
    // Переход могут прервать, например быстрым вторым нажатием. Это не ошибка
    const move = document.startViewTransition(update);
    // Если ещё расходился круг смены вида, он уступает место этому переходу
    document.documentElement.classList.remove("look-change");
    move.ready.catch(function () {});
    return move.finished.catch(function () {});
};

/*
    КАРТИНА ЗАРАНЕЕ

    Навёл мышку или коснулся раздела: его картина начинает грузиться
    ещё до нажатия, и переход получается без ожидания.
*/
(function () {
    const PAGES = { "books.html": "books", "cards.html": "cards", "finance.html": "finance", "plans.html": "plans", "quiz.html": "quiz", "index.html": "home" };
    const asked = {};

    function prepare(event) {
        const link = event.target.closest && event.target.closest("a[href]");
        const art = link && PAGES[(link.getAttribute("href") || "").split("#")[0]];
        const pic = art && window.season.pic(art);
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

/*
    СМЕНА ВСЕГО ВИДА: ВРЕМЯ ГОДА ИЛИ ТЕМА

    Новый вид расходится кругом от нажатой кнопки, как капля краски.
    changeLook(что поменять, от какой кнопки)
*/
window.changeLook = function (update, button) {
    const root = document.documentElement;
    // Номер перехода: если быстро выбрать другое, прошлый не помешает новому
    const number = window.changeLook.last = (window.changeLook.last || 0) + 1;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm || document.hidden || !document.startViewTransition) {
        update();
        return;
    }
    const r = button.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

    root.classList.add("look-change");
    const move = document.startViewTransition(update);
    move.ready.then(function () {
        root.animate({
            clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + Math.ceil(far) + "px at " + x + "px " + y + "px)"]
        }, {
            duration: 850,
            easing: "cubic-bezier(0.45, 0, 0.2, 1)",
            pseudoElement: "::view-transition-new(root)"
        });
    }).catch(function () {});
    move.finished.catch(function () {}).then(function () {
        if (number === window.changeLook.last) {
            root.classList.remove("look-change");
        }
    });
};


/*
    КНОПКА ВРЕМЕНИ ГОДА

    Открывает четыре маленькие картины: весна, лето, осень, зима.
    Нажал картину, и сайт меняется целиком (season.js).
    Зимой, пока идут праздники, внизу есть выключатель новогоднего.
*/
(function () {
    const button = document.getElementById("seasonToggle");
    const season = window.season;
    if (!button || !season) {
        return;
    }
    const NAMES = { spring: "Весна", summer: "Лето", autumn: "Осень", winter: "Зима" };
    let menu = null;
    let wanted = "";

    function build() {
        menu = document.createElement("div");
        menu.className = "season-menu";
        menu.setAttribute("role", "group");
        menu.setAttribute("aria-label", "Время года");
        season.list.forEach(function (name) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "season-pick";
            b.dataset.pick = name;
            const img = new Image();
            img.src = "art/season-" + name + ".webp";
            img.alt = "";
            const label = document.createElement("span");
            label.textContent = NAMES[name];
            b.append(img, label);
            b.addEventListener("click", function () {
                choose(name);
            });
            menu.appendChild(b);
        });

        const holiday = document.createElement("label");
        holiday.className = "season-holiday";
        const text = document.createElement("span");
        text.textContent = "Новогоднее";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.className = "switch";
        box.addEventListener("change", function () {
            season.setFestive(box.checked);
        });
        holiday.append(text, box);
        menu.appendChild(holiday);
        button.after(menu);
    }

    // Обводит выбранное время года: нынешнее или то, что сейчас загружается
    function mark(name) {
        const chosen = name || season.name;
        button.setAttribute("aria-label", "Время года: " + NAMES[season.name].toLowerCase());
        if (!menu) {
            return;
        }
        menu.querySelectorAll(".season-pick").forEach(function (b) {
            b.setAttribute("aria-pressed", b.dataset.pick === chosen ? "true" : "false");
        });
        menu.querySelector(".season-holiday").hidden = !season.newYear;
        menu.querySelector(".switch").checked = document.documentElement.getAttribute("data-festive") === "on";
    }

    function open(yes) {
        if (yes && !menu) {
            build();
        }
        if (menu) {
            menu.hidden = !yes;
            mark();
        }
        button.setAttribute("aria-expanded", yes ? "true" : "false");
    }

    // Сначала грузим картины, потом меняем: без пустых мест посреди перехода.
    // Если успели выбрать другое, побеждает последнее нажатие
    function choose(name) {
        wanted = name;
        mark(name);
        season.preload(name).then(function () {
            if (name !== wanted || name === season.name) {
                return;
            }
            window.changeLook(function () {
                season.set(name);
                mark();
                // На телефоне меню закрывает картину, поэтому сразу уходит
                if (window.innerWidth < 1012) {
                    open(false);
                }
            }, button);
        });
    }

    button.addEventListener("click", function () {
        open(!menu || menu.hidden);
    });
    document.addEventListener("click", function (event) {
        if (menu && !menu.hidden && !menu.contains(event.target) && !button.contains(event.target)) {
            open(false);
        }
    });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && menu && !menu.hidden) {
            open(false);
            button.focus();
        }
    });
    mark();
})();


/* Полоска браузера над сайтом того же цвета, что и меню */
(function () {
    const meta = document.querySelector('meta[name="theme-color"]');
    function paint() {
        meta.content = getComputedStyle(document.documentElement).getPropertyValue("--menu").trim() || meta.content;
    }
    paint();
    window.addEventListener("seasonchange", paint);
    window.addEventListener("themechange", paint);
})();
