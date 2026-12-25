/*
    ПАМЯТЬ: КОГДА СЛОВО ПОРА ПОВТОРИТЬ

    Здесь стоит FSRS-7, открытая система интервального повторения.
    Та же семья алгоритмов работает в Anki. Формулы и числа взяты из
    библиотеки ts-fsrs 6.0.1 (© 2026 Open Spaced Repetition, лицензия MIT):
    https://github.com/open-spaced-repetition/ts-fsrs

    Как это работает:
    у каждого слова есть два следа в памяти. Быстрый гаснет за часы и дни,
    медленный держится неделями и месяцами. По ним в любой момент видно,
    с какой вероятностью слово ещё помнится. Повторять пора, когда она
    падает до 90%: раньше незачем, позже слово забудется.

    Память слова (mem):
        s — сила медленного следа, дней
        f — сила быстрого следа, дней
        d — трудность слова, от 1 до 10
        t — когда повторяли последний раз, мс

    Оценка: 1 — забыл, 2 — вспомнил с трудом, 3 — вспомнил, 4 — знал и так.

        SRS.review(mem, оценка, сейчас)  — новая память слова (mem = null у нового)
        SRS.recall(mem, сейчас)          — вероятность вспомнить, от 0 до 1
        SRS.due(mem)                     — когда повторить, мс
        SRS.fromOld(карточка)            — память для карточки со старым расписанием
*/

(function () {
    "use strict";

    const DAY = 24 * 60 * 60 * 1000;

    const TARGET = 0.9;        // повторяем, когда вероятность вспомнить падает до 90%
    const LONGEST = 365;       // дольше года слово не ждёт
    const MORNING = 4;         // новый день начинается в 4 часа утра

    // Числа, подобранные авторами FSRS-7 на миллионах повторений
    const W = [
        0.1104, 2.2395, 3.9221, 11.7841, 6.1686, 0.6457, 3.6807, 1.9795, 0, 1.3826, 0.7024, 0.5999,
        0.8146, 0.6398, 1, 1.3207, 0.6707, 3.8668, 0.4416, 0.0934, 1.8631, 0.6162, 1.0869, 0.1567,
        0.0801, 0.2421, 0.9464, 0.1433, 0.7145, 0, 0.5667, 0.3734, 0.5333, 0.3048
    ];
    const S_MIN = 0.0001;
    const S_MAX = 36500;

    function clamp(x, a, b) {
        return Math.min(Math.max(x, a), b);
    }

    function round8(x) {
        return Math.round(x * 1e8) / 1e8;
    }

    /* ---------- Кривая забывания ---------- */

    function shape(mem) {
        const s = clamp(mem.s, S_MIN, S_MAX);
        const f = clamp(mem.f, S_MIN, S_MAX);
        const d = clamp(mem.d, 1, 10);
        const fastFall = -clamp(W[23] * Math.pow(f, W[33] - 0.3), 0.01, 0.95);
        const slowFall = -clamp(W[24], 0.01, 0.95);
        return {
            fastFall: fastFall,
            fastPace: (Math.exp(Math.min(Math.log(W[25]) / fastFall, 60)) - 1) / f,
            slowFall: slowFall,
            slowPace: (Math.pow(W[26], 1 / slowFall) - 1) * Math.exp((d - 5) * (W[32] - 0.3)) / s,
            fastShare: W[27] * Math.pow(f, -W[29]),
            slowShare: W[28] * Math.pow(s, W[30]) * Math.exp((d - 5) * (W[31] - 0.5))
        };
    }

    function fastTrace(days, k) {
        return Math.pow(1 + k.fastPace * days, k.fastFall);
    }

    function chance(days, k) {
        const slow = Math.pow(1 + k.slowPace * days, k.slowFall);
        return (k.fastShare * fastTrace(days, k) + k.slowShare * slow) / (k.fastShare + k.slowShare) * 0.99998 + 0.00001;
    }

    function recall(mem, now) {
        return mem ? chance(Math.max(0, (now || Date.now()) - mem.t) / DAY, shape(mem)) : 0;
    }

    // Через сколько дней вероятность вспомнить упадёт до 90%
    function wait(mem) {
        const k = shape(mem);
        let low = 0;
        let high = 1;
        while (chance(high, k) > TARGET && high < S_MAX) {
            low = high;
            high *= 2;
        }
        for (let i = 0; i < 60; i++) {
            const mid = (low + high) / 2;
            if (chance(mid, k) > TARGET) {
                low = mid;
            } else {
                high = mid;
            }
        }
        return (low + high) / 2;
    }

    /* ---------- Что стало с памятью после ответа ---------- */

    function firstDifficulty(grade) {
        return W[4] - Math.exp(W[5] * (grade - 1)) + 1;
    }

    // Новая сила следа. from — где в W лежат числа этого следа
    function stronger(s, d, r, grade, from) {
        const kept = Math.min(s, W[from + 3] * (Math.pow(s + 1, W[from + 4]) - 1) * Math.exp((1 - r) * W[from + 5]));
        if (grade === 1) {
            return kept;
        }
        const grow = Math.exp(W[from] - 1.5) * (11 - d) * Math.pow(s, -W[from + 1]) *
            (Math.exp((1 - r) * W[from + 2]) - 1) *
            (grade === 2 ? W[from + 6] : 1) * (grade === 4 ? W[from + 7] : 1) + 1;
        return Math.max(kept, s * grow);
    }

    function review(mem, grade, now) {
        const at = now || Date.now();
        if (!mem) {
            const first = W[grade - 1];
            return { s: first, f: round8(first * 0.8), d: clamp(round8(firstDifficulty(grade)), 1, 10), t: at };
        }
        const days = Math.max(0, at - mem.t) / DAY;
        const k = shape(mem);
        const r = chance(days, k);
        const s = stronger(mem.s, mem.d, r, grade, 7);
        let f = stronger(mem.f, mem.d, fastTrace(days, k), grade, 15);
        if (grade === 1) {
            f = Math.min(f, s * 0.8);
        }
        const shift = -W[6] * (grade - 3) * (grade === 1 ? r + 0.1 : 1);
        const d = 0.01 * firstDifficulty(4) + 0.99 * (mem.d + (10 - mem.d) * shift / 9);
        return {
            s: clamp(round8(s), S_MIN, S_MAX),
            f: clamp(round8(f), S_MIN, S_MAX),
            d: clamp(round8(d), 1, 10),
            t: at
        };
    }

    /* ---------- Когда повторить ---------- */

    // Сутки и дольше считаем целыми днями: слово готово уже с утра
    function due(mem) {
        const days = Math.min(wait(mem), LONGEST);
        if (days < 0.9) {
            return mem.t + Math.max(days * DAY, 60 * 1000);
        }
        const day = new Date(mem.t - MORNING * 60 * 60 * 1000);
        day.setHours(MORNING, 0, 0, 0);
        day.setDate(day.getDate() + Math.max(1, Math.round(days)));
        return day.getTime();
    }

    /* ---------- Карточки со старым расписанием ---------- */

    // Раньше у карточки были только «через сколько дней» (interval) и «когда»
    // (due). Находим память, при которой слово ждало бы столько же дней
    function fromOld(card) {
        const reviews = Number(card.reviews) || 0;
        const pause = Number(card.interval) || 0;
        if (!reviews) {
            return null;
        }
        const last = Math.min(Date.now(), (Number(card.due) || Date.now()) - (pause ? pause * DAY : 60 * 1000));
        if (!pause) {
            return review(null, 1, last);
        }
        let mem = review(null, pause < 3 ? 2 : 3, 0 + 1);
        let time = 1;
        let before = null;
        while (wait(mem) < pause && time < 20 * 365 * DAY) {
            before = mem;
            time += wait(mem) * DAY;
            mem = review(mem, 3, time);
        }
        if (before) {
            // Нужная пауза между двумя шагами: берём память посередине
            const a = Math.log(wait(before));
            const part = clamp((Math.log(pause) - a) / (Math.log(wait(mem)) - a), 0, 1);
            const between = function (x, y) {
                return Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * part);
            };
            mem = { s: between(before.s, mem.s), f: between(before.f, mem.f), d: before.d + (mem.d - before.d) * part };
        }
        return { s: round8(mem.s), f: round8(mem.f), d: round8(mem.d), t: last };
    }

    window.SRS = {
        DAY: DAY,
        review: review,
        recall: recall,
        wait: wait,
        due: due,
        fromOld: fromOld
    };
})();
