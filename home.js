/*
    ТРЕЙЛЕР «ОДИН ДОМА» НА ГЛАВНОЙ

    Трейлер встроен с YouTube (его выложил Park Circus, официальный
    прокатчик фильма), идёт без звука по кругу, как гифка.

    - Загружается только на широком экране. На телефоне остаётся
      новогодняя картинка, и трафик на видео не тратится.
    - Если в настройках устройства попросили «уменьшить движение»,
      видео не запускается.
    - Пока видео не заиграло, видна новогодняя картинка. Если YouTube
      не открылся или видео недоступно, картинка так и остаётся.
*/

(function () {
    const VIDEO_ID = "dzdpqRGA1qc";

    const figure = document.getElementById("heroMedia");
    const box = document.getElementById("heroVideo");

    if (!figure || !box) {
        return;
    }

    // Убрать видео и оставить новогоднюю картинку
    function giveUp() {
        figure.classList.remove("has-video");
        box.remove();
    }

    const wide = window.matchMedia("(min-width: 901px)").matches;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!wide || calm) {
        giveUp();
        return;
    }

    // Эту функцию вызывает библиотека YouTube, когда загрузится
    window.onYouTubeIframeAPIReady = function () {
        new YT.Player("heroVideoPlayer", {
            host: "https://www.youtube-nocookie.com",
            videoId: VIDEO_ID,
            playerVars: {
                autoplay: 1,
                mute: 1,
                loop: 1,
                playlist: VIDEO_ID,   // нужно, чтобы видео шло по кругу
                controls: 0,
                playsinline: 1,
                rel: 0,
                disablekb: 1,
                iv_load_policy: 3
            },
            events: {
                onReady: function (event) {
                    event.target.mute();
                    event.target.playVideo();
                },
                onStateChange: function (event) {
                    // Показываем видео, только когда оно правда заиграло
                    if (event.data === YT.PlayerState.PLAYING) {
                        figure.classList.add("has-video");
                    }
                },
                onError: giveUp
            }
        });
    };

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = giveUp;
    document.head.appendChild(script);

    // Если за 15 секунд видео так и не заиграло, оставляем картинку
    setTimeout(function () {
        if (!figure.classList.contains("has-video")) {
            giveUp();
        }
    }, 15000);
})();
