(function () {
    'use strict';
    var fakeId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()
        : Math.random().toString(36).substring(2, 10).toUpperCase();
    var el = document.getElementById('session-id');
    if (el) el.textContent = fakeId + '-' + Date.now();

    // Зимняя тема: растерянный снеговик над сообщением об ошибке (статичный при «уменьшении движения»)
    try {
        if (window.localStorage && localStorage.getItem('nisha_theme') === 'winter') {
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
                var lang = String(localStorage.getItem('nisha_lang') || localStorage.getItem('i18nextLng') || 'ua').toLowerCase();
                var note = document.createElement('div');
                note.className = 'lost-snowman-note';
                note.textContent = lang.indexOf('ru') === 0 ? 'ХМ... КАЖЕТСЯ, ЭТУ СТРАНИЦУ ЗАМЕЛО СНЕГОМ'
                    : (lang.indexOf('en') === 0 ? 'HMM... LOOKS LIKE THIS PAGE GOT SNOWED IN' : 'ХМ... ЗДАЄТЬСЯ, ЦЮ СТОРІНКУ ЗАМЕЛО СНІГОМ');
                box.insertBefore(note, box.firstChild);
                box.insertBefore(img, note);
            }
        }
    } catch (e) {}

    setTimeout(function () {
        window.location.href = '/';
    }, 15000);
})();
