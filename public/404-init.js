(function () {
    'use strict';
    var fakeId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()
        : Math.random().toString(36).substring(2, 10).toUpperCase();
    var el = document.getElementById('session-id');
    if (el) el.textContent = fakeId + '-' + Date.now();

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
        ua: { lost: 'ВТРАЧЕНО З’ЄДНАННЯ З САЙТОМ. ПЕРЕВІРТЕ ПІДКЛЮЧЕННЯ ДО ІНТЕРНЕТУ.', snow: 'ХМ... ЗДАЄТЬСЯ, ЦЮ СТОРІНКУ ЗАМЕЛО СНІГОМ', html: 'uk' },
        ru: { lost: 'ПОТЕРЯНО СОЕДИНЕНИЕ С САЙТОМ. ПРОВЕРЬТЕ ПОДКЛЮЧЕНИЕ К ИНТЕРНЕТУ.', snow: 'ХМ... КАЖЕТСЯ, ЭТУ СТРАНИЦУ ЗАМЕЛО СНЕГОМ', html: 'ru' },
        en: { lost: 'CONNECTION TO THE SITE WAS LOST. PLEASE CHECK YOUR INTERNET CONNECTION.', snow: 'HMM... LOOKS LIKE THIS PAGE GOT SNOWED IN', html: 'en' }
    }[lang];

    try {
        document.documentElement.setAttribute('lang', COPY.html);
        var lost = document.getElementById('lost-msg');
        if (lost) lost.textContent = COPY.lost;
    } catch (e) {}

    // Зимняя тема: растерянный снеговик над сообщением об ошибке (статичный при «уменьшении движения»)
    try {
        var m404 = new Date().getMonth();
        if ((m404 === 11 || m404 === 0 || m404 === 1) && window.localStorage && localStorage.getItem('nisha_theme') === 'winter') {
            document.documentElement.setAttribute('data-theme', 'winter');
            var box = document.querySelector('.terminal-box');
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

    setTimeout(function () {
        window.location.href = '/';
    }, 15000);
})();
