/*
    ВИДЕО СПРАВА НА ГЛАВНОЙ

    Видео загружается только на широком экране (компьютер, планшет
    в горизонтальном положении). На телефоне его не видно, поэтому
    и трафик на него не тратится.

    Видео идёт без звука по кругу, как гифка. Если в настройках
    устройства попросили «уменьшить движение», видео само не
    запускается: появляются кнопки, и его можно включить вручную.
*/

(function () {
    const figure = document.getElementById("heroMedia");

    if (!figure) {
        return;
    }

    const video = figure.querySelector("video");
    const wide = window.matchMedia("(min-width: 901px)");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let loaded = false;

    // Если видео не загрузилось, вместо чёрного прямоугольника
    // показываем подпись со ссылкой на источник
    video.addEventListener("error", function () {
        figure.classList.add("failed");
    });

    function load() {
        if (loaded || !wide.matches) {
            return;
        }

        loaded = true;
        video.src = video.dataset.src;

        if (calm.matches) {
            video.controls = true;
            return;
        }

        video.play().catch(function () {
            // Браузер не дал запустить сам: даём кнопку «Играть»
            video.controls = true;
        });
    }

    load();

    // Если окно растянули с узкого до широкого, видео загрузится
    if (wide.addEventListener) {
        wide.addEventListener("change", load);
    }
})();
