/*
    КВИЗ С ИГРОКАМИ И КАТЕГОРИЯМИ

    Файл разделён на три части:
    1. quizStorage — общая база игроков и результатов (Supabase)
       и отметка, какой профиль принадлежит этому браузеру.
    2. Игра — показ вопросов, проверка ответов, подсчёт очков.
    3. Экраны — игроки, выбор категории, таблица лидеров, профиль.

    Игрок выглядит так:
      { id, name, createdAt, results: [ ...попытки ] }
    Попытка выглядит так:
      { date, category, correct, wrong, total, mistakes: [ { question, chosen, right } ] }

    Вопросы и категории лежат в файле quiz-questions.js (массив QUIZ_CATEGORIES).
*/


// ======================================================
// 1. ХРАНИЛИЩЕ (общая база Supabase)
// ======================================================

/*
    Игроки и результаты теперь хранятся в общей базе данных Supabase,
    поэтому их видят все, кто открывает сайт, с любого устройства.

    Адрес и «публикуемый» ключ ниже не секретные: они специально
    сделаны для кода сайта. Что можно делать с базой, решают правила
    в самой базе (файл supabase-setup.sql): только читать и добавлять,
    менять и удалять нельзя.

    Остальной код вызывает только функции этого объекта
    и не знает, где на самом деле лежат данные.

    async и await: ответ от базы приходит не сразу, поэтому функции
    «асинхронные», а вызывающий код ждёт ответ словом await.
*/

const SUPABASE_URL = "https://ynfbaomylyabvsxlskjm.supabase.co";
const SUPABASE_KEY = "sb_publishable_dckvAtttmtNnGTgh7bWv2Q_ZD8mHGDj";

// Понятные сообщения об ошибках для игрока
const STORAGE_MESSAGES = {
    offline: "Нет связи с базой игроков. Проверьте интернет и обновите страницу.",
    noTables: "База игроков ещё не настроена: таблицы не созданы.",
    nameTaken: "Игрок с таким именем уже есть. Придумайте другое имя.",
    unknown: "База игроков сейчас не отвечает. Попробуйте позже."
};

// Ошибка хранилища: в ней лежит понятный текст для игрока
class StorageError extends Error {
    constructor(kind) {
        super(STORAGE_MESSAGES[kind] || STORAGE_MESSAGES.unknown);
        this.kind = kind;
    }
}

const quizStorage = {

    MY_ID_KEY: "myQuizProfileId",

    // Клиент Supabase создаём один раз, при первом обращении
    _client: null,

    _db() {
        // Библиотека подключается в quiz.html. Если она не загрузилась
        // (например, нет интернета), window.supabase не будет.
        if (!window.supabase) {
            throw new StorageError("offline");
        }

        if (!this._client) {
            this._client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        }

        return this._client;
    },

    // Превращаем ответ базы с ошибкой в понятную ошибку
    _fail(error) {
        const code = error && error.code;

        if (code === "23505") {
            throw new StorageError("nameTaken");     // такое имя уже занято
        }

        if (code === "PGRST205" || code === "42P01") {
            throw new StorageError("noTables");      // таблиц нет
        }

        if (!code || /fetch|network/i.test(error.message || "")) {
            throw new StorageError("offline");       // нет связи
        }

        throw new StorageError("unknown");
    },

    // Прочитать всех игроков вместе с их результатами
    async getPlayers() {
        const response = await this._db()
            .from("quiz_players")
            .select("id, name, created_at, quiz_results(category, correct, wrong, total, mistakes, created_at)")
            .order("created_at", { ascending: true });

        if (response.error) {
            this._fail(response.error);
        }

        // Переводим ответ базы в тот вид, с которым работает остальной код
        return response.data.map(function(row) {
            const results = (row.quiz_results || [])
                .map(function(result) {
                    return {
                        date: new Date(result.created_at).getTime(),
                        category: result.category,
                        correct: result.correct,
                        wrong: result.wrong,
                        total: result.total,
                        mistakes: Array.isArray(result.mistakes) ? result.mistakes : []
                    };
                })
                .sort(function(a, b) {
                    return a.date - b.date;
                });

            return {
                id: row.id,
                name: row.name,
                createdAt: new Date(row.created_at).getTime(),
                results: results
            };
        });
    },

    // Создать нового игрока. Возвращает созданного игрока.
    async addPlayer(name) {
        const response = await this._db()
            .from("quiz_players")
            .insert({ name: name })
            .select("id, name, created_at")
            .single();

        if (response.error) {
            this._fail(response.error);
        }

        return {
            id: response.data.id,
            name: response.data.name,
            createdAt: new Date(response.data.created_at).getTime(),
            results: []
        };
    },

    // Добавить игроку результат одной игры
    async saveResult(playerId, result) {
        const response = await this._db()
            .from("quiz_results")
            .insert({
                player_id: playerId,
                category: result.category,
                correct: result.correct,
                wrong: result.wrong,
                total: result.total,
                mistakes: result.mistakes
            });

        if (response.error) {
            this._fail(response.error);
        }
    },

    /*
        «Мой профиль». В браузере запоминается только id игрока,
        созданного здесь. Никакие данные об устройстве не собираются.
        Если очистить данные браузера или открыть сайт в другом
        браузере, эта отметка пропадёт и можно будет создать новый профиль.
    */
    getMyPlayerId() {
        return localStorage.getItem(this.MY_ID_KEY);
    },

    setMyPlayerId(playerId) {
        localStorage.setItem(this.MY_ID_KEY, playerId);
    },

    clearMyPlayerId() {
        localStorage.removeItem(this.MY_ID_KEY);
    }
};


// Показать или спрятать сообщение об ошибке базы на экране игроков
function showStorageError(error) {
    const box = document.getElementById("storageError");

    if (!error) {
        box.hidden = true;
        return;
    }

    box.textContent = error instanceof StorageError
        ? error.message
        : STORAGE_MESSAGES.unknown;
    box.hidden = false;
}


// ======================================================
// ПОМОЩНИКИ
// ======================================================

const LETTERS = ["A", "B", "C", "D"];

// Найти категорию по id. Старые попытки были без категории:
// тогда считаем, что это «Эрудиция» (первая категория).
function getCategory(categoryId) {
    // Раньше аниме было одной категорией «anime», теперь это лёгкий уровень
    if (categoryId === "anime") {
        categoryId = "anime_easy";
    }

    return QUIZ_CATEGORIES.find(function(category) {
        return category.id === categoryId;
    }) || QUIZ_CATEGORIES[0];
}

// Показать один экран и спрятать остальные
function showScreen(screenId) {
    document.querySelectorAll(".screen").forEach(function(screen) {
        screen.classList.remove("active");
    });

    document.getElementById(screenId).classList.add("active");
    window.scrollTo(0, 0);
}

// Создать элемент. Текст кладём через textContent,
// чтобы имя игрока вроде <b>Вася</b> показалось как текст и не ломало страницу.
function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

// Перемешать массив (алгоритм Фишера — Йетса).
// Возвращает новый массив, старый не трогает.
function shuffle(array) {
    const copy = array.slice();

    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = copy[i];
        copy[i] = copy[j];
        copy[j] = temp;
    }

    return copy;
}

// Дата и время в понятном виде: 19.12.2026, 13:05
function formatDate(timestamp) {
    return new Date(timestamp).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

// Попытки игрока в одной категории
function resultsIn(player, categoryId) {
    return player.results.filter(function(result) {
        return getCategory(result.category).id === categoryId;
    });
}

// Лучший результат игрока в категории (null, если он там не играл)
function bestScore(player, categoryId) {
    const results = resultsIn(player, categoryId);

    if (results.length === 0) {
        return null;
    }

    return Math.max.apply(null, results.map(function(result) {
        return result.correct;
    }));
}


// ======================================================
// 2. ИГРА
// ======================================================

let currentPlayer = null;     // игрок, чей профиль открыт или кто играет
let currentCategory = null;   // выбранная категория
let gameQuestions = [];       // вопросы этой игры с перемешанными вариантами
let questionIndex = 0;        // номер текущего вопроса
let correctCount = 0;         // сколько правильных ответов
let mistakes = [];            // ошибки этой игры
let answered = false;         // ответили ли уже на текущий вопрос


// Найти свой профиль (игрока, созданного в этом браузере).
// Если список игроков уже загружен, его можно передать, чтобы не спрашивать базу ещё раз.
async function getMyPlayer(loadedPlayers) {
    const myId = quizStorage.getMyPlayerId();

    if (!myId) {
        return null;
    }

    const players = loadedPlayers || await quizStorage.getPlayers();

    const me = players.find(function(player) {
        return player.id === myId;
    });

    // Такого игрока в базе нет (например, отметка осталась от старой версии
    // сайта, где игроки хранились только в браузере): убираем её,
    // чтобы можно было создать профиль в общей базе
    if (!me) {
        rememberOldLocalName(myId);
        quizStorage.clearMyPlayerId();
        return null;
    }

    return me;
}


/*
    В старой версии сайта игроки хранились только в браузере
    (localStorage, ключ myQuizPlayers). Если там есть имя старого
    профиля, подставим его в поле «Имя игрока», чтобы не вводить заново.
*/
let oldLocalName = "";

function rememberOldLocalName(oldId) {
    try {
        const oldPlayers = JSON.parse(localStorage.getItem("myQuizPlayers")) || [];
        const old = oldPlayers.find(function(player) {
            return player.id === oldId;
        });

        if (old && typeof old.name === "string") {
            oldLocalName = old.name;
        }
    } catch (error) {
        // старые данные испорчены — просто ничего не подставляем
    }
}


async function startGame(category) {
    let me;

    try {
        me = await getMyPlayer();
    } catch (error) {
        alert(error.message);
        return;
    }

    // Играть можно только своим профилем
    if (!me) {
        alert("Сначала создайте свой профиль.");
        openPlayers();
        return;
    }

    currentPlayer = me;
    currentCategory = category;
    questionIndex = 0;
    correctCount = 0;
    mistakes = [];

    /*
        Для каждого вопроса перемешиваем варианты.
        Чтобы не потерять правильный ответ, запоминаем его текст,
        а после перемешивания снова находим его номер.
    */
    gameQuestions = category.questions.map(function(item) {
        const rightText = item.answers[item.correct];
        const answers = shuffle(item.answers);

        return {
            question: item.question,
            answers: answers,
            correct: answers.indexOf(rightText)
        };
    });

    document.getElementById("gamePlayer").textContent =
        me.name + " · " + category.title;

    showScreen("gameScreen");
    showQuestion();
}


function showQuestion() {
    answered = false;

    const item = gameQuestions[questionIndex];
    const total = gameQuestions.length;

    document.getElementById("gameCounter").textContent =
        "Вопрос " + (questionIndex + 1) + " из " + total;

    document.getElementById("gameScore").textContent =
        "Правильных: " + correctCount;

    document.getElementById("progressLine").style.width =
        (questionIndex / total) * 100 + "%";

    document.getElementById("questionText").textContent = item.question;

    const container = document.getElementById("answersContainer");
    container.innerHTML = "";

    item.answers.forEach(function(answer, index) {
        const button = createElement("button", "answer-button");

        button.appendChild(createElement("span", "answer-letter", LETTERS[index]));
        button.appendChild(createElement("span", "", answer));

        button.onclick = function() {
            chooseAnswer(index);
        };

        container.appendChild(button);
    });

    document.getElementById("nextButton").hidden = true;
}


function chooseAnswer(chosenIndex) {
    // Защита от второго нажатия на тот же вопрос
    if (answered) {
        return;
    }

    answered = true;

    const item = gameQuestions[questionIndex];
    const buttons = document.querySelectorAll("#answersContainer .answer-button");

    buttons.forEach(function(button) {
        button.disabled = true;
    });

    // Правильный вариант всегда подсвечиваем зелёным
    buttons[item.correct].classList.add("correct");

    if (chosenIndex === item.correct) {
        correctCount++;
    } else {
        buttons[chosenIndex].classList.add("wrong");

        // Запоминаем ошибку, чтобы показать её в профиле
        mistakes.push({
            question: item.question,
            chosen: item.answers[chosenIndex],
            right: item.answers[item.correct]
        });
    }

    document.getElementById("gameScore").textContent =
        "Правильных: " + correctCount;

    const nextButton = document.getElementById("nextButton");
    const isLast = questionIndex === gameQuestions.length - 1;

    nextButton.textContent = isLast ? "Посмотреть результат" : "Следующий вопрос";
    nextButton.hidden = false;
}


function nextQuestion() {
    questionIndex++;

    if (questionIndex < gameQuestions.length) {
        showQuestion();
    } else {
        finishGame();
    }
}


async function finishGame() {
    const total = gameQuestions.length;

    const result = {
        date: Date.now(),
        category: currentCategory.id,
        correct: correctCount,
        wrong: total - correctCount,
        total: total,
        mistakes: mistakes
    };

    // await — ждём, пока результат сохранится в базе
    let saveProblem = "";

    try {
        await quizStorage.saveResult(currentPlayer.id, result);
    } catch (error) {
        saveProblem = " Результат не сохранился: " + error.message;
    }

    document.getElementById("progressLine").style.width = "100%";
    document.getElementById("resultNumber").textContent = correctCount + " / " + total;

    const percent = Math.round((correctCount / total) * 100);
    let message;

    if (percent === 100) {
        message = "Идеально, ни одной ошибки!";
    } else if (percent >= 75) {
        message = "Отличный результат.";
    } else if (percent >= 50) {
        message = "Неплохо, но есть что подтянуть.";
    } else {
        message = "Попробуйте ещё раз, в профиле видно, где были ошибки.";
    }

    document.getElementById("resultText").textContent =
        currentCategory.title + ". " + percent + "% правильных ответов. " + message + saveProblem;

    showScreen("resultScreen");
}


function leaveGame() {
    if (confirm("Выйти из игры? Эта попытка не сохранится.")) {
        openPlayers();
    }
}


// ======================================================
// 3. ЭКРАНЫ
// ======================================================

// Категория, которая сейчас выбрана в таблице лидеров
let leaderboardCategoryId = QUIZ_CATEGORIES[0].id;


async function openPlayers() {
    await renderPlayers();
    showScreen("playersScreen");
}


async function renderPlayers() {
    let players;
    let me;

    try {
        players = await quizStorage.getPlayers();
        me = await getMyPlayer(players);
        showStorageError(null);
    } catch (error) {
        // База не ответила: показываем сообщение и пустые списки
        showStorageError(error);
        document.getElementById("createBox").hidden = true;
        document.getElementById("myProfileBox").hidden = true;
        document.getElementById("leaderboardTabs").innerHTML = "";
        document.getElementById("leaderboardContainer").innerHTML = "";
        document.getElementById("playersContainer").innerHTML = "";
        return;
    }

    // Свой профиль есть: прячем создание, показываем «Ваш профиль»
    document.getElementById("createBox").hidden = me !== null;
    document.getElementById("myProfileBox").hidden = me === null;

    if (me) {
        document.getElementById("myProfileName").textContent = me.name;
    }

    // Подставляем имя из старой версии, если поле ещё пустое
    const nameInput = document.getElementById("newPlayerName");

    if (!me && oldLocalName && nameInput.value === "") {
        nameInput.value = oldLocalName;
    }

    renderLeaderboard(players);

    const container = document.getElementById("playersContainer");
    container.innerHTML = "";

    if (players.length === 0) {
        container.appendChild(createElement(
            "div",
            "empty-message",
            "Игроков пока нет. Напишите имя выше и нажмите «Создать»."
        ));
        return;
    }

    const grid = createElement("div", "players-grid");

    players.forEach(function(player) {
        const card = createElement("div", "player-card");
        const title = createElement("h3", "", player.name);

        if (me && player.id === me.id) {
            title.appendChild(createElement("span", "me-badge", "это вы"));
        }

        card.appendChild(title);
        card.appendChild(createElement("p", "", "Игр сыграно: " + player.results.length));

        const buttons = createElement("div", "deck-buttons");

        const profileButton = createElement("button", "secondary-button small-button", "Профиль");
        profileButton.onclick = function() {
            openProfile(player.id);
        };
        buttons.appendChild(profileButton);

        card.appendChild(buttons);
        grid.appendChild(card);
    });

    container.appendChild(grid);
}


/*
    Таблица лидеров по выбранной категории.
    Сортируем по лучшему результату. Если он одинаковый,
    выше тот, кто сыграл меньше игр в этой категории.
*/
function renderLeaderboard(players) {
    // Кнопки-вкладки с категориями
    const tabs = document.getElementById("leaderboardTabs");
    tabs.innerHTML = "";

    QUIZ_CATEGORIES.forEach(function(category) {
        const isActive = category.id === leaderboardCategoryId;
        const tab = createElement(
            "button",
            "secondary-button small-button" + (isActive ? " active-tab" : ""),
            category.title
        );

        tab.onclick = function() {
            leaderboardCategoryId = category.id;
            renderLeaderboard(players);
        };

        tabs.appendChild(tab);
    });

    const container = document.getElementById("leaderboardContainer");
    container.innerHTML = "";

    const categoryId = leaderboardCategoryId;
    const total = getCategory(categoryId).questions.length;

    const played = players
        .filter(function(player) {
            return bestScore(player, categoryId) !== null;
        })
        .sort(function(a, b) {
            return bestScore(b, categoryId) - bestScore(a, categoryId) ||
                resultsIn(a, categoryId).length - resultsIn(b, categoryId).length;
        });

    if (played.length === 0) {
        container.appendChild(createElement(
            "div",
            "empty-message",
            "В этой категории пока никто не играл."
        ));
        return;
    }

    const table = createElement("table", "leaderboard");
    const head = createElement("tr");

    ["#", "Игрок", "Лучший", "Игр"].forEach(function(title) {
        head.appendChild(createElement("th", "", title));
    });

    table.appendChild(head);

    played.forEach(function(player, index) {
        const row = createElement("tr");

        row.appendChild(createElement("td", "place", String(index + 1)));
        row.appendChild(createElement("td", "", player.name));
        row.appendChild(createElement("td", "", bestScore(player, categoryId) + " / " + total));
        row.appendChild(createElement("td", "", String(resultsIn(player, categoryId).length)));

        table.appendChild(row);
    });

    container.appendChild(table);
}


async function createPlayer() {
    // Второй профиль в этом браузере создать нельзя
    if (quizStorage.getMyPlayerId()) {
        alert("В этом браузере уже есть ваш профиль.");
        return;
    }

    const input = document.getElementById("newPlayerName");
    const name = input.value.trim();

    if (name === "") {
        alert("Напишите имя игрока.");
        return;
    }

    const button = document.getElementById("createPlayerButton");

    // Пока ждём ответ базы, кнопку выключаем, чтобы не создать игрока дважды
    button.disabled = true;

    try {
        // Одинаковые имена (Вася и вася) база сама не пропустит
        const player = await quizStorage.addPlayer(name);

        // Запоминаем: этот игрок — профиль этого браузера
        quizStorage.setMyPlayerId(player.id);
        input.value = "";
    } catch (error) {
        alert(error.message);
    }

    button.disabled = false;
    await renderPlayers();
}


// Экран выбора категории
async function openCategories() {
    let me;

    try {
        me = await getMyPlayer();
    } catch (error) {
        alert(error.message);
        return;
    }

    if (!me) {
        alert("Сначала создайте свой профиль.");
        openPlayers();
        return;
    }

    document.getElementById("categoryPlayer").textContent = "Игрок: " + me.name;

    const container = document.getElementById("categoriesContainer");
    container.innerHTML = "";

    // Текст «лучший результат» для одной категории
    function bestText(category) {
        const best = bestScore(me, category.id);

        return best === null
            ? "ещё не играли"
            : "лучший " + best + " / " + category.questions.length;
    }

    const shownGroups = [];

    QUIZ_CATEGORIES.forEach(function(category) {

        // Обычная категория: одна карточка с одной кнопкой «Играть»
        if (!category.group) {
            const card = createElement("div", "player-card");

            card.appendChild(createElement("h3", "", category.title));
            card.appendChild(createElement("p", "", category.description));
            card.appendChild(createElement("p", "", "Вопросов: " + category.questions.length));
            card.appendChild(createElement("p", "", "Ваш результат: " + bestText(category)));

            const buttons = createElement("div", "deck-buttons");
            const playButton = createElement("button", "primary-button small-button", "Играть");

            playButton.onclick = function() {
                startGame(category);
            };

            buttons.appendChild(playButton);
            card.appendChild(buttons);
            container.appendChild(card);
            return;
        }

        // Категория из группы (аниме): одна карточка на всю группу,
        // в ней кнопка на каждый уровень сложности
        if (shownGroups.includes(category.group)) {
            return;
        }

        shownGroups.push(category.group);

        const levels = QUIZ_CATEGORIES.filter(function(item) {
            return item.group === category.group;
        });

        const card = createElement("div", "player-card");

        card.appendChild(createElement("h3", "", category.groupTitle));
        card.appendChild(createElement("p", "", category.groupDescription));

        levels.forEach(function(level) {
            card.appendChild(createElement(
                "p",
                "",
                level.level + ": " + level.description.toLowerCase() + " (" + bestText(level) + ")"
            ));
        });

        const buttons = createElement("div", "deck-buttons");

        levels.forEach(function(level) {
            const button = createElement("button", "primary-button small-button", level.level);

            button.onclick = function() {
                startGame(level);
            };

            buttons.appendChild(button);
        });

        card.appendChild(buttons);
        container.appendChild(card);
    });

    showScreen("categoryScreen");
}


async function openProfile(playerId) {
    let players;

    try {
        players = await quizStorage.getPlayers();
    } catch (error) {
        alert(error.message);
        return;
    }

    const player = players.find(function(item) {
        return item.id === playerId;
    });

    if (!player) {
        openPlayers();
        return;
    }

    currentPlayer = player;

    const isMine = quizStorage.getMyPlayerId() === player.id;

    document.getElementById("profileName").textContent =
        player.name + (isMine ? " (это вы)" : "");

    // Играть можно только своим профилем
    document.getElementById("profilePlayButton").hidden = !isMine;

    // Цифры сверху: игр, лучший результат в каждой категории, ошибок всего
    const totalWrong = player.results.reduce(function(sum, result) {
        return sum + result.wrong;
    }, 0);

    const stats = document.getElementById("profileStats");
    stats.innerHTML = "";

    const pairs = [[player.results.length, "игр сыграно"]];

    QUIZ_CATEGORIES.forEach(function(category) {
        const best = bestScore(player, category.id);
        pairs.push([
            best === null ? "—" : best + " / " + category.questions.length,
            category.title
        ]);
    });

    pairs.push([totalWrong, "ошибок всего"]);

    pairs.forEach(function(pair) {
        const stat = createElement("div", "stat");
        stat.appendChild(createElement("div", "value", String(pair[0])));
        stat.appendChild(createElement("div", "label", pair[1]));
        stats.appendChild(stat);
    });

    renderAttempts(player);
    showScreen("profileScreen");
}


// Список попыток игрока: новые сверху, у каждой можно раскрыть ошибки
function renderAttempts(player) {
    const container = document.getElementById("attemptsContainer");
    container.innerHTML = "";

    if (player.results.length === 0) {
        container.appendChild(createElement("div", "empty-message", "Этот игрок ещё не играл."));
        return;
    }

    // slice() делает копию, reverse() переворачивает: новые попытки сверху
    player.results.slice().reverse().forEach(function(result) {
        const details = createElement("details", "attempt");
        const summary = createElement("summary");

        summary.appendChild(createElement("span", "category-label", getCategory(result.category).title));
        summary.appendChild(document.createTextNode(formatDate(result.date) + " · "));
        summary.appendChild(createElement("span", "good", "правильно " + result.correct));
        summary.appendChild(document.createTextNode(" · "));
        summary.appendChild(createElement("span", "bad", "ошибок " + result.wrong));

        details.appendChild(summary);

        const list = createElement("div", "mistakes");

        if (result.mistakes.length === 0) {
            list.appendChild(createElement("div", "mistake", "Ошибок нет."));
        }

        result.mistakes.forEach(function(mistake) {
            const block = createElement("div", "mistake");

            block.appendChild(createElement("div", "", mistake.question));
            block.appendChild(createElement("div", "chosen", "Ответ игрока: " + mistake.chosen));
            block.appendChild(createElement("div", "right", "Правильно: " + mistake.right));

            list.appendChild(block);
        });

        details.appendChild(list);
        container.appendChild(details);
    });
}


// ======================================================
// КНОПКИ
// ======================================================

document.getElementById("createPlayerButton").onclick = createPlayer;

document.getElementById("newPlayerName").addEventListener("keydown", function(event) {
    if (event.key === "Enter") {
        createPlayer();
    }
});

document.getElementById("myPlayButton").onclick = openCategories;

document.getElementById("myProfileButton").onclick = function() {
    openProfile(quizStorage.getMyPlayerId());
};

document.getElementById("categoryBackButton").onclick = openPlayers;

document.getElementById("nextButton").onclick = nextQuestion;
document.getElementById("leaveGameButton").onclick = leaveGame;

document.getElementById("playAgainButton").onclick = function() {
    startGame(currentCategory);
};

document.getElementById("otherCategoryButton").onclick = openCategories;

document.getElementById("resultProfileButton").onclick = function() {
    openProfile(currentPlayer.id);
};

document.getElementById("resultPlayersButton").onclick = openPlayers;
document.getElementById("profileBackButton").onclick = openPlayers;
document.getElementById("profilePlayButton").onclick = openCategories;


// Первый показ страницы
renderPlayers();
