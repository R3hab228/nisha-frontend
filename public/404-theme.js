// Страница 404: зимняя тема применяется ДО первой отрисовки (без мигания классического терминала).
(function () {
    try {
        if (window.localStorage && localStorage.getItem('nisha_theme') === 'winter') {
            document.documentElement.setAttribute('data-theme', 'winter');
            var h = new Date().getHours();
            if (h >= 18 || h < 6) document.documentElement.classList.add('winter-night');
        }
    } catch (e) {}
})();
