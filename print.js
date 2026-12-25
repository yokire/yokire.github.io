/*
    ПЕЧАТЬ ГРАВЮР

    Настоящую гравюру печатали по частям: сначала чёрные линии, потом
    по одной краске, каждая со своей доски. Здесь так же. Каждую точку
    картинки мы относим к одной из шести красок (inks в road.js), и любую
    краску можно положить на бумагу отдельно, а выцветшую показать бледной.

    Считает видеокарта (WebGL), поэтому печать идёт плавно. Холст для неё
    один на всю страницу, готовая картинка копируется туда, где нужна.

        Prints.paint(canvas, номер, краски)       — показать как есть
        Prints.press(canvas, номер, было, стало)  — напечатать на глазах

    краски — шесть чисел от 0 (не напечатана) до 1 (свежая).
*/

window.Prints = (function () {
    "use strict";

    const LINE = [0.12, 0, 0.02];         // чёрные линии
    const PAPER = [0.918, -0.09, 0.05];   // чистая бумага

    const VERTEX = `
        attribute vec2 point;
        varying vec2 spot;
        void main() {
            spot = vec2(point.x * 0.5 + 0.5, 0.5 - point.y * 0.5);
            gl_Position = vec4(point, 0.0, 1.0);
        }`;

    const FRAGMENT = `
        precision highp float;
        varying vec2 spot;
        uniform sampler2D picture;
        uniform vec4 crop;        // какая часть картинки видна
        uniform vec2 near;        // шаг до соседних точек картинки
        uniform vec3 ink[8];      // линии, шесть красок, бумага
        uniform float level[8];   // насколько краска свежая
        uniform float press[8];   // насколько она уже напечатана

        float hash(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
        }
        float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                       mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        vec3 kindOf(vec3 c) {
            float light = dot(c, vec3(0.3, 0.59, 0.11));
            return vec3(light, (c.b - light) * 1.5, (c.r - light) * 1.7);
        }

        float grain;
        float wave;

        // Сколько краски этого цвета уже лежит на бумаге
        float laid(vec3 c) {
            vec3 kind = kindOf(c);
            float sum = 0.00001;
            float got = 0.0;
            for (int k = 0; k < 8; k++) {
                vec3 far = kind - ink[k];
                float own = exp(-dot(far, far) * 120.0);
                float here = smoothstep(wave - 0.09, wave + 0.09, press[k] * 1.24 - 0.12);
                float fresh = clamp(level[k] + (grain - 0.5) * level[k] * (1.0 - level[k]) * 1.6, 0.0, 1.0);
                sum += own;
                got += own * here * fresh;
            }
            return sum > 0.00002 ? got / sum : 1.0;
        }

        void main() {
            vec2 at = crop.xy + spot * crop.zw;
            vec3 color = texture2D(picture, at).rgb;

            // Краска ложится волной слева направо, край неровный, как от руки
            grain = noise(spot * vec2(150.0, 100.0)) * 0.55 + noise(spot * vec2(410.0, 270.0)) * 0.45;
            wave = spot.x * 0.62 + spot.y * 0.16 + noise(spot * vec2(7.0, 5.0)) * 0.22;
            vec3 sheet = vec3(0.973, 0.941, 0.871) - 0.03 * noise(spot * vec2(260.0, 40.0)) - 0.015 * grain;

            // Самая светлая точка рядом: каким цвет был бы без тонкой линии
            vec3 bare = color;
            float light = dot(color, vec3(0.3, 0.59, 0.11));
            float most = light;
            for (int i = 0; i < 8; i++) {
                float turn = float(i) * 0.7854;
                vec3 c = texture2D(picture, at + vec2(cos(turn), sin(turn)) * near).rgb;
                float l = dot(c, vec3(0.3, 0.59, 0.11));
                if (l > most) {
                    most = l;
                    bare = c;
                }
            }

            // Линия лежит поверх, даже когда краски под ней ещё нет
            float line = clamp((most - light - 0.03) / max(most - 0.16, 0.12), 0.0, 1.0);
            vec3 before = mix(mix(sheet, bare, laid(bare)), vec3(0.17, 0.145, 0.14), line);
            gl_FragColor = vec4(mix(before, color, laid(color)), 1.0);
        }`;

    let board = null;       // общий холст видеокарты
    let gl = null;
    let place = {};         // адреса переменных в программе видеокарты
    let failed = false;
    const loaded = {};      // картинки, которые скачиваем или скачали
    const ready = {};       // какие из них уже здесь
    let textures = [];      // картинки, которые уже в видеокарте

    function build(kind, text) {
        const s = gl.createShader(kind);
        gl.shaderSource(s, text);
        gl.compileShader(s);
        return s;
    }

    function start() {
        if (gl || failed) {
            return !!gl;
        }
        board = document.createElement("canvas");
        gl = board.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: true });
        if (!gl) {
            failed = true;
            return false;
        }
        const program = gl.createProgram();
        gl.attachShader(program, build(gl.VERTEX_SHADER, VERTEX));
        gl.attachShader(program, build(gl.FRAGMENT_SHADER, FRAGMENT));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl = null;
            failed = true;
            return false;
        }
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const point = gl.getAttribLocation(program, "point");
        gl.enableVertexAttribArray(point);
        gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
        ["crop", "near", "ink", "level", "press"].forEach(function (name) {
            place[name] = gl.getUniformLocation(program, name);
        });
        textures = [];
        board.addEventListener("webglcontextlost", function (event) {
            event.preventDefault();
            gl = null;
        });
        return true;
    }

    // Видеокарта помнит несколько последних картинок, остальные забывает
    function use(image) {
        const known = textures.find(function (t) { return t.image === image; });
        if (known) {
            gl.bindTexture(gl.TEXTURE_2D, known.texture);
            textures = textures.filter(function (t) { return t !== known; }).concat(known);
            return;
        }
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        textures.push({ image: image, texture: texture });
        if (textures.length > 6) {
            gl.deleteTexture(textures.shift().texture);
        }
    }

    // Цвет краски в тех же числах, в которых сравнивает видеокарта
    function kindOf(hex) {
        const r = parseInt(hex.slice(0, 2), 16) / 255;
        const g = parseInt(hex.slice(2, 4), 16) / 255;
        const b = parseInt(hex.slice(4, 6), 16) / 255;
        const light = r * 0.3 + g * 0.59 + b * 0.11;
        return [light, (b - light) * 1.5, (r - light) * 1.7];
    }

    function two(n) {
        return (n < 10 ? "0" : "") + n;
    }

    function load(src) {
        if (!loaded[src]) {
            loaded[src] = new Promise(function (done, fail) {
                const image = new Image();
                image.onload = function () {
                    ready[src] = true;
                    done(image);
                };
                image.onerror = function () {
                    delete loaded[src];
                    fail(new Error(src));
                };
                image.src = src;
            });
        }
        return loaded[src];
    }

    // Для маленького холста хватает маленькой картинки
    function source(canvas, n) {
        return "art/road/" + two(n) + (canvas.width > 560 ? "" : "-s") + ".webp";
    }

    /* ---------- Один отпечаток ---------- */

    function draw(canvas, image, n, level, press) {
        const w = canvas.width;
        const h = canvas.height;
        const ctx = canvas.getContext("2d");
        // Картинка заполняет холст целиком, лишнее по краям не видно
        const share = Math.min(image.naturalWidth / w, image.naturalHeight / h);
        const cw = w * share / image.naturalWidth;
        const ch = h * share / image.naturalHeight;

        if (!start()) {
            // Без видеокарты: бледнее, если красок мало
            const strong = level.reduce(function (s, v, i) { return s + v * press[i]; }, 0) / 6;
            ctx.fillStyle = "#f8f0de";
            ctx.fillRect(0, 0, w, h);
            ctx.globalAlpha = 0.25 + strong * 0.75;
            ctx.filter = "saturate(" + strong.toFixed(2) + ")";
            ctx.drawImage(image, (1 - cw) / 2 * image.naturalWidth, (1 - ch) / 2 * image.naturalHeight,
                cw * image.naturalWidth, ch * image.naturalHeight, 0, 0, w, h);
            ctx.globalAlpha = 1;
            ctx.filter = "none";
            return;
        }
        if (board.width < w || board.height < h) {
            board.width = Math.max(board.width, w);
            board.height = Math.max(board.height, h);
        }
        gl.viewport(0, board.height - h, w, h);
        use(image);
        const inks = window.ROAD.stations[n].inks.split(" ").map(kindOf);
        gl.uniform4f(place.crop, (1 - cw) / 2, (1 - ch) / 2, cw, ch);
        const step = 2.3 / Math.min(image.naturalWidth, w * 1.15);
        gl.uniform2f(place.near, step, step * image.naturalWidth / image.naturalHeight);
        gl.uniform3fv(place.ink, new Float32Array([].concat(LINE, inks[0], inks[1], inks[2], inks[3], inks[4], inks[5], PAPER)));
        gl.uniform1fv(place.level, new Float32Array([1].concat(level, 1)));
        gl.uniform1fv(place.press, new Float32Array([1].concat(press, 1)));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        ctx.drawImage(board, 0, 0, w, h, 0, 0, w, h);
    }

    const FULL = [1, 1, 1, 1, 1, 1];

    // Какой рисунок просили последним: пока картинка грузилась, могли попросить другой
    let count = 0;
    const last = new WeakMap();

    function paint(canvas, n, level) {
        const ticket = ++count;
        last.set(canvas, ticket);
        const show = function (image) {
            if (last.get(canvas) === ticket) {
                draw(canvas, image, n, level, FULL);
            }
        };
        const src = source(canvas, n);
        const whole = load(src).then(show);
        if (ready[src]) {
            return whole;
        }
        // Большая ещё грузится: сначала покажем маленькую, она лёгкая
        const quick = load("art/road/" + two(n) + "-s.webp").then(function (image) {
            if (!ready[src]) {
                show(image);
            }
        });
        whole.catch(function () {});
        return Promise.race([whole, quick]).catch(function () {});
    }

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Новые краски ложатся по одной, выцветшие наливаются цветом
    function press(canvas, n, before, after, options) {
        const each = options && options.each || 900;
        const gap = options && options.gap || 260;
        if (calm.matches) {
            return paint(canvas, n, after);
        }
        const ticket = ++count;
        last.set(canvas, ticket);
        const fresh = after.map(function (v, i) { return before[i] <= 0 && v > 0; });
        let order = 0;
        const from = after.map(function (v, i) { return Math.abs(v - before[i]) > 0.004 ? order++ * gap : 0; });
        const total = Math.max(0, order - 1) * gap + each;

        return load(source(canvas, n)).then(function (image) {
            return new Promise(function (done) {
                const begin = performance.now();
                function frame(now) {
                    if (last.get(canvas) !== ticket) {
                        done();
                        return;
                    }
                    const time = Math.max(0, now - begin);
                    const level = [];
                    const laid = [];
                    after.forEach(function (v, i) {
                        const part = Math.min(1, Math.max(0, (time - from[i]) / each));
                        const soft = 1 - Math.pow(1 - part, 2.2);
                        level.push(fresh[i] ? v : before[i] + (v - before[i]) * soft);
                        laid.push(fresh[i] ? soft : 1);
                    });
                    draw(canvas, image, n, level, laid);
                    if (time < total) {
                        requestAnimationFrame(frame);
                    } else {
                        done();
                    }
                }
                requestAnimationFrame(frame);
            });
        }).catch(function () {});
    }

    return {
        paint: paint,
        press: press,
        load: function (n, small) { return load("art/road/" + two(n) + (small ? "-s" : "") + ".webp").catch(function () {}); },
        two: two
    };
})();
