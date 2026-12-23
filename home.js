/*
    ГЛАВНАЯ: ЦИФРЫ «ТВОЙ САЙТ В ЦИФРАХ»

    Считает колоды, карточки и планы, которые сохранены на этом устройстве,
    и красиво «набегает» до числа, когда блок появляется на экране.
*/

(function () {
    function read(key) {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch (e) {
            return null;
        }
    }

    function counts() {
        const decks = read("myFlashcardDecks");
        const plans = read("plansData");
        const deckList = Array.isArray(decks) ? decks : [];
        const items = plans && Array.isArray(plans.items) ? plans.items : [];

        let cards = 0;
        deckList.forEach(function (d) {
            if (d && Array.isArray(d.cards)) {
                cards += d.cards.length;
            }
        });

        let watched = 0;
        items.forEach(function (x) {
            if (x && (x.status === "done" || x.status === "dropped")) {
                watched += 1;
            }
        });

        return {
            decks: deckList.length,
            cards: cards,
            plans: items.length - watched,
            watched: watched
        };
    }

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function runUp(el, target) {
        if (reduceMotion || target === 0) {
            el.textContent = String(target);
            return;
        }
        const start = performance.now();
        const length = 1100;
        function step(now) {
            const t = Math.min((now - start) / length, 1);
            const eased = 1 - Math.pow(1 - t, 3);
            el.textContent = String(Math.round(target * eased));
            if (t < 1) {
                requestAnimationFrame(step);
            }
        }
        requestAnimationFrame(step);
    }

    function fill() {
        const n = counts();
        document.querySelectorAll("[data-count]").forEach(function (el) {
            runUp(el, n[el.getAttribute("data-count")] || 0);
        });
    }

    const box = document.querySelector(".home-stats");
    if (!box) {
        return;
    }

    if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(function (entries) {
            if (entries.some(function (e) { return e.isIntersecting; })) {
                observer.disconnect();
                fill();
            }
        }, { threshold: 0.3 });
        observer.observe(box);
    } else {
        fill();
    }

    // Когда вход через Google подтянет данные из аккаунта, цифры обновятся
    window.addEventListener("storage", function () {
        const n = counts();
        document.querySelectorAll("[data-count]").forEach(function (el) {
            el.textContent = String(n[el.getAttribute("data-count")] || 0);
        });
    });
})();
