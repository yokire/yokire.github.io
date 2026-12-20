/*
    КВИЗ ПО УРОВНЯМ

    Файл разделён на части:
    1. Прогресс — лучший результат каждого уровня в этом браузере (localStorage).
    2. Фото — поиск картинки к вопросу в Википедии.
    3. Экраны — разделы, список уровней, игра, результат.

    Вопросы лежат в файлах quiz-questions.js (общий квиз)
    и quiz-anime.js (аниме квиз).
*/

const PASS_SCORE = 20;   // сколько правильных ответов нужно, чтобы пройти уровень

/*
    Список квизов. Чтобы добавить новый квиз, создайте файл с вопросами
    по образцу quiz-anime.js, подключите его в quiz.html и добавьте сюда строку.
*/
const QUIZZES = [
    { id: "general", title: "Общий квиз", text: "География, история, наука, искусство и литература.", levels: GENERAL_LEVELS },
    { id: "anime", title: "Аниме квиз", text: "От «Астробоя» и Ghibli до «Магической битвы» и «Фрирен».", levels: ANIME_LEVELS }
];

let currentQuiz = QUIZZES[0];


// ======================================================
// 1. ПРОГРЕСС
// ======================================================

/*
    Прогресс каждого квиза хранится отдельно, под ключом quizProgress_<id>.
    Выглядит так: { "1": 27, "2": 18 } — номер уровня и лучший результат.
    try / catch нужен, потому что в некоторых браузерах
    (например, в режиме инкогнито) localStorage может не работать.
*/

function progressKey(quiz) {
    return "quizProgress_" + quiz.id;
}

function loadProgress(quiz) {
    try {
        const saved = JSON.parse(localStorage.getItem(progressKey(quiz || currentQuiz)));
        return saved && typeof saved === "object" ? saved : {};
    } catch (e) {
        return {};
    }
}

function saveBest(levelNumber, correct) {
    const progress = loadProgress(currentQuiz);
    const old = progress[levelNumber] || 0;

    if (correct > old) {
        progress[levelNumber] = correct;
        try {
            localStorage.setItem(progressKey(currentQuiz), JSON.stringify(progress));
        } catch (e) {}
    }

    return Math.max(old, correct);
}


// ======================================================
// 2. ФОТО ИЗ ВИКИПЕДИИ
// ======================================================

/*
    У каждого вопроса есть поле img — название статьи в английской Википедии.
    Википедия бесплатно отдаёт главную картинку статьи через свой API.
    origin=* разрешает браузеру взять ответ с другого сайта.
    Найденные картинки запоминаются в imageCache, чтобы не искать дважды.
*/

const imageCache = new Map();

function wikiUrl(params) {
    const base = "https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*"
        + "&prop=pageimages|info&inprop=url&piprop=thumbnail&pithumbsize=900&redirects=1";
    return base + "&" + params;
}

// Достаёт из ответа Википедии первую страницу, у которой есть картинка
function pickPage(data) {
    const pages = data && data.query && data.query.pages;

    if (!pages) {
        return null;
    }

    const list = Object.values(pages).sort(function (a, b) {
        return (a.index || 0) - (b.index || 0);
    });

    const page = list.find(function (p) {
        return p.thumbnail && p.thumbnail.source;
    });

    if (!page) {
        return null;
    }

    return { src: page.thumbnail.source, title: page.title, link: page.fullurl };
}

async function findImage(term) {
    if (!term) {
        return null;
    }

    if (imageCache.has(term)) {
        return imageCache.get(term);
    }

    const promise = (async function () {
        try {
            // Сначала точное название статьи
            let response = await fetch(wikiUrl("titles=" + encodeURIComponent(term)));
            let found = pickPage(await response.json());

            // Если не нашлось, обычный поиск по Википедии
            if (!found) {
                response = await fetch(wikiUrl("generator=search&gsrlimit=3&gsrsearch=" + encodeURIComponent(term)));
                found = pickPage(await response.json());
            }

            return found;
        } catch (e) {
            return null;
        }
    })();

    imageCache.set(term, promise);
    return promise;
}

// Заранее загружает картинку, чтобы следующий вопрос открылся сразу
function preloadImage(term) {
    findImage(term).then(function (found) {
        if (found) {
            const img = new Image();
            img.src = found.src;
        }
    });
}


// ======================================================
// 3. ЭКРАНЫ И ИГРА
// ======================================================

const screens = {
    hub: document.getElementById("hubScreen"),
    levels: document.getElementById("levelsScreen"),
    game: document.getElementById("gameScreen"),
    result: document.getElementById("resultScreen")
};

function showScreen(name) {
    Object.values(screens).forEach(function (screen) {
        screen.classList.remove("active");
    });
    screens[name].classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
}

// Перемешивание массива (алгоритм Фишера — Йетса)
function shuffle(array) {
    const copy = array.slice();
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// Безопасно вставляет текст в HTML
function escapeHtml(text) {
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}


// ---------- Выбор квиза ----------

function countPassed(quiz) {
    const progress = loadProgress(quiz);
    return quiz.levels.filter(function (_, i) {
        return (progress[i + 1] || 0) >= PASS_SCORE;
    }).length;
}

function renderHub() {
    const box = document.getElementById("quizCards");
    box.innerHTML = "";

    QUIZZES.forEach(function (quiz, index) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "section-card";
        card.innerHTML =
            '<span class="section-icon" aria-hidden="true">' +
                '<svg viewBox="0 0 24 24">' +
                    (index === 0
                        ? '<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"></path>'
                        : '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"></path>') +
                '</svg>' +
            '</span>' +
            '<span class="section-name">' + escapeHtml(quiz.title) + '</span>' +
            '<span class="section-text">' + escapeHtml(quiz.text) + '</span>' +
            '<span class="section-progress">Пройдено: ' + countPassed(quiz) + ' из ' + quiz.levels.length + '</span>';

        card.addEventListener("click", function () {
            currentQuiz = quiz;
            renderLevels();
            showScreen("levels");
        });

        box.appendChild(card);
    });
}


// ---------- Список уровней ----------

function renderLevels() {
    const progress = loadProgress(currentQuiz);
    const grid = document.getElementById("levelsGrid");
    grid.innerHTML = "";

    document.getElementById("levelsTitle").textContent = currentQuiz.title;

    currentQuiz.levels.forEach(function (questions, index) {
        const number = index + 1;
        const best = progress[number] || 0;
        const total = questions.length;
        const isPassed = best >= PASS_SCORE;

        let bestText = "Не пройден";
        if (best > 0) {
            bestText = (isPassed ? "Пройден · " : "Лучший: ") + best + " / " + total;
        }

        const card = document.createElement("button");
        card.type = "button";
        card.className = "level-card" + (isPassed ? " passed" : "");
        card.innerHTML =
            '<span class="level-number">Уровень ' + number + "</span>" +
            '<span class="level-best">' + bestText + "</span>";

        card.addEventListener("click", function () {
            startLevel(index);
        });

        grid.appendChild(card);
    });

    document.getElementById("levelsSummary").textContent =
        "Пройдено: " + countPassed(currentQuiz) + " из " + currentQuiz.levels.length;
}

document.getElementById("levelsBackButton").addEventListener("click", function () {
    renderHub();
    showScreen("hub");
});


// ---------- Игра ----------

const game = {
    levelIndex: 0,
    questions: [],   // вопросы уровня в случайном порядке
    current: 0,      // номер текущего вопроса
    correct: 0,      // правильных ответов
    answered: false, // ответил ли игрок на текущий вопрос
    mistakes: []
};

const questionText = document.getElementById("questionText");
const answersContainer = document.getElementById("answersContainer");
const nextButton = document.getElementById("nextButton");
const questionImage = document.getElementById("questionImage");
const photoPlaceholder = document.getElementById("photoPlaceholder");
const photoCaption = document.getElementById("photoCaption");
const photoBlur = document.getElementById("photoBlur");

function startLevel(index) {
    game.levelIndex = index;
    game.questions = shuffle(currentQuiz.levels[index]);
    game.current = 0;
    game.correct = 0;
    game.mistakes = [];

    document.getElementById("gameLevel").textContent =
        currentQuiz.title + " · уровень " + (index + 1);

    showScreen("game");
    showQuestion();
}

function showQuestion() {
    const total = game.questions.length;
    const item = game.questions[game.current];

    game.answered = false;
    nextButton.hidden = true;

    document.getElementById("gameCounter").textContent =
        "Вопрос " + (game.current + 1) + " из " + total;
    document.getElementById("gameScore").textContent =
        "Верно: " + game.correct;
    document.getElementById("progressLine").style.width =
        (game.current / total * 100) + "%";

    questionText.textContent = item.q;

    // Первый вариант в файле правильный, на экране варианты перемешаны
    const options = shuffle(item.a.map(function (text, i) {
        return { text: text, right: i === 0 };
    }));

    answersContainer.innerHTML = "";

    options.forEach(function (option, i) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "answer";
        button.dataset.right = option.right ? "1" : "0";
        button.innerHTML =
            '<span class="answer-key">' + (i + 1) + "</span>" +
            "<span>" + escapeHtml(option.text) + "</span>";

        button.addEventListener("click", function () {
            chooseAnswer(button, option);
        });

        answersContainer.appendChild(button);
    });

    showPhoto(item.img);

    // Заранее грузим фото следующего вопроса
    const next = game.questions[game.current + 1];
    if (next) {
        preloadImage(next.img);
    }
}

function showPhoto(term) {
    questionImage.classList.remove("shown");
    questionImage.removeAttribute("src");
    photoBlur.classList.remove("shown");
    photoBlur.style.backgroundImage = "";
    photoPlaceholder.hidden = false;
    photoPlaceholder.classList.remove("still");
    photoCaption.textContent = "";

    // Запоминаем, для какого вопроса грузим фото: игрок мог уже перейти дальше
    const forQuestion = game.current;

    findImage(term).then(function (found) {
        if (forQuestion !== game.current || !screens.game.classList.contains("active")) {
            return;
        }

        if (!found) {
            photoPlaceholder.classList.add("still");
            photoCaption.textContent = "Фото не найдено";
            return;
        }

        questionImage.onload = function () {
            questionImage.classList.add("shown");
            photoBlur.style.backgroundImage = 'url("' + found.src.replace(/"/g, "%22") + '")';
            photoBlur.classList.add("shown");
            photoPlaceholder.hidden = true;
        };

        questionImage.onerror = function () {
            photoPlaceholder.classList.add("still");
            photoCaption.textContent = "Фото не загрузилось";
        };

        questionImage.alt = found.title;
        questionImage.src = found.src;

        photoCaption.innerHTML =
            'Фото: <a href="' + escapeHtml(found.link) + '" target="_blank" rel="noopener">Википедия, «' +
            escapeHtml(found.title) + "»</a>";
    });
}

function chooseAnswer(button, option) {
    if (game.answered) {
        return;
    }

    game.answered = true;

    const item = game.questions[game.current];
    const buttons = answersContainer.querySelectorAll(".answer");

    buttons.forEach(function (b) {
        b.disabled = true;

        if (b.dataset.right === "1") {
            b.classList.add("correct");
        } else if (b !== button) {
            b.classList.add("dim");
        }
    });

    if (option.right) {
        game.correct++;
    } else {
        button.classList.add("wrong");
        game.mistakes.push({ question: item.q, chosen: option.text, right: item.a[0] });
    }

    document.getElementById("gameScore").textContent = "Верно: " + game.correct;

    const isLast = game.current === game.questions.length - 1;
    nextButton.textContent = isLast ? "Показать результат" : "Следующий вопрос";
    nextButton.hidden = false;
    nextButton.focus({ preventScroll: true });
}

nextButton.addEventListener("click", function () {
    if (game.current < game.questions.length - 1) {
        game.current++;
        showQuestion();
    } else {
        finishLevel();
    }
});

// Клавиши 1–4 выбирают ответ, Enter или пробел — следующий вопрос
document.addEventListener("keydown", function (event) {
    if (!screens.game.classList.contains("active")) {
        return;
    }

    if (!game.answered && ["1", "2", "3", "4"].includes(event.key)) {
        const button = answersContainer.querySelectorAll(".answer")[Number(event.key) - 1];
        if (button) {
            button.click();
        }
    } else if (game.answered && (event.key === "Enter" || event.key === " ") && document.activeElement !== nextButton) {
        event.preventDefault();
        nextButton.click();
    }
});

document.getElementById("leaveGameButton").addEventListener("click", function () {
    if (game.current > 0 || game.answered) {
        if (!confirm("Выйти? Результат этой попытки не сохранится.")) {
            return;
        }
    }
    renderLevels();
    showScreen("levels");
});


// ---------- Результат ----------

function finishLevel() {
    const number = game.levelIndex + 1;
    const total = game.questions.length;
    const best = saveBest(number, game.correct);
    const passed = game.correct >= PASS_SCORE;

    document.getElementById("progressLine").style.width = "100%";
    document.getElementById("resultLevel").textContent =
        currentQuiz.title + " · уровень " + number;
    document.getElementById("resultNumber").textContent = game.correct + " / " + total;

    let text;
    if (game.correct === total) {
        text = "Идеально, ни одной ошибки!";
    } else if (passed) {
        text = "Уровень пройден. Лучший результат: " + best + " из " + total + ".";
    } else {
        text = "Пока не пройден: нужно хотя бы " + PASS_SCORE + " правильных ответов. Лучший результат: " + best + " из " + total + ".";
    }
    document.getElementById("resultText").textContent = text;

    // Кнопка «Следующий уровень» видна, если он есть
    document.getElementById("nextLevelButton").hidden = number >= currentQuiz.levels.length;

    // Список ошибок
    const box = document.getElementById("mistakesBox");
    const list = document.getElementById("mistakesContainer");
    list.innerHTML = "";
    box.hidden = game.mistakes.length === 0;

    game.mistakes.forEach(function (m) {
        const div = document.createElement("div");
        div.className = "mistake-item";
        div.innerHTML =
            '<p class="mistake-q">' + escapeHtml(m.question) + "</p>" +
            '<p>Ваш ответ: <span class="bad">' + escapeHtml(m.chosen) + "</span></p>" +
            '<p>Правильно: <span class="good">' + escapeHtml(m.right) + "</span></p>";
        list.appendChild(div);
    });

    showScreen("result");
}

document.getElementById("nextLevelButton").addEventListener("click", function () {
    startLevel(game.levelIndex + 1);
});

document.getElementById("playAgainButton").addEventListener("click", function () {
    startLevel(game.levelIndex);
});

document.getElementById("resultLevelsButton").addEventListener("click", function () {
    renderLevels();
    showScreen("levels");
});


// ---------- Запуск ----------

renderHub();
