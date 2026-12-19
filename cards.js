/*
    Карточки в стиле Anki.

    Как это устроено, коротко:
    1. Все колоды лежат в одном массиве decks.
       Каждая колода: { id, name, cards: [...] }.
       Каждая карточка: { id, front, back, interval, due, reviews }.
         front    — лицевая сторона (вопрос)
         back     — обратная сторона (ответ)
         interval — через сколько дней показывать снова
         due      — момент (в миллисекундах), когда карточку пора повторить
         reviews  — сколько раз карточку уже повторяли
    2. Массив сохраняется в localStorage браузера,
       поэтому карточки остаются после обновления страницы.
    3. При повторении берём карточки, у которых due уже наступил,
       и после оценки «Не знаю / Нормально / Знаю» считаем новый due.
*/


// ======================================================
// НАСТРОЙКИ
// ======================================================

// Под этим именем данные лежат в браузере
const STORAGE_KEY = "myFlashcardDecks";

// Сколько миллисекунд в минуте и в дне.
// Время в JavaScript считается в миллисекундах.
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;


// ======================================================
// ДАННЫЕ
// ======================================================

let decks = loadDecks();

// Колода, которую сейчас открыли или повторяют
let currentDeck = null;

// id карточки, которую сейчас редактируем (null — создаём новую)
let editingCardId = null;

// Очередь карточек на повторение в текущем занятии
let studyQueue = [];

// Сколько карточек оценили за это занятие
let studiedCount = 0;


// Достаём колоды из браузера.
// try/catch нужен на случай, если данные испорчены:
// тогда просто начинаем с пустого списка, а не ломаем страницу.
function loadDecks() {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return Array.isArray(saved) ? saved : [];
    } catch (error) {
        return [];
    }
}


// Записываем колоды в браузер. Вызываем после каждого изменения.
function saveDecks() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks));
}


// Уникальный номер для новой колоды или карточки.
// Время + случайное число, чтобы два номера не совпали.
function makeId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}


// Сколько карточек в колоде пора повторить прямо сейчас
function countDue(deck) {
    const now = Date.now();

    return deck.cards.filter(function(card) {
        return card.due <= now;
    }).length;
}


// ======================================================
// ИНТЕРВАЛЫ: КОГДА ПОКАЗАТЬ КАРТОЧКУ СНОВА
// ======================================================

/*
    Это и есть «интервальное повторение».
    Чем лучше вы знаете карточку, тем дольше пауза до следующего показа.

    Не знаю   — интервал сбрасывается, карточка вернётся через минуту,
                то есть ещё раз в этом же занятии.
    Нормально — интервал растёт в 1,5 раза (новая карточка: через 1 день).
    Знаю      — интервал растёт в 2,5 раза (новая карточка: через 3 дня).

    Функция ничего не меняет, она только считает новый интервал.
    Так её удобно использовать и для подписей на кнопках.
*/
function nextInterval(card, rating) {
    if (rating === "again") {
        return 0;
    }

    if (rating === "normal") {
        return card.interval === 0 ? 1 : Math.ceil(card.interval * 1.5);
    }

    // rating === "know"
    return card.interval === 0 ? 3 : Math.ceil(card.interval * 2.5);
}


// Применяем оценку к карточке: новый интервал и новое время показа
function applyRating(card, rating) {
    const days = nextInterval(card, rating);

    card.interval = days;
    card.reviews = (card.reviews || 0) + 1;

    if (days === 0) {
        card.due = Date.now() + MINUTE;
    } else {
        card.due = Date.now() + days * DAY;
    }
}


// Подпись для кнопки: «1 мин», «3 дня», «2 мес.»
function formatInterval(days) {
    if (days === 0) {
        return "1 мин";
    }

    if (days < 30) {
        return days + " " + pluralDays(days);
    }

    return Math.round(days / 30) + " мес.";
}


// Правильное окончание: 1 день, 2 дня, 5 дней, 21 день
function pluralDays(number) {
    const lastTwo = number % 100;
    const last = number % 10;

    if (lastTwo >= 11 && lastTwo <= 14) {
        return "дней";
    }

    if (last === 1) {
        return "день";
    }

    if (last >= 2 && last <= 4) {
        return "дня";
    }

    return "дней";
}


// ======================================================
// ПЕРЕКЛЮЧЕНИЕ ЭКРАНОВ
// ======================================================

// Прячем все экраны и показываем один нужный
function showScreen(screenId) {
    document.querySelectorAll(".screen").forEach(function(screen) {
        screen.classList.remove("active");
    });

    document.getElementById(screenId).classList.add("active");
    window.scrollTo(0, 0);
}


// Небольшой помощник: создать элемент с классом и текстом.
// Текст кладём через textContent, а не innerHTML:
// так всё, что вы напишете в карточке, покажется как обычный текст
// и не сможет сломать страницу.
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


// ======================================================
// ЭКРАН 1: СПИСОК КОЛОД
// ======================================================

function openDecks() {
    currentDeck = null;
    renderDecks();
    showScreen("decksScreen");
}


function renderDecks() {
    const container = document.getElementById("decksContainer");
    container.innerHTML = "";

    if (decks.length === 0) {
        container.appendChild(createElement(
            "div",
            "empty-message",
            "Колод пока нет. Напишите название выше и нажмите «Создать колоду»."
        ));
        return;
    }

    const grid = createElement("div", "decks-grid");

    decks.forEach(function(deck) {
        const due = countDue(deck);

        const card = createElement("div", "deck-card");
        card.appendChild(createElement("h3", "", deck.name));
        card.appendChild(createElement("p", "", "Карточек: " + deck.cards.length));
        card.appendChild(createElement("p", "", "К повторению сейчас: " + due));

        const buttons = createElement("div", "deck-buttons");

        const studyButton = createElement("button", "primary-button small-button", "Повторять");
        studyButton.disabled = due === 0;
        studyButton.onclick = function() {
            startStudy(deck);
        };

        const openButton = createElement("button", "secondary-button small-button", "Карточки");
        openButton.onclick = function() {
            openDeck(deck);
        };

        const exportButton = createElement("button", "secondary-button small-button", "Сохранить в файл");
        exportButton.onclick = function() {
            exportDeck(deck);
        };

        const deleteButton = createElement("button", "danger-button small-button", "Удалить");
        deleteButton.onclick = function() {
            deleteDeck(deck);
        };

        buttons.append(studyButton, openButton, exportButton, deleteButton);
        card.appendChild(buttons);
        grid.appendChild(card);
    });

    container.appendChild(grid);
}


function createDeck() {
    const input = document.getElementById("newDeckName");
    const name = input.value.trim();

    if (name === "") {
        alert("Напишите название колоды.");
        return;
    }

    const deck = { id: makeId(), name: name, cards: [] };

    decks.push(deck);
    saveDecks();

    input.value = "";

    // Сразу открываем новую колоду, чтобы добавлять карточки
    openDeck(deck);
}


function deleteDeck(deck) {
    const confirmed = confirm(
        "Удалить колоду «" + deck.name + "» и все её карточки?"
    );

    if (!confirmed) {
        return;
    }

    decks = decks.filter(function(item) {
        return item.id !== deck.id;
    });

    saveDecks();
    renderDecks();
}


// ======================================================
// СОХРАНЕНИЕ В ФАЙЛ И ЗАГРУЗКА ИЗ ФАЙЛА
// ======================================================

// Скачиваем колоду как файл .json.
// В нём обычный текст, его можно открыть блокнотом.
function exportDeck(deck) {
    const data = {
        format: "my-flashcards",
        version: 1,
        name: deck.name,
        cards: deck.cards.map(function(card) {
            return {
                front: card.front,
                back: card.back,
                interval: card.interval,
                due: card.due,
                reviews: card.reviews || 0
            };
        })
    };

    const text = JSON.stringify(data, null, 2);
    const file = new Blob([text], { type: "application/json" });

    // Делаем временную ссылку на файл и «нажимаем» её, чтобы началось скачивание
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = safeFileName(deck.name) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
}


// Убираем из имени файла символы, которые запрещены в Windows
function safeFileName(name) {
    return name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "deck";
}


// Читаем выбранный файл и добавляем из него новую колоду
function importDeck(file) {
    const reader = new FileReader();

    reader.onload = function() {
        let data;

        try {
            data = JSON.parse(reader.result);
        } catch (error) {
            alert("Не получилось прочитать файл. Нужен файл, сохранённый на этой странице.");
            return;
        }

        if (!data || !Array.isArray(data.cards)) {
            alert("В файле нет карточек.");
            return;
        }

        // Берём только карточки, где обе стороны — текст
        const cards = data.cards
            .filter(function(card) {
                return card && typeof card.front === "string" && typeof card.back === "string";
            })
            .map(function(card) {
                return {
                    id: makeId(),
                    front: card.front,
                    back: card.back,
                    interval: Number(card.interval) >= 0 ? Number(card.interval) : 0,
                    due: Number(card.due) > 0 ? Number(card.due) : Date.now(),
                    reviews: Number(card.reviews) >= 0 ? Number(card.reviews) : 0
                };
            });

        const deck = {
            id: makeId(),
            name: uniqueDeckName(String(data.name || "Загруженная колода")),
            cards: cards
        };

        decks.push(deck);
        saveDecks();
        renderDecks();

        alert("Колода «" + deck.name + "» загружена. Карточек: " + cards.length + ".");
    };

    reader.readAsText(file);
}


// Если колода с таким именем уже есть, добавляем номер: «English (2)»
function uniqueDeckName(name) {
    const names = decks.map(function(deck) {
        return deck.name;
    });

    if (!names.includes(name)) {
        return name;
    }

    let number = 2;

    while (names.includes(name + " (" + number + ")")) {
        number++;
    }

    return name + " (" + number + ")";
}


// ======================================================
// ЭКРАН 2: КАРТОЧКИ ВНУТРИ КОЛОДЫ
// ======================================================

function openDeck(deck) {
    currentDeck = deck;

    document.getElementById("deckTitle").textContent = deck.name;

    resetCardForm();
    renderCardList();
    showScreen("deckScreen");
}


// Очищаем форму и возвращаем её в режим «новая карточка»
function resetCardForm() {
    editingCardId = null;

    document.getElementById("frontInput").value = "";
    document.getElementById("backInput").value = "";
    document.getElementById("editorTitle").textContent = "Новая карточка";
    document.getElementById("saveCardButton").textContent = "Добавить карточку";
    document.getElementById("cancelEditButton").hidden = true;
}


function saveCard() {
    const front = document.getElementById("frontInput").value.trim();
    const back = document.getElementById("backInput").value.trim();

    if (front === "" || back === "") {
        alert("Заполните обе стороны карточки.");
        return;
    }

    if (editingCardId === null) {
        // Новая карточка: её можно повторять сразу, поэтому due = сейчас
        currentDeck.cards.push({
            id: makeId(),
            front: front,
            back: back,
            interval: 0,
            due: Date.now(),
            reviews: 0
        });
    } else {
        // Меняем текст у существующей карточки, её расписание не трогаем
        const card = currentDeck.cards.find(function(item) {
            return item.id === editingCardId;
        });

        if (card) {
            card.front = front;
            card.back = back;
        }
    }

    saveDecks();
    resetCardForm();
    renderCardList();

    // Ставим курсор обратно в первое поле, чтобы сразу писать следующую
    document.getElementById("frontInput").focus();
}


function startEditCard(card) {
    editingCardId = card.id;

    document.getElementById("frontInput").value = card.front;
    document.getElementById("backInput").value = card.back;
    document.getElementById("editorTitle").textContent = "Изменение карточки";
    document.getElementById("saveCardButton").textContent = "Сохранить изменения";
    document.getElementById("cancelEditButton").hidden = false;

    window.scrollTo(0, 0);
    document.getElementById("frontInput").focus();
}


function deleteCard(card) {
    if (!confirm("Удалить эту карточку?")) {
        return;
    }

    currentDeck.cards = currentDeck.cards.filter(function(item) {
        return item.id !== card.id;
    });

    // Если удалили ту, что сейчас редактировали, очищаем форму
    if (editingCardId === card.id) {
        resetCardForm();
    }

    saveDecks();
    renderCardList();
}


// Когда карточку покажут снова, в понятных словах
function describeDue(card) {
    if (card.reviews === 0 || !card.reviews) {
        return "Новая";
    }

    const left = card.due - Date.now();

    if (left <= 0) {
        return "Пора повторить";
    }

    const days = Math.ceil(left / DAY);

    if (left < DAY) {
        return "Повторение сегодня";
    }

    return "Повторение через " + days + " " + pluralDays(days);
}


function renderCardList() {
    const container = document.getElementById("cardList");
    container.innerHTML = "";

    const cards = currentDeck.cards;

    // Кнопка «Повторять» активна, только если есть что повторять
    document.getElementById("studyFromDeckButton").disabled = countDue(currentDeck) === 0;

    if (cards.length === 0) {
        container.appendChild(createElement(
            "div",
            "empty-message",
            "В колоде пока нет карточек."
        ));
        return;
    }

    container.appendChild(createElement("h3", "", "Карточки в колоде: " + cards.length));

    cards.forEach(function(card) {
        const row = createElement("div", "card-row");

        row.appendChild(createElement("div", "side", card.front));
        row.appendChild(createElement("div", "side back", card.back));

        const buttons = createElement("div", "row-buttons");

        const editButton = createElement("button", "secondary-button small-button", "Изменить");
        editButton.onclick = function() {
            startEditCard(card);
        };

        const deleteButton = createElement("button", "danger-button small-button", "Удалить");
        deleteButton.onclick = function() {
            deleteCard(card);
        };

        buttons.append(editButton, deleteButton);
        row.appendChild(buttons);
        row.appendChild(createElement("div", "due-info", describeDue(card)));

        container.appendChild(row);
    });
}


// ======================================================
// ЭКРАН 3: ПОВТОРЕНИЕ
// ======================================================

function startStudy(deck) {
    currentDeck = deck;

    const now = Date.now();

    // Берём карточки, которые пора повторить, самые «просроченные» первыми
    studyQueue = deck.cards
        .filter(function(card) {
            return card.due <= now;
        })
        .sort(function(a, b) {
            return a.due - b.due;
        });

    studiedCount = 0;

    if (studyQueue.length === 0) {
        alert("В этой колоде сейчас нечего повторять.");
        return;
    }

    document.getElementById("studyDeckName").textContent = deck.name;

    showScreen("studyScreen");
    showCard();
}


// Показываем первую карточку из очереди лицевой стороной
function showCard() {
    if (studyQueue.length === 0) {
        finishStudy();
        return;
    }

    const card = studyQueue[0];

    document.getElementById("cardFront").textContent = card.front;
    document.getElementById("cardBack").textContent = card.back;
    document.getElementById("studyLeft").textContent = "Осталось: " + studyQueue.length;

    // Переворачиваем обратно: ответ спрятан, видна кнопка «Показать ответ»
    document.getElementById("flashcard").classList.remove("flipped");
    document.getElementById("showAnswerButton").hidden = false;
    document.getElementById("rateButtons").classList.remove("visible");
}


// «Переворачиваем» карточку и показываем кнопки оценки
function showAnswer() {
    const card = studyQueue[0];

    document.getElementById("flashcard").classList.add("flipped");
    document.getElementById("showAnswerButton").hidden = true;

    // Подписи под кнопками: когда карточка вернётся при каждой оценке
    document.getElementById("againTime").textContent = formatInterval(nextInterval(card, "again"));
    document.getElementById("normalTime").textContent = formatInterval(nextInterval(card, "normal"));
    document.getElementById("knowTime").textContent = formatInterval(nextInterval(card, "know"));

    document.getElementById("rateButtons").classList.add("visible");
}


// Пользователь нажал «Не знаю», «Нормально» или «Знаю»
function rateCard(rating) {
    // shift() достаёт первую карточку из очереди
    const card = studyQueue.shift();

    applyRating(card, rating);
    saveDecks();
    studiedCount++;

    // «Не знаю»: ставим карточку в конец очереди, она будет ещё раз сегодня
    if (rating === "again") {
        studyQueue.push(card);
    }

    showCard();
}


function finishStudy() {
    document.getElementById("doneCount").textContent = studiedCount;
    document.getElementById("doneText").textContent =
        "Столько раз вы оценили карточки в этом занятии. " +
        "Следующие карточки появятся, когда подойдёт их время.";

    showScreen("doneScreen");
}


function stopStudy() {
    // Оценки уже сохранены после каждой карточки, поэтому просто выходим
    openDecks();
}


// ======================================================
// КНОПКИ И КЛАВИШИ
// ======================================================

// Здесь мы «вешаем» действия на кнопки.
// Так HTML остаётся чистым, а вся логика лежит в этом файле.

document.getElementById("createDeckButton").onclick = createDeck;

document.getElementById("newDeckName").addEventListener("keydown", function(event) {
    if (event.key === "Enter") {
        createDeck();
    }
});

document.getElementById("importButton").onclick = function() {
    document.getElementById("importInput").click();
};

document.getElementById("importInput").addEventListener("change", function(event) {
    const file = event.target.files[0];

    if (file) {
        importDeck(file);
    }

    // Сбрасываем выбор, чтобы тот же файл можно было выбрать ещё раз
    event.target.value = "";
});

document.getElementById("backToDecksButton").onclick = openDecks;

document.getElementById("studyFromDeckButton").onclick = function() {
    startStudy(currentDeck);
};

document.getElementById("saveCardButton").onclick = saveCard;
document.getElementById("cancelEditButton").onclick = resetCardForm;

document.getElementById("backInput").addEventListener("keydown", function(event) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        saveCard();
    }
});

document.getElementById("showAnswerButton").onclick = showAnswer;

// У каждой кнопки оценки есть data-rating, по нему понимаем, какую нажали
document.querySelectorAll("#rateButtons button").forEach(function(button) {
    button.onclick = function() {
        rateCard(button.dataset.rating);
    };
});

document.getElementById("stopStudyButton").onclick = stopStudy;
document.getElementById("doneBackButton").onclick = openDecks;

// Клавиши работают только на экране повторения
document.addEventListener("keydown", function(event) {
    const studying = document.getElementById("studyScreen").classList.contains("active");

    if (!studying || studyQueue.length === 0) {
        return;
    }

    const flipped = document.getElementById("flashcard").classList.contains("flipped");

    if (!flipped && (event.key === " " || event.key === "Enter")) {
        event.preventDefault(); // чтобы пробел не прокручивал страницу
        showAnswer();
        return;
    }

    if (flipped) {
        const ratings = { "1": "again", "2": "normal", "3": "know" };
        const rating = ratings[event.key];

        if (rating) {
            event.preventDefault();
            rateCard(rating);
        }
    }
});


// Первый показ страницы
renderDecks();
