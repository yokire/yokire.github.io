/*
    НОВОГОДНЕЕ ОФОРМЛЕНИЕ: гирлянда сверху и снег.

    Как выключить после праздников (любой способ):
    1. Здесь поменяйте true на false в строке HOLIDAY_ON ниже.
    2. Или удалите на страницах две строки подключения:
       <link rel="stylesheet" href="holiday.css">
       <script src="holiday.js" defer></script>
*/

const HOLIDAY_ON = true;

// Цвета лампочек: сам цвет и его свечение
const BULB_COLORS = [
    ["#ff4d5e", "rgba(255, 77, 94, 0.55)"],    // красный
    ["#ffd23f", "rgba(255, 210, 63, 0.55)"],   // жёлтый
    ["#3ddc84", "rgba(61, 220, 132, 0.55)"],   // зелёный
    ["#4da3ff", "rgba(77, 163, 255, 0.55)"],   // синий
    ["#c77dff", "rgba(199, 125, 255, 0.55)"]   // фиолетовый
];


/*
    Рисуем гирлянду. Провод провисает дугами между «крючками»,
    а лампочки висят в нижней точке каждой дуги.
    Ширина экрана бывает разной, поэтому считаем, сколько дуг поместится.
*/
function drawGarland(garland) {
    garland.innerHTML = "";

    const width = window.innerWidth;
    const isPhone = width <= 700;
    const spacing = isPhone ? 46 : 64;     // расстояние между лампочками
    const sag = isPhone ? 18 : 24;         // насколько провисает провод
    const count = Math.ceil(width / spacing) + 1;

    // Провод — путь SVG из дуг: M — начать в точке, Q — изогнутая линия
    let path = "M 0 4";

    for (let i = 0; i < count; i++) {
        const startX = i * spacing;
        const middleX = startX + spacing / 2;
        const endX = startX + spacing;

        path += " Q " + middleX + " " + (4 + sag * 2) + " " + endX + " 4";
    }

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "holiday-wire");

    const wire = document.createElementNS(svgNS, "path");
    wire.setAttribute("d", path);
    svg.appendChild(wire);
    garland.appendChild(svg);

    // Лампочки: по одной в нижней точке каждой дуги
    for (let i = 0; i < count; i++) {
        const bulb = document.createElement("span");
        const color = BULB_COLORS[i % BULB_COLORS.length];

        bulb.className = "holiday-bulb";
        bulb.style.left = (i * spacing + spacing / 2) + "px";
        bulb.style.top = (4 + sag) + "px";

        // Цвет передаём в CSS через переменные --bulb-color и --bulb-glow
        bulb.style.setProperty("--bulb-color", color[0]);
        bulb.style.setProperty("--bulb-glow", color[1]);

        // Лампочки мигают не одновременно, а по очереди
        bulb.style.animationDelay = (i % 4) * 0.4 + "s";

        garland.appendChild(bulb);
    }
}


// Снег: несколько десятков кружков разного размера падают с разной скоростью
function makeSnow() {
    const snow = document.createElement("div");
    snow.className = "holiday-snow";

    // На телефоне снежинок меньше, чтобы не мешали читать
    const flakes = window.innerWidth <= 700 ? 18 : 36;

    for (let i = 0; i < flakes; i++) {
        const flake = document.createElement("span");
        const size = 3 + Math.random() * 4;

        flake.className = "holiday-flake";
        flake.style.left = Math.random() * 100 + "vw";
        flake.style.width = size + "px";
        flake.style.height = size + "px";
        flake.style.opacity = 0.4 + Math.random() * 0.5;

        // Длительность падения и задержка случайные, чтобы снег шёл неровно
        flake.style.animationDuration = 8 + Math.random() * 10 + "s";
        flake.style.animationDelay = -Math.random() * 18 + "s";

        snow.appendChild(flake);
    }

    return snow;
}


function startHoliday() {
    if (!HOLIDAY_ON) {
        return;
    }

    const garland = document.createElement("div");
    garland.className = "holiday-garland";

    // aria-hidden: украшение не зачитывается программами для незрячих
    garland.setAttribute("aria-hidden", "true");

    const snow = makeSnow();
    snow.setAttribute("aria-hidden", "true");

    document.body.appendChild(snow);
    document.body.appendChild(garland);
    document.body.classList.add("holiday-on");

    drawGarland(garland);

    // Если окно поменяло ширину (повернули телефон), перерисовываем гирлянду
    let resizeTimer = null;

    window.addEventListener("resize", function() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function() {
            drawGarland(garland);
        }, 200);
    });
}


startHoliday();
