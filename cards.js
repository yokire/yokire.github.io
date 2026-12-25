/*
    Карточки в стиле Anki.

    Как это устроено, коротко:
    1. Все колоды лежат в одном массиве decks.
       Каждая колода: { id, name, cards: [...] }.
       Каждая карточка: { id, front, back, frontImage, backImage, m, interval, due, reviews }.
         front    — лицевая сторона (вопрос), может быть пустой, если есть картинка
         back     — обратная сторона (ответ)
         frontImage, backImage — картинка стороны (data:image/…), необязательно
         m        — память о карточке (srs.js), у новой её нет
         interval — через сколько дней показывать снова
         due      — момент (в миллисекундах), когда карточку пора повторить
         reviews  — сколько раз карточку уже повторяли
    2. Массив сохраняется в localStorage браузера,
       поэтому карточки остаются после обновления страницы.
    3. При повторении берём карточки, у которых due уже наступил,
       и после оценки «Не знаю / Нормально / Знаю» система FSRS-7
       (srs.js) решает, когда карточка вернётся.
    4. Этими же карточками играет игра (game.js).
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
upgradeReadyDecks();

// Колода, которую сейчас открыли или повторяют
let currentDeck = null;

// id карточки, которую сейчас редактируем (null — создаём новую)
let editingCardId = null;

// Картинки сторон в форме карточки (data:image/… или пусто)
let editFrontImage = "";
let editBackImage = "";

// Вид карточки в форме: "word" — слово и перевод, "picture" — картинка и слово
let cardKind = "word";

// Текст лицевой стороны, который был у карточки с картинкой до изменения
let keptFrontText = "";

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


// Готовые колоды, добавленные раньше со смайликами, получают фото.
// Совпадение ищем по обратной стороне, поэтому прогресс повторения
// остаётся как был. Свои карточки и свои картинки не трогаем.
function upgradeReadyDecks() {
    const bank = Array.isArray(window.CARD_BANK) ? window.CARD_BANK : [];
    let changed = false;
    decks.forEach(function(deck) {
        const ready = bank.find(function(r) { return r.id === deck.sourceId; });
        if (!ready || !Array.isArray(deck.cards)) {
            return;
        }
        deck.cards.forEach(function(card) {
            if (card.frontImage || !isEmojiOnly(card.front)) {
                return;
            }
            const match = ready.cards.find(function(c) { return c.back === card.back && c.frontImage; });
            if (match) {
                card.front = match.front || "";
                card.frontImage = match.frontImage;
                changed = true;
            }
        });
    });
    if (changed) {
        saveDecks();
    }
}


// Записываем колоды в браузер. Вызываем после каждого изменения.
function saveDecks() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(decks));
    } catch (error) {
        alert("Память браузера заполнена, последнее изменение не сохранилось. Уберите часть картинок.");
    }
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
    Это и есть «интервальное повторение». Чем крепче вы помните карточку,
    тем дольше пауза до следующего показа. Паузу считает FSRS-7 (srs.js):
    карточка возвращается, когда вспомнить её ещё получается, но уже с трудом.

    Не знаю   — карточка вернётся ещё раз в этом же занятии;
    Нормально — вспомнили с усилием, пауза вырастет немного;
    Знаю      — вспомнили сразу, пауза вырастет сильно.
*/
const GRADES = { again: 1, normal: 2, know: 3 };


// Память о карточке. У карточек со старым расписанием её ещё нет:
// находим такую, при которой карточка ждала бы столько же
function memoryOf(card) {
    return card.m || window.SRS.fromOld(card);
}


// Через сколько дней карточка вернётся при такой оценке.
// Ничего не меняет, поэтому годится и для подписей на кнопках
function nextInterval(card, rating) {
    if (rating === "again") {
        return 0;
    }
    const memory = window.SRS.review(memoryOf(card), GRADES[rating]);
    return (window.SRS.due(memory) - Date.now()) / DAY;
}


// Записываем ответ: новая память и новое время показа.
// grade: 1 забыл, 2 с трудом, 3 вспомнил, 4 знал и так
function rateMemory(card, grade) {
    card.m = window.SRS.review(memoryOf(card), grade);
    card.reviews = (card.reviews || 0) + 1;
    card.due = window.SRS.due(card.m);
    card.interval = Math.max(0, Math.round((card.due - card.m.t) / DAY));
}


function applyRating(card, rating) {
    rateMemory(card, GRADES[rating]);
}


// Подпись для кнопки: «1 мин», «14 ч», «3 дня», «2 мес.», «1 год»
function formatInterval(days) {
    if (days < 1 / 24) {
        return Math.max(1, Math.round(days * 24 * 60)) + " мин";
    }

    if (days < 0.9) {
        return Math.round(days * 24) + " ч";
    }

    const whole = Math.max(1, Math.round(days));

    if (whole < 30) {
        return whole + " " + pluralDays(whole);
    }

    return whole < 350 ? Math.round(whole / 30) + " мес." : "1 год";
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


// «1 карточка», «2 карточки», «5 карточек»
function countCards(number) {
    const lastTwo = number % 100;
    const last = number % 10;

    if (lastTwo < 11 || lastTwo > 14) {
        if (last === 1) {
            return number + " карточка";
        }
        if (last >= 2 && last <= 4) {
            return number + " карточки";
        }
    }

    return number + " карточек";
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


// Только эмодзи без текста: рисуем крупно, как картинку
function isEmojiOnly(text) {
    return /^(\p{Extended_Pictographic}|\uFE0F|\u200D|\s)+$/u.test(text || "");
}


// Сторона карточки: картинка и/или текст
function fillSide(element, text, image, lazy) {
    element.textContent = "";
    element.classList.toggle("emoji-only", !image && isEmojiOnly(text));
    // Слово крупно, фраза помельче, длинный текст как в книге
    const length = (text || "").length;
    element.classList.toggle("is-long", length > 28 && length <= 110);
    element.classList.toggle("is-text", length > 110);
    if (image) {
        element.appendChild(makePicture(image, lazy));
    }
    if (text) {
        element.appendChild(createElement("div", "side-text", text));
    }
}


// Картинка карточки. Фото с Викисклада грузятся из интернета:
// если не загрузились с первого раза, пробуем ещё раз через пару секунд,
// а если снова не вышло, пишем об этом вместо пустого места.
function makePicture(src, lazy) {
    const img = document.createElement("img");
    img.className = "side-image";
    img.alt = "";
    img.decoding = "async";
    if (lazy) {
        img.loading = "lazy";
    }
    if (isWebPicture(src)) {
        img.referrerPolicy = "no-referrer";
        let tries = 0;
        img.onerror = function() {
            tries += 1;
            if (tries === 1) {
                setTimeout(function() {
                    img.src = src + (src.indexOf("?") === -1 ? "?" : "&") + "retry=1";
                }, 2000);
                return;
            }
            img.onerror = null;
            const note = createElement("div", "side-image-missing", "Картинка не загрузилась. Проверь интернет и открой карточку ещё раз.");
            img.replaceWith(note);
        };
    }
    img.src = src;
    return img;
}


// Фото с Викисклада: только этот адрес, без кавычек и пробелов
// Картинка по ссылке: готовые фото с Викисклада и ссылки, которые вставили сами
function isWebPicture(value) {
    return typeof value === "string" && value.length <= 2000 && /^https:\/\/[^\s"'<>\\]+$/.test(value);
}


function cleanImage(value) {
    if (typeof value !== "string") {
        return "";
    }
    if (/^data:image\/(png|jpe?g|webp|gif);base64,/.test(value) || isWebPicture(value)) {
        return value;
    }
    return "";
}


// ======================================================
// ЭКРАН 1: СПИСОК КОЛОД
// ======================================================

function openDecks() {
    window.smoothChange(function() {
        clearAddress();
        currentDeck = null;
        renderReadyDecks();
        renderDecks();
        showScreen("decksScreen");
    });
}


function renderDecks() {
    const container = document.getElementById("decksContainer");
    container.innerHTML = "";

    if (decks.length === 0) {
        container.appendChild(createElement("div", "empty-message", "Колод пока нет"));
        return;
    }

    const grid = createElement("div", "decks-grid");

    decks.forEach(function(deck) {
        const due = countDue(deck);

        const card = createElement("div", "deck-card");
        card.appendChild(deckCover(deck));
        card.appendChild(createElement("h3", "", deck.name));
        card.appendChild(createElement("p", "", countCards(deck.cards.length)));

        // Красная печать: сколько карточек пора повторить
        if (due > 0) {
            const stamp = createElement("span", "stamp", due);
            stamp.title = "Пора повторить";
            card.appendChild(stamp);
        }

        const buttons = createElement("div", "deck-buttons");

        const playButton = createElement("button", "primary-button", "Играть");
        playButton.disabled = due === 0;
        playButton.onclick = function() {
            playDeck(deck);
        };

        const studyButton = createElement("button", "secondary-button", "Повторять");
        studyButton.disabled = due === 0;
        studyButton.onclick = function() {
            startStudy(deck);
        };

        const openButton = createElement("button", "", "Открыть");
        openButton.onclick = function() {
            openDeck(deck);
        };

        const exportButton = createElement("button", "", "Сохранить в файл");
        exportButton.onclick = function() {
            exportDeck(deck);
        };

        const deleteButton = createElement("button", "is-danger", "Удалить");
        deleteButton.onclick = function() {
            deleteDeck(deck);
        };

        buttons.append(playButton, studyButton, moreMenu([openButton, exportButton, deleteButton]));
        card.appendChild(buttons);
        grid.appendChild(card);
    });

    container.appendChild(grid);
}


// Обложка колоды: гравюра, которая печатается вместе с выученными словами
function deckCover(deck) {
    const button = createElement("button", "deck-cover");
    button.type = "button";
    button.setAttribute("aria-label", "Открыть колоду «" + deck.name + "»");
    const canvas = createElement("canvas");
    canvas.width = 560;
    canvas.height = 240;
    button.appendChild(canvas);
    button.onclick = function() {
        openDeck(deck);
    };
    const look = window.deckInks(deck);
    window.Prints.paint(canvas, look.print, look.inks);
    return button;
}


// Игра этой колодой (game.js)
function playDeck(deck) {
    window.cardsPart("game");
    window.roadGame.play(deck.id);
}


// Кнопка «…»: редкие действия спрятаны в маленьком меню
function moreMenu(buttons) {
    const details = createElement("details", "more");
    const summary = createElement("summary", "", "…");
    summary.setAttribute("aria-label", "Ещё");
    const list = createElement("div", "more-list");
    buttons.forEach(function(button) {
        button.type = "button";
        button.addEventListener("click", function() {
            details.open = false;
        });
        list.appendChild(button);
    });
    details.append(summary, list);
    return details;
}

// Нажали мимо меню: закрываем его
document.addEventListener("click", function(event) {
    document.querySelectorAll("details.more[open]").forEach(function(details) {
        if (!details.contains(event.target)) {
            details.open = false;
        }
    });
});


// Готовые колоды из cards-bank.js: добавляются к своим одной кнопкой
function renderReadyDecks() {
    const container = document.getElementById("readyDecks");
    if (!container) {
        return;
    }
    container.innerHTML = "";
    const bank = Array.isArray(window.CARD_BANK) ? window.CARD_BANK : [];
    if (!bank.length) {
        container.appendChild(createElement("div", "empty-message", "Готовых колод пока нет"));
        return;
    }
    const grid = createElement("div", "decks-grid");
    bank.forEach(function(ready) {
        const mine = decks.find(function(deck) { return deck.sourceId === ready.id; });
        const card = createElement("div", "deck-card ready-deck");
        const preview = createElement("div", "ready-preview");
        ready.cards.slice(0, 6).forEach(function(c) {
            const image = cleanImage(c.frontImage);
            if (image) {
                const img = makePicture(image, false);
                img.className = "ready-thumb";
                preview.appendChild(img);
            } else if (c.front) {
                preview.appendChild(createElement("span", "ready-emoji", c.front));
            }
        });
        card.appendChild(preview);
        card.appendChild(createElement("h3", "", ready.name));
        card.appendChild(createElement("p", "", countCards(ready.cards.length)));
        const buttons = createElement("div", "deck-buttons");
        if (mine) {
            const studyButton = createElement("button", "primary-button", "Играть");
            studyButton.disabled = countDue(mine) === 0;
            studyButton.onclick = function() { playDeck(mine); };
            const openButton = createElement("button", "secondary-button", "Открыть");
            openButton.onclick = function() { openDeck(mine); };
            buttons.append(studyButton, openButton);
        } else {
            const addButton = createElement("button", "primary-button", "Добавить к себе");
            addButton.onclick = function() { addReadyDeck(ready); };
            buttons.append(addButton);
        }
        card.appendChild(buttons);
        const credits = renderCredits(ready);
        if (credits) {
            card.appendChild(credits);
        }
        grid.appendChild(card);
    });
    container.appendChild(grid);
}


// Список авторов фото под готовой колодой. Свободные лицензии
// просят указывать автора и лицензию, поэтому они видны здесь.
function renderCredits(ready) {
    const list = ready.cards.filter(function(c) { return c.credit && c.credit.page; });
    if (!list.length) {
        return null;
    }
    const details = createElement("details", "ready-credits");
    details.appendChild(createElement("summary", "", "Авторы фото"));
    const ul = document.createElement("ul");
    list.forEach(function(c) {
        const li = document.createElement("li");
        const word = (c.back || "").split(" — ")[0];
        li.appendChild(createElement("strong", "", word + ": "));
        const link = createElement("a", "", c.credit.author || "автор не указан");
        if (/^https:\/\/commons\.wikimedia\.org\/wiki\//.test(c.credit.page)) {
            link.href = c.credit.page;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
        }
        li.appendChild(link);
        li.appendChild(document.createTextNode(", " + (c.credit.license || "")));
        ul.appendChild(li);
    });
    details.appendChild(ul);
    return details;
}


function addReadyDeck(ready) {
    const now = Date.now();
    const deck = {
        id: makeId(),
        sourceId: ready.id,
        name: uniqueDeckName(ready.name),
        cards: ready.cards.map(function(c, i) {
            return {
                id: makeId() + i,
                front: c.front || "",
                back: c.back || "",
                frontImage: cleanImage(c.frontImage),
                backImage: cleanImage(c.backImage),
                interval: 0,
                due: now,
                reviews: 0
            };
        })
    };
    decks.push(deck);
    saveDecks();
    renderReadyDecks();
    renderDecks();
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
    renderReadyDecks();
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
                frontImage: card.frontImage || undefined,
                backImage: card.backImage || undefined,
                interval: card.interval,
                due: card.due,
                reviews: card.reviews || 0,
                m: card.m || undefined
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
            // Не наша колода: может быть, это список слов из Anki
            const words = parseWords(reader.result);
            if (!words.length) {
                alert("В файле не нашлось карточек. Нужна колода с этого сайта или список, где в каждой строке «слово;перевод».");
                return;
            }
            data = { name: file.name.replace(/\.[^.]+$/, ""), cards: words };
        }

        if (!data || !Array.isArray(data.cards)) {
            alert("В файле нет карточек.");
            return;
        }

        // Берём только карточки, где обе стороны — текст
        const cards = data.cards
            .filter(function(card) {
                return card && typeof card.front === "string" && typeof card.back === "string" &&
                    (card.front.trim() || cleanImage(card.frontImage)) && (card.back.trim() || cleanImage(card.backImage));
            })
            .map(function(card) {
                return {
                    id: makeId(),
                    front: card.front,
                    back: card.back,
                    frontImage: cleanImage(card.frontImage),
                    backImage: cleanImage(card.backImage),
                    interval: Number(card.interval) >= 0 ? Number(card.interval) : 0,
                    due: Number(card.due) > 0 ? Number(card.due) : Date.now(),
                    reviews: Number(card.reviews) >= 0 ? Number(card.reviews) : 0,
                    m: cleanMemory(card.m)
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


// Память из файла: только если там правда числа
function cleanMemory(m) {
    return m && ["s", "f", "d", "t"].every(function(k) { return Number(m[k]) > 0; })
        ? { s: Number(m.s), f: Number(m.f), d: Number(m.d), t: Number(m.t) }
        : undefined;
}


// Слова списком, каждое с новой строки: «слово;перевод».
// Так сохраняет Anki. Годятся ещё табуляция и длинное тире
function parseWords(text) {
    return String(text || "").split(/\r?\n/).map(function(line) {
        const row = line.replace(/^\uFEFF/, "").trim();
        // Слово в кавычках может само содержать точку с запятой
        const parts = /^("(?:[^"]|"")*"|.*?)(?:\t|;|\s+[—–]\s+)(.+)$/.exec(row);
        if (!parts || row.charAt(0) === "#") {
            return null;
        }
        const clean = function(t) { return t.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"').trim(); };
        const front = clean(parts[1]);
        const back = clean(parts[2]);
        return front && back ? { front: front.slice(0, 500), back: back.slice(0, 1000) } : null;
    }).filter(Boolean);
}


// Из списка берём только те слова, которых в колоде ещё нет
function onlyNew(deck, words) {
    const have = new Set(deck.cards.map(function(card) { return (card.front || "").trim().toLowerCase(); }));
    return words.filter(function(w) {
        const key = w.front.toLowerCase();
        if (have.has(key)) {
            return false;
        }
        have.add(key);
        return true;
    });
}


// Новые карточки из списка
function addWords(deck, words) {
    onlyNew(deck, words).forEach(function(w, i) {
        deck.cards.push({ id: makeId() + i, front: w.front, back: w.back, frontImage: "", backImage: "", interval: 0, due: Date.now(), reviews: 0 });
    });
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

    window.smoothChange(function() {
        document.getElementById("deckTitle").textContent = deck.name;
        resetCardForm();
        renderCardList();
        showScreen("deckScreen");
    });
}


// Очищаем форму и возвращаем её в режим «новая карточка»
function resetCardForm() {
    editingCardId = null;

    document.getElementById("frontInput").value = "";
    document.getElementById("backInput").value = "";
    document.getElementById("imageLinkInput").value = "";
    editFrontImage = "";
    editBackImage = "";
    keptFrontText = "";
    refreshImagePreviews();
    document.getElementById("editorTitle").textContent = "Новая карточка";
    document.getElementById("saveCardButton").textContent = "Добавить карточку";
    document.getElementById("cancelEditButton").hidden = true;
    setCardKind(cardKind);
}


// Переключаем форму: слово или картинка
function setCardKind(kind) {
    cardKind = kind === "picture" || kind === "list" ? kind : "word";
    const picture = cardKind === "picture";
    const list = cardKind === "list";
    document.getElementById("kindWordButton").setAttribute("aria-pressed", String(cardKind === "word"));
    document.getElementById("kindPictureButton").setAttribute("aria-pressed", String(picture));
    document.getElementById("kindListButton").setAttribute("aria-pressed", String(list));
    document.getElementById("wordFields").hidden = picture || list;
    document.getElementById("pictureFields").hidden = !picture;
    document.getElementById("listFields").hidden = !list;
    document.getElementById("backFields").hidden = list;
    if (editingCardId === null) {
        document.getElementById("editorTitle").textContent = list ? "Слова списком" : "Новая карточка";
        showListCount();
    }
    document.getElementById("backLabel").textContent = picture ? "Слово" : "Перевод или ответ";
    document.getElementById("backInput").placeholder = picture ? "ladder — лестница" : "огнетушитель";
    showLinkHint("");
}


// На кнопке видно, сколько слов нашлось в списке
function showListCount() {
    const button = document.getElementById("saveCardButton");
    if (cardKind !== "list") {
        button.textContent = "Добавить карточку";
        return;
    }
    const count = onlyNew(currentDeck, parseWords(document.getElementById("listInput").value)).length;
    button.textContent = count ? "Добавить " + countCards(count).replace("карточка", "карточку") : "Добавить";
}


function saveList() {
    const input = document.getElementById("listInput");
    const words = parseWords(input.value);
    if (!words.length) {
        alert("Напиши слова, каждое с новой строки: слово;перевод");
        return;
    }
    addWords(currentDeck, words);
    input.value = "";
    saveDecks();
    showListCount();
    renderCardList();
}


function saveCard() {
    if (cardKind === "list") {
        saveList();
        return;
    }
    const picture = cardKind === "picture";
    const front = picture ? keptFrontText : document.getElementById("frontInput").value.trim();
    const back = document.getElementById("backInput").value.trim();
    const frontImage = picture ? editFrontImage : "";

    if (picture && !frontImage) {
        alert("Добавь картинку: фото из галереи или ссылку.");
        return;
    }
    if (!picture && front === "") {
        alert("Напиши слово или вопрос.");
        return;
    }
    if (back === "" && !editBackImage) {
        alert(picture ? "Напиши слово для оборота." : "Напиши перевод или ответ.");
        return;
    }

    if (editingCardId === null) {
        // Новая карточка: её можно повторять сразу, поэтому due = сейчас
        currentDeck.cards.push({
            id: makeId(),
            front: front,
            back: back,
            frontImage: frontImage,
            backImage: editBackImage,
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
            card.frontImage = frontImage;
            card.backImage = editBackImage;
        }
    }

    saveDecks();
    resetCardForm();
    renderCardList();

    // Ставим курсор обратно, чтобы сразу делать следующую
    if (!picture) {
        document.getElementById("frontInput").focus();
    }
}


function startEditCard(card) {
    editingCardId = card.id;

    const image = cleanImage(card.frontImage);
    setCardKind(image ? "picture" : "word");
    document.getElementById("frontInput").value = image ? "" : card.front;
    document.getElementById("backInput").value = card.back;
    document.getElementById("imageLinkInput").value = "";
    keptFrontText = image ? card.front : "";
    editFrontImage = image;
    editBackImage = cleanImage(card.backImage);
    refreshImagePreviews();
    document.getElementById("editorTitle").textContent = "Изменение карточки";
    document.getElementById("saveCardButton").textContent = "Сохранить изменения";
    document.getElementById("cancelEditButton").hidden = false;

    document.querySelector(".deck-editor").scrollIntoView({ block: "start", behavior: "smooth" });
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
        return "Сегодня";
    }

    return "Через " + days + " " + pluralDays(days);
}


// Кнопка-значок: рисунок вместо слова, а слово читает подсказка
function iconButton(label, path) {
    const button = createElement("button", "icon-button");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"></path></svg>';
    return button;
}


function renderCardList() {
    const container = document.getElementById("cardList");
    container.innerHTML = "";

    const cards = currentDeck.cards;

    // Кнопка «Повторять» активна, только если есть что повторять
    document.getElementById("studyFromDeckButton").disabled = countDue(currentDeck) === 0;
    document.getElementById("playFromDeckButton").disabled = countDue(currentDeck) === 0;

    if (cards.length === 0) {
        container.appendChild(createElement(
            "div",
            "empty-message",
            "В колоде пока нет карточек"
        ));
        return;
    }

    cards.forEach(function(card) {
        const row = createElement("div", "card-row");

        const frontSide = createElement("div", "side");
        fillSide(frontSide, card.front, cleanImage(card.frontImage), true);
        const backSide = createElement("div", "side back");
        fillSide(backSide, card.back, cleanImage(card.backImage), true);
        row.appendChild(frontSide);
        row.appendChild(backSide);

        const buttons = createElement("div", "row-buttons");

        const editButton = iconButton("Изменить", "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4");
        editButton.onclick = function() {
            startEditCard(card);
        };

        const deleteButton = iconButton("Удалить", "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3");
        deleteButton.classList.add("is-danger");
        deleteButton.onclick = function() {
            deleteCard(card);
        };

        buttons.append(editButton, deleteButton);
        row.appendChild(createElement("div", "due-info", describeDue(card)));
        row.appendChild(buttons);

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

    if (window.artWeather) {
        window.artWeather.gust();
    }

    window.smoothChange(function() {
        document.getElementById("studyDeckName").textContent = deck.name;
        showScreen("studyScreen");
        showCard();
    });
}


// Показываем первую карточку из очереди лицевой стороной
function showCard() {
    if (studyQueue.length === 0) {
        finishStudy();
        return;
    }

    const card = studyQueue[0];

    fillSide(document.getElementById("cardFront"), card.front, cleanImage(card.frontImage));
    fillSide(document.getElementById("cardBack"), card.back, cleanImage(card.backImage));
    document.getElementById("studyLeft").textContent = "Осталось " + studyQueue.length;
    document.getElementById("studyBar").style.width =
        Math.round(studiedCount / (studiedCount + studyQueue.length) * 100) + "%";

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
    turnCard();

    // Подписи под кнопками: когда карточка вернётся при каждой оценке
    document.getElementById("againTime").textContent = formatInterval(nextInterval(card, "again"));
    document.getElementById("normalTime").textContent = formatInterval(nextInterval(card, "normal"));
    document.getElementById("knowTime").textContent = formatInterval(nextInterval(card, "know"));

    document.getElementById("rateButtons").classList.add("visible");
}


// Движение карточки. Если на устройстве выключена анимация, его нет
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

// Карточка переворачивается к ответу
function turnCard() {
    if (calm.matches) {
        return;
    }
    document.getElementById("flashcard").animate([
        { transform: "perspective(1400px) rotateY(-88deg) scale(0.97)" },
        { transform: "perspective(1400px) rotateY(6deg)", offset: 0.75 },
        { transform: "perspective(1400px) rotateY(0)" }
    ], { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });
}

// Оценённую карточку уносит ветром, как листы на картине.
// Улетает копия, а настоящая карточка сразу показывает следующее слово
function blowAway(rating) {
    if (calm.matches) {
        return;
    }
    const card = document.getElementById("flashcard");
    const copy = card.cloneNode(true);
    copy.removeAttribute("id");
    copy.classList.add("is-flying");
    copy.style.width = card.offsetWidth + "px";
    copy.style.height = card.offsetHeight + "px";
    copy.style.left = card.offsetLeft + "px";
    copy.style.top = card.offsetTop + "px";
    copy.setAttribute("aria-hidden", "true");
    card.parentNode.appendChild(copy);

    // «Не знаю» падает вниз и вернётся, остальные летят прочь
    const away = {
        again: "translate(-6%, 70%) rotate(-7deg) scale(0.86)",
        normal: "translate(70%, -30%) rotate(14deg) scale(0.8)",
        know: "translate(95%, -75%) rotate(26deg) scale(0.66)"
    };
    copy.animate([
        { transform: "none", opacity: 1 },
        { transform: away[rating], opacity: 0 }
    ], { duration: rating === "again" ? 460 : 620, easing: "cubic-bezier(0.4, 0.05, 0.7, 0.4)" }).onfinish = function() {
        copy.remove();
    };
    card.animate([
        { transform: "translateY(18px) scale(0.97)", opacity: 0 },
        { transform: "none", opacity: 1 }
    ], { duration: 340, delay: 60, fill: "backwards", easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });

    // Из-под карточки вылетает горсть того, что летает на картине
    if (window.artWeather && rating !== "again") {
        const place = card.getBoundingClientRect();
        window.artWeather.gust(rating === "know" ? 4 : 2.2);
        window.artWeather.puff(place.left + place.width * 0.6, place.top + place.height * 0.4);
    }
}


// Пользователь нажал «Не знаю», «Нормально» или «Знаю»
function rateCard(rating) {
    blowAway(rating);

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


// Адрес вида cards.html#study держится, пока идёт повторение:
// если обновить страницу, повторение продолжится
function clearAddress() {
    if (/^#(study|deck)/.test(location.hash)) {
        history.replaceState(null, "", location.pathname + location.search);
    }
}


function finishStudy() {
    clearAddress();
    const words = countCards(studiedCount).split(" ");
    window.smoothChange(function() {
        document.getElementById("doneCount").textContent = words[0];
        document.getElementById("doneText").textContent = words[1];
        showScreen("doneScreen");
    });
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

document.getElementById("playFromDeckButton").onclick = function() {
    playDeck(currentDeck);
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


// ---------- Картинки на карточках ----------

function refreshImagePreviews() {
    const preview = document.getElementById("frontImagePreview");
    const has = !!editFrontImage;
    preview.hidden = !has;
    if (has) {
        if (isWebPicture(editFrontImage)) {
            preview.referrerPolicy = "no-referrer";
        }
        preview.src = editFrontImage;
    } else {
        preview.removeAttribute("src");
    }
    document.getElementById("pictureEmpty").hidden = has;
    document.getElementById("frontImageClear").hidden = !has;
    document.getElementById("frontImageButton").textContent = has ? "Другое фото" : "Выбрать фото";
}


// Ссылку из поиска картинок превращаем в ссылку на саму картинку.
// Google и Яндекс прячут её внутри своей ссылки (imgurl= и img_url=).
function normalizePictureLink(text) {
    let link = String(text || "").trim();
    if (link === "") {
        return "";
    }
    try {
        const url = new URL(link);
        const inner = url.searchParams.get("imgurl") || url.searchParams.get("img_url") || url.searchParams.get("mediaurl");
        if (inner) {
            link = inner;
        }
    } catch (error) {
        return "";
    }
    link = link.replace(/^http:\/\//i, "https://");
    return isWebPicture(link) ? link : "";
}


// Строка под полем ссылки видна, только когда есть что сказать
function showLinkHint(text, bad) {
    const hint = document.getElementById("linkHint");
    hint.textContent = text;
    hint.hidden = !text;
    hint.classList.toggle("hint-error", !!bad);
}


function usePictureLink() {
    const input = document.getElementById("imageLinkInput");
    const link = normalizePictureLink(input.value);
    if (!link) {
        showLinkHint("Ссылка должна начинаться с https://", true);
        return;
    }
    showLinkHint("Проверяю ссылку…");
    const test = new Image();
    test.referrerPolicy = "no-referrer";
    test.onload = function() {
        editFrontImage = link;
        input.value = "";
        showLinkHint("");
        refreshImagePreviews();
    };
    test.onerror = function() {
        showLinkHint("Картинка не открылась. Нужен адрес самой картинки: подержи на ней палец и выбери «Копировать адрес изображения».", true);
    };
    test.src = link;
}


// Уменьшаем картинку до 360 точек по ширине, чтобы влезала в память браузера
function shrinkPicture(file, done) {
    if (!/^image\//.test(file.type)) {
        alert("Это не картинка. Выберите файл JPG, PNG или WebP.");
        return;
    }
    const reader = new FileReader();
    reader.onload = function() {
        const img = new Image();
        img.onload = function() {
            const scale = Math.min(1, 360 / Math.max(img.width, img.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            done(canvas.toDataURL("image/jpeg", 0.82));
        };
        img.onerror = function() {
            alert("Не получилось открыть эту картинку.");
        };
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
}


document.getElementById("frontImageButton").onclick = function() {
    document.getElementById("frontImageInput").click();
};

document.getElementById("frontImageInput").addEventListener("change", function() {
    const input = document.getElementById("frontImageInput");
    const file = input.files[0];
    input.value = "";
    if (!file) {
        return;
    }
    shrinkPicture(file, function(url) {
        editFrontImage = url;
        refreshImagePreviews();
    });
});

document.getElementById("frontImageClear").onclick = function() {
    editFrontImage = "";
    refreshImagePreviews();
};

document.getElementById("imageLinkButton").onclick = usePictureLink;

document.getElementById("imageLinkInput").addEventListener("keydown", function(event) {
    if (event.key === "Enter") {
        event.preventDefault();
        usePictureLink();
    }
});

// Вставили ссылку из буфера: сразу проверяем, без лишнего нажатия
document.getElementById("imageLinkInput").addEventListener("paste", function() {
    setTimeout(usePictureLink, 0);
});

document.getElementById("kindWordButton").onclick = function() {
    setCardKind("word");
};

document.getElementById("kindPictureButton").onclick = function() {
    setCardKind("picture");
};

document.getElementById("kindListButton").onclick = function() {
    if (editingCardId !== null) {
        resetCardForm();
    }
    setCardKind("list");
    document.getElementById("listInput").focus();
};

document.getElementById("listInput").addEventListener("input", showListCount);


// ---------- Чем пользуется игра (game.js) ----------

window.cardDecks = function() { return decks; };
window.cardPicture = cleanImage;
window.cardMemory = memoryOf;
window.cardRate = function(card, grade) {
    rateMemory(card, grade);
    saveDecks();
};

// Игра что-то поменяла: колоды показывают новое
window.addEventListener("cardschange", function() {
    renderReadyDecks();
    renderDecks();
});


// ---------- Три части раздела: игра, колоды, тесты ----------

window.cardsPart = function(name) {
    [["game", "gameMain", "modeGame"], ["cards", "cardsMain", "modeCards"], ["tests", "testsMain", "modeTests"]].forEach(function(part) {
        const on = part[0] === name;
        document.getElementById(part[1]).hidden = !on;
        document.getElementById(part[2]).classList.toggle("is-active", on);
        document.getElementById(part[2]).setAttribute("aria-selected", String(on));
    });
    if (name === "tests" && window.showTests) {
        window.showTests();
    }
    return name === "game" ? window.roadGame.show() : undefined;
};

[["modeGame", "game", ""], ["modeCards", "cards", "#decks"], ["modeTests", "tests", "#tests"]].forEach(function(tab) {
    document.getElementById(tab[0]).addEventListener("click", function() {
        history.replaceState(null, "", location.pathname + location.search + tab[2]);
        window.smoothChange(function() { return window.cardsPart(tab[1]); });
    });
});


// Первый показ страницы
renderReadyDecks();
renderDecks();

/*
    С главной можно попасть сразу к делу:
    cards.html#play         — играть тем, что ждёт больше всего
    cards.html#play=номер   — играть этой колодой
    cards.html#study        — повторять колоду, где больше всего ждёт карточек
    cards.html#study=номер  — повторять эту колоду
    cards.html#deck=номер   — открыть эту колоду
    cards.html#decks        — все колоды
    cards.html#tests        — тесты
*/
(function openFromAddress() {
    const play = /^#play(?:=(.+))?$/.exec(location.hash);
    const match = /^#(study|deck)(?:=(.+))?$/.exec(location.hash);
    window.cardsPart(location.hash === "#tests" ? "tests" : match || location.hash === "#decks" ? "cards" : "game");
    if (play) {
        history.replaceState(null, "", location.pathname + location.search);
        window.roadGame.play(play[1] ? decodeURIComponent(play[1]) : "");
        return;
    }
    if (!match) {
        return;
    }

    const id = match[2] ? decodeURIComponent(match[2]) : "";
    const deck = id
        ? decks.find(function(item) { return item.id === id; })
        : decks.slice().sort(function(a, b) { return countDue(b) - countDue(a); })[0];

    if (!deck) {
        return;
    }
    if (match[1] === "study" && countDue(deck) > 0) {
        startStudy(deck);
    } else {
        openDeck(deck);
    }
})();
