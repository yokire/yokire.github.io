/*
    КВИЗ С ИГРОКАМИ

    Файл разделён на три части:
    1. quizStorage — где хранятся игроки и их результаты.
    2. Игра — показ вопросов, проверка ответов, подсчёт очков.
    3. Экраны — список игроков, таблица лидеров, профиль.

    Игрок выглядит так:
      { id, name, createdAt, results: [ ...попытки ] }
    Попытка выглядит так:
      { date, correct, wrong, total, mistakes: [ { question, chosen, right } ] }
*/


// ======================================================
// 1. ХРАНИЛИЩЕ ИГРОКОВ
// ======================================================

/*
    Сейчас игроки хранятся в памяти этого браузера (localStorage).
    Это значит: на другом телефоне или компьютере их не видно.

    Чтобы потом все видели всех игроков, нужна общая база данных
    в интернете. Тогда нужно будет переписать только этот блок
    quizStorage: остальной код вызывает лишь эти четыре функции
    и не знает, где на самом деле лежат данные.

    Слово async и await: функции «асинхронные», то есть ответ
    может прийти не сразу (как от базы в интернете). С localStorage
    ответ приходит мгновенно, но код уже готов к будущей базе.
*/

const quizStorage = {

    KEY: "myQuizPlayers",

    // Прочитать всех игроков
    async getPlayers() {
        try {
            const saved = JSON.parse(localStorage.getItem(this.KEY));
            return Array.isArray(saved) ? saved : [];
        } catch (error) {
            return [];
        }
    },

    // Записать весь список (внутренняя функция, снаружи не вызываем)
    async _write(players) {
        localStorage.setItem(this.KEY, JSON.stringify(players));
    },

    // Создать нового игрока. Возвращает созданного игрока.
    async addPlayer(name) {
        const players = await this.getPlayers();

        const player = {
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
            name: name,
            createdAt: Date.now(),
            results: []
        };

        players.push(player);
        await this._write(players);

        return player;
    },

    // Добавить игроку результат одной игры
    async saveResult(playerId, result) {
        const players = await this.getPlayers();

        const player = players.find(function(item) {
            return item.id === playerId;
        });

        if (player) {
            player.results.push(result);
            await this._write(players);
        }
    },

    // Удалить игрока вместе с его результатами
    async deletePlayer(playerId) {
        const players = await this.getPlayers();

        await this._write(players.filter(function(item) {
            return item.id !== playerId;
        }));
    }
};


// ======================================================
// ПОМОЩНИКИ
// ======================================================

const LETTERS = ["A", "B", "C", "D"];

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

// Лучший результат игрока (0, если он ещё не играл)
function bestScore(player) {
    return player.results.reduce(function(best, result) {
        return Math.max(best, result.correct);
    }, 0);
}


// ======================================================
// 2. ИГРА
// ======================================================

let currentPlayer = null;   // кто сейчас играет или чей профиль открыт
let gameQuestions = [];     // вопросы этой игры с перемешанными вариантами
let questionIndex = 0;      // номер текущего вопроса
let correctCount = 0;       // сколько правильных ответов
let mistakes = [];          // ошибки этой игры
let answered = false;       // ответили ли уже на текущий вопрос


function startGame(player) {
    currentPlayer = player;
    questionIndex = 0;
    correctCount = 0;
    mistakes = [];

    /*
        Для каждого вопроса перемешиваем варианты.
        Чтобы не потерять правильный ответ, запоминаем его текст,
        а после перемешивания снова находим его номер.
    */
    gameQuestions = QUIZ_QUESTIONS.map(function(item) {
        const rightText = item.answers[item.correct];
        const answers = shuffle(item.answers);

        return {
            question: item.question,
            answers: answers,
            correct: answers.indexOf(rightText)
        };
    });

    document.getElementById("gamePlayer").textContent = "Игрок: " + player.name;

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
        correct: correctCount,
        wrong: total - correctCount,
        total: total,
        mistakes: mistakes
    };

    // await — ждём, пока результат сохранится
    await quizStorage.saveResult(currentPlayer.id, result);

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
        currentPlayer.name + ": " + percent + "% правильных ответов. " + message;

    showScreen("resultScreen");
}


function leaveGame() {
    if (confirm("Выйти из игры? Эта попытка не сохранится.")) {
        openPlayers();
    }
}


// ======================================================
// 3. ЭКРАНЫ: ИГРОКИ, ЛИДЕРЫ, ПРОФИЛЬ
// ======================================================

async function openPlayers() {
    await renderPlayers();
    showScreen("playersScreen");
}


async function renderPlayers() {
    const players = await quizStorage.getPlayers();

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

        card.appendChild(createElement("h3", "", player.name));
        card.appendChild(createElement("p", "", "Игр сыграно: " + player.results.length));
        card.appendChild(createElement(
            "p",
            "",
            player.results.length > 0
                ? "Лучший результат: " + bestScore(player) + " из " + QUIZ_QUESTIONS.length
                : "Ещё не играл"
        ));

        const buttons = createElement("div", "deck-buttons");

        const playButton = createElement("button", "primary-button small-button", "Играть");
        playButton.onclick = function() {
            startGame(player);
        };

        const profileButton = createElement("button", "secondary-button small-button", "Профиль");
        profileButton.onclick = function() {
            openProfile(player.id);
        };

        buttons.append(playButton, profileButton);
        card.appendChild(buttons);
        grid.appendChild(card);
    });

    container.appendChild(grid);
}


/*
    Таблица лидеров: только игроки, у которых есть хотя бы одна игра.
    Сортируем по лучшему результату. Если он одинаковый,
    выше тот, кто сыграл меньше игр (добился результата быстрее).
*/
function renderLeaderboard(players) {
    const container = document.getElementById("leaderboardContainer");
    container.innerHTML = "";

    const played = players
        .filter(function(player) {
            return player.results.length > 0;
        })
        .sort(function(a, b) {
            return bestScore(b) - bestScore(a) || a.results.length - b.results.length;
        });

    if (played.length === 0) {
        container.appendChild(createElement(
            "div",
            "empty-message",
            "Здесь появятся игроки, когда кто-нибудь сыграет."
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
        row.appendChild(createElement("td", "", bestScore(player) + " / " + QUIZ_QUESTIONS.length));
        row.appendChild(createElement("td", "", String(player.results.length)));

        table.appendChild(row);
    });

    container.appendChild(table);
}


async function createPlayer() {
    const input = document.getElementById("newPlayerName");
    const name = input.value.trim();

    if (name === "") {
        alert("Напишите имя игрока.");
        return;
    }

    const players = await quizStorage.getPlayers();

    // Не даём создать двух игроков с одинаковым именем (Вася и вася — одно имя)
    const taken = players.some(function(player) {
        return player.name.toLowerCase() === name.toLowerCase();
    });

    if (taken) {
        alert("Игрок с таким именем уже есть. Придумайте другое имя.");
        return;
    }

    await quizStorage.addPlayer(name);

    input.value = "";
    await renderPlayers();
}


async function openProfile(playerId) {
    const players = await quizStorage.getPlayers();

    const player = players.find(function(item) {
        return item.id === playerId;
    });

    if (!player) {
        openPlayers();
        return;
    }

    currentPlayer = player;

    document.getElementById("profileName").textContent = player.name;

    // Три цифры сверху: игр, лучший результат, всего ошибок
    const totalWrong = player.results.reduce(function(sum, result) {
        return sum + result.wrong;
    }, 0);

    const stats = document.getElementById("profileStats");
    stats.innerHTML = "";

    [
        [player.results.length, "игр сыграно"],
        [bestScore(player) + " / " + QUIZ_QUESTIONS.length, "лучший результат"],
        [totalWrong, "ошибок всего"]
    ].forEach(function(pair) {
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


async function deleteCurrentPlayer() {
    if (!confirm("Удалить игрока «" + currentPlayer.name + "» и все его результаты?")) {
        return;
    }

    await quizStorage.deletePlayer(currentPlayer.id);
    openPlayers();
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

document.getElementById("nextButton").onclick = nextQuestion;
document.getElementById("leaveGameButton").onclick = leaveGame;

document.getElementById("playAgainButton").onclick = function() {
    startGame(currentPlayer);
};

document.getElementById("resultProfileButton").onclick = function() {
    openProfile(currentPlayer.id);
};

document.getElementById("resultPlayersButton").onclick = openPlayers;
document.getElementById("profileBackButton").onclick = openPlayers;

document.getElementById("profilePlayButton").onclick = function() {
    startGame(currentPlayer);
};

document.getElementById("deletePlayerButton").onclick = deleteCurrentPlayer;


// Первый показ страницы
renderPlayers();
