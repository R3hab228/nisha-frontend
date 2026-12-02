// Страница 404: зимняя тема применяется ДО первой отрисовки (без мигания классического терминала).
(function () {
    try {
        // Зима — сезонная тема (1 декабря — конец февраля), как isWinterSeason() в js/core/theme.js
        var month = new Date().getMonth();
        if ((month === 11 || month === 0 || month === 1) && window.localStorage && localStorage.getItem('nisha_theme') === 'winter') {
            document.documentElement.setAttribute('data-theme', 'winter');
            var h = new Date().getHours();
            if (h >= 18 || h < 6) document.documentElement.classList.add('winter-night');
        }
    } catch (e) {}
})();
