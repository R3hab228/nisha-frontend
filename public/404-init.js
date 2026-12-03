(function () {
    'use strict';
    var REDIRECT_SECONDS = 15;

    // «Адрес ошибки» в духе синего экрана: 0028:XXXXXXXX
    var hex = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()
        : Math.random().toString(16).substring(2, 10).toUpperCase();
    var addr = '0028:' + ('00000000' + hex).slice(-8);

    // Язык — как на сайте (public/early-init.js): выбранный пользователем, иначе язык браузера, по умолчанию UA
    var lang = 'ua';
    try {
        var stored = (window.localStorage && (localStorage.getItem('nisha_lang') || localStorage.getItem('i18nextLng'))) || '';
        if (!stored) {
            var nav = (navigator.language || navigator.userLanguage || '').toLowerCase();
            stored = nav.indexOf('ru') === 0 ? 'ru' : (nav.indexOf('en') === 0 ? 'en' : 'ua');
        }
        stored = String(stored).toLowerCase();
        lang = stored.indexOf('ru') === 0 ? 'ru' : (stored.indexOf('en') === 0 ? 'en' : 'ua');
    } catch (e) {}

    var COPY = {
        ua: {
            html: 'uk',
            lead404: 'Сталася фатальна помилка 404 за адресою {addr} у модулі NISHA_STORE(01). Запитану сторінку не знайдено.',
            leadOff: 'Сталася фатальна помилка NET_0000 за адресою {addr} у модулі NISHA_STORE(01).',
            path: 'АДРЕСА:',
            info404: 'Можливо, посилання застаріло або річ уже продано.',
            lost: 'ВТРАЧЕНО З’ЄДНАННЯ З САЙТОМ. ПЕРЕВІРТЕ ПІДКЛЮЧЕННЯ ДО ІНТЕРНЕТУ.',
            any: 'Натисніть будь-яку клавішу, щоб повернутися в каталог.',
            ctrl: 'Натисніть CTRL+ALT+DEL, щоб перезавантажити комп’ютер. Не треба, каталог уже чекає на вас.',
            count: 'Автоповернення через {n} с',
            wait: 'Чекаємо на мережу…',
            btn: 'До каталогу',
            snow: 'ХМ... ЗДАЄТЬСЯ, ЦЮ СТОРІНКУ ЗАМЕЛО СНІГОМ'
        },
        ru: {
            html: 'ru',
            lead404: 'Произошла фатальная ошибка 404 по адресу {addr} в модуле NISHA_STORE(01). Запрошенная страница не найдена.',
            leadOff: 'Произошла фатальная ошибка NET_0000 по адресу {addr} в модуле NISHA_STORE(01).',
            path: 'АДРЕС:',
            info404: 'Возможно, ссылка устарела или вещь уже продана.',
            lost: 'ПОТЕРЯНО СОЕДИНЕНИЕ С САЙТОМ. ПРОВЕРЬТЕ ПОДКЛЮЧЕНИЕ К ИНТЕРНЕТУ.',
            any: 'Нажмите любую клавишу, чтобы вернуться в каталог.',
            ctrl: 'Нажмите CTRL+ALT+DEL, чтобы перезапустить компьютер. Не надо, каталог уже ждёт вас.',
            count: 'Автовозврат через {n} с',
            wait: 'Ждём подключения к сети…',
            btn: 'В каталог',
            snow: 'ХМ... КАЖЕТСЯ, ЭТУ СТРАНИЦУ ЗАМЕЛО СНЕГОМ'
        },
        en: {
            html: 'en',
            lead404: 'A fatal exception 404 has occurred at {addr} in module NISHA_STORE(01). The requested page was not found.',
            leadOff: 'A fatal exception NET_0000 has occurred at {addr} in module NISHA_STORE(01).',
            path: 'ADDRESS:',
            info404: 'The link may be outdated, or the item has already been sold.',
            lost: 'CONNECTION TO THE SITE WAS LOST. PLEASE CHECK YOUR INTERNET CONNECTION.',
            any: 'Press any key to return to the catalog.',
            ctrl: 'Press CTRL+ALT+DEL to restart your computer. Please don’t, the catalog is waiting for you.',
            count: 'Returning automatically in {n} s',
            wait: 'Waiting for the network…',
            btn: 'To the catalog',
            snow: 'HMM... LOOKS LIKE THIS PAGE GOT SNOWED IN'
        }
    }[lang];

    var offline = typeof navigator !== 'undefined' && navigator.onLine === false;

    /** @param {string} id @param {string} text */
    function setText(id, text) {
        var el = document.getElementById(id);
        if (el) el.textContent = text;
    }

    try {
        document.documentElement.setAttribute('lang', COPY.html);
        // Вводная фраза: адрес ошибки — отдельный элемент, всё через textContent
        var lead = document.getElementById('bsod-lead');
        if (lead) {
            var tpl = offline ? COPY.leadOff : COPY.lead404;
            var parts = tpl.split('{addr}');
            var addrEl = document.createElement('span');
            addrEl.id = 'session-id';
            addrEl.textContent = addr;
            lead.textContent = parts[0];
            lead.appendChild(addrEl);
            lead.appendChild(document.createTextNode(parts[1] || ''));
        }
        setText('bsod-path-label', COPY.path);
        var path = '/';
        try { path = decodeURIComponent(location.pathname + location.search); } catch (e) { path = location.pathname; }
        setText('bsod-path', path.length > 120 ? path.slice(0, 117) + '...' : path);
        setText('lost-msg', offline ? COPY.lost : COPY.info404);
        setText('bsod-any', COPY.any);
        setText('bsod-ctrl', COPY.ctrl);
        setText('bsod-btn', COPY.btn);
        document.title = (offline ? 'NET_0000' : '404') + ' - NISHA.EXE';
    } catch (e) {}

    // Зимняя тема: растерянный снеговик над сообщением об ошибке (статичный при «уменьшении движения»)
    try {
        var m404 = new Date().getMonth();
        if ((m404 === 11 || m404 === 0 || m404 === 1) && window.localStorage && localStorage.getItem('nisha_theme') === 'winter') {
            document.documentElement.setAttribute('data-theme', 'winter');
            var meta = document.querySelector('meta[name="theme-color"]');
            if (meta) meta.setAttribute('content', '#1d1325');
            var box = document.querySelector('.bsod');
            if (box) {
                var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                var img = document.createElement('img');
                img.className = 'lost-snowman';
                img.alt = '';
                img.width = 96;
                img.height = 108;
                img.decoding = 'async';
                img.src = reduce ? '/themes/snowman-lost-still.svg' : '/themes/snowman-lost.svg';
                var note = document.createElement('div');
                note.className = 'lost-snowman-note';
                note.textContent = COPY.snow;
                box.insertBefore(note, box.firstChild);
                box.insertBefore(img, note);
            }
        }
    } catch (e) {}

    var gone = false;
    function goHome() {
        if (gone) return;
        gone = true;
        window.location.href = '/';
    }

    // «Нажмите любую клавишу» — кроме Tab/модификаторов (ими перемещаются по странице и жмут сочетания)
    document.addEventListener('keydown', function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'Tab' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta' || e.key === 'CapsLock') return;
        e.preventDefault();
        goHome();
    });

    // Отсчёт до автовозврата. Без сети возвращаться некуда — ждём подключения.
    var countEl = document.getElementById('bsod-count');
    var left = REDIRECT_SECONDS;
    var timer = null;
    function tick() {
        if (countEl) countEl.textContent = COPY.count.replace('{n}', String(left));
        if (left <= 0) {
            clearInterval(timer);
            goHome();
            return;
        }
        left -= 1;
    }
    function startCountdown() {
        if (timer) return;
        left = REDIRECT_SECONDS;
        tick();
        timer = setInterval(tick, 1000);
    }

    if (offline) {
        if (countEl) countEl.textContent = COPY.wait;
        // Сеть вернулась — короткий отсчёт и обратно в каталог
        window.addEventListener('online', function () {
            REDIRECT_SECONDS = 3;
            startCountdown();
        });
    } else {
        startCountdown();
    }
})();
