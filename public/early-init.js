(function () {
    try {
        if (typeof window !== 'undefined' && !window._META) {
            window._META = typeof Proxy === 'function' ? new Proxy({}, { get: function (o, p) { return o[p]; } }) : {};
        }
    } catch (e) {}
    try {
        if (typeof window !== 'undefined' && typeof window.ethereum === 'undefined') {
            const ethTarget = {};
            window.ethereum = typeof Proxy === 'function' ? new Proxy(ethTarget, {
                get: (t, p) => t[p],
                set: (t, p, v) => { t[p] = v; return true; }
            }) : ethTarget;
        }
    } catch (e) {}
    try {
        if (typeof window !== 'undefined') {
            window.plausible = window.plausible || function () { (window.plausible.q = window.plausible.q || []).push(arguments); };
            window.plausible.init = window.plausible.init || function (i) { window.plausible.o = i || {}; };
            if (!window.plausible.o) window.plausible.init();
        }
    } catch (e) {}
    try {
        const isStandalone = (window.matchMedia && (
            window.matchMedia('(display-mode: standalone)').matches ||
            window.matchMedia('(display-mode: fullscreen)').matches ||
            window.matchMedia('(display-mode: minimal-ui)').matches
        )) || (typeof navigator !== 'undefined' && navigator.standalone === true) ||
            (document.referrer && document.referrer.includes('android-app://'));
        if (isStandalone && document.documentElement) {
            document.documentElement.classList.add('pwa-standalone');
        }
    } catch (e) {}
    try {
        // Тема оформления: применяем ДО первой отрисовки, чтобы не мигала классическая тема.
        // blocking="render" — Chromium/Android ждут CSS зимы перед первым кадром; базовые цвета уже в основном CSS.
        // Зима — сезонная тема (1 декабря — конец февраля), как isWinterSeason() в js/core/theme.js
        var themeMonth = new Date().getMonth();
        var winterSeason = themeMonth === 11 || themeMonth === 0 || themeMonth === 1;
        if (winterSeason && window.localStorage && localStorage.getItem('nisha_theme') === 'winter' && document.documentElement) {
            document.documentElement.setAttribute('data-theme', 'winter');
            const themeLink = document.createElement('link');
            themeLink.id = 'nishaThemeStylesheet';
            themeLink.rel = 'stylesheet';
            themeLink.setAttribute('blocking', 'render');
            themeLink.href = '/themes/winter.css?v=15'; // версия — та же, что в js/core/theme.js (THEME_META.winter)
            document.head.appendChild(themeLink);
            const themeMeta = document.querySelector('meta[name="theme-color"]');
            if (themeMeta) themeMeta.setAttribute('content', '#2a1b33');
            // Зимняя ночь (18:00–06:00): звёзды в шапке и снег погуще — сразу, без мигания
            const nightHour = new Date().getHours();
            if (nightHour >= 18 || nightHour < 6) document.documentElement.classList.add('winter-night');
        }
    } catch (e) {}
    try {
        let l = (window.localStorage && (localStorage.getItem('nisha_lang') || localStorage.getItem('i18nextLng'))) || '';
        if (!l) {
            const nav = (navigator.language || navigator.userLanguage || '').toLowerCase();
            l = nav.startsWith('ru') ? 'ru' : (nav.startsWith('en') ? 'en' : 'ua');
        }
        l = l.toLowerCase();
        if (l.startsWith('ru')) l = 'ru';
        else if (l.startsWith('en')) l = 'en';
        else l = 'ua';
        const link = document.createElement('link');
        link.rel = 'preload';
        link.as = 'fetch';
        link.href = `/locales/${l}.json`;
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
    } catch (e) {}
    try {
        const CHUNK_RELOAD_KEY = 'nisha_chunk_reload_at';
        const CHUNK_COUNT_KEY = 'nisha_chunk_reload_count';
        const MAX_AUTO_RECOVERIES = 2;
        let recoveryInFlight = false;

        const clearHtmlCaches = function () {
            try {
                if (typeof caches === 'undefined' || !caches || typeof caches.keys !== 'function') {
                    return Promise.resolve();
                }
                return Promise.race([
                    caches.keys().then(function (keys) {
                        return Promise.all(
                            keys
                                .filter(function (k) { return k.indexOf('nisha-cache-') === 0; })
                                .map(function (k) { return caches.delete(k); })
                        );
                    }),
                    new Promise(function (resolve) { setTimeout(resolve, 400); })
                ]).catch(function () {});
            } catch (e) {
                return Promise.resolve();
            }
        };

        const flushStaleServiceWorkers = function (forceUnregister) {
            try {
                if (typeof navigator === 'undefined' || !navigator.serviceWorker || typeof navigator.serviceWorker.getRegistrations !== 'function') {
                    return Promise.resolve();
                }
                return Promise.race([
                    navigator.serviceWorker.getRegistrations().then(function (regs) {
                        return Promise.all(regs.map(function (reg) {
                            if (forceUnregister) {
                                return reg.unregister().catch(function () {});
                            }
                            if (reg.waiting) {
                                try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {}
                                return Promise.resolve();
                            }
                            return typeof reg.update === 'function' ? reg.update().catch(function () {}) : Promise.resolve();
                        }));
                    }),
                    new Promise(function (resolve) { setTimeout(resolve, 500); })
                ]).catch(function () {});
            } catch (e) {
                return Promise.resolve();
            }
        };

        // Файлы /assets/ отдаются с «immutable на год» — и 404 тоже. Если браузер однажды поймал 404
        // (например, в момент выкладки), он держит эту ошибку в кэше и больше не спрашивает сервер.
        // Перед восстановлением перезапрашиваем файлы страницы мимо кэша: свежий ответ 200 заменяет
        // запомненную ошибку, и после перезагрузки всё грузится.
        const refreshAssetHttpCache = function () {
            try {
                if (typeof fetch !== 'function' || typeof document === 'undefined') return Promise.resolve();
                const urls = {};
                const add = function (raw) {
                    try {
                        if (!raw) return;
                        const u = new URL(raw, window.location.href);
                        if (u.origin === window.location.origin && /^\/assets\/[^?#]+\.(?:js|css)$/i.test(u.pathname)) urls[u.pathname] = true;
                    } catch (e) {}
                };
                const nodes = document.querySelectorAll('script[src], link[rel="modulepreload"][href], link[rel="stylesheet"][href]');
                for (let i = 0; i < nodes.length; i++) add(nodes[i].getAttribute('src') || nodes[i].getAttribute('href'));
                if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
                    performance.getEntriesByType('resource').forEach(function (e) {
                        if (e && typeof e.responseStatus === 'number' && e.responseStatus >= 400) add(e.name);
                    });
                }
                const list = Object.keys(urls).slice(0, 40);
                if (!list.length) return Promise.resolve();
                return Promise.race([
                    Promise.all(list.map(function (path) {
                        return fetch(path, { cache: 'reload', credentials: 'same-origin' }).then(function (r) {
                            // тело читаем, чтобы ответ целиком лёг в кэш вместо старой ошибки
                            return r && r.ok ? r.arrayBuffer().catch(function () {}) : null;
                        }).catch(function () {});
                    })),
                    new Promise(function (resolve) { setTimeout(resolve, 2500); })
                ]).catch(function () {});
            } catch (e) {
                return Promise.resolve();
            }
        };

        const navigateFreshUrl = function () {
            try {
                const freshUrl = new URL(window.location.href);
                freshUrl.searchParams.set('_sw_upd', String(Date.now()));
                if (typeof window.location.replace === 'function') {
                    window.location.replace(freshUrl.toString());
                    return;
                }
            } catch (e) {}
            window.location.reload();
        };

        // Окно «сайт обновился»: показывается, только если приложение не загрузилось после деплоя.
        // Полностью автономное (inline-стили): CSS-бандл в этот момент мог не загрузиться.
        // Вид как у окон сайта (Win95: полоса заголовка + светлая кнопка), отдельная палитра для зимней темы.
        const showManualRecoveryBanner = function () {
            try {
                if (window.__nishaAppBooted || !document.body || document.getElementById('nishaBootRecoveryBanner')) return;
                let lang = 'ua';
                try {
                    const raw = (localStorage.getItem('nisha_lang') || localStorage.getItem('i18nextLng') || 'ua').toLowerCase();
                    lang = raw.startsWith('ru') ? 'ru' : (raw.startsWith('en') ? 'en' : 'ua');
                } catch (e) {}
                const copy = {
                    ua: { title: '[ САЙТ ОНОВИВСЯ ]', text: 'Ми щойно випустили оновлення, і сторінка не встигла завантажитись. Оновіть її — кошик і обране збережуться.', btn: '[ ОНОВИТИ СТОРІНКУ ]', busy: '[ ЗАВАНТАЖЕННЯ... ]' },
                    ru: { title: '[ САЙТ ОБНОВИЛСЯ ]', text: 'Мы только что выпустили обновление, и страница не успела загрузиться. Обновите её — корзина и избранное сохранятся.', btn: '[ ОБНОВИТЬ СТРАНИЦУ ]', busy: '[ ЗАГРУЗКА... ]' },
                    en: { title: '[ SITE UPDATED ]', text: 'We just released an update and the page did not finish loading. Reload it — your cart and favorites are saved.', btn: '[ RELOAD PAGE ]', busy: '[ LOADING... ]' }
                }[lang];
                const winter = !!(document.documentElement && document.documentElement.getAttribute('data-theme') === 'winter');
                const t = winter ? {
                    header: 'linear-gradient(90deg, #3a2347 0%, #2a1b33 60%, #1d1325 100%)',
                    accent: '#2fd59a', text: '#c9c3d6', windowBg: '#0d0b12', border: '#545a63',
                    btnBg: '#f5ecdc', btnText: '#2b2118', btnLight: '#fffaf0', btnDark: '#8b7d66',
                    icon: '/themes/snowflake-loader-still.svg', caption: 'WINTER_UPDATE.EXE',
                    ctlBg: '#f5ecdc', ctlText: '#2b2118', ctlLight: '#fffaf0', ctlDark: '#5e5444', ctlShade: '#8b7d66'
                } : {
                    header: '#002244',
                    accent: '#00ff00', text: '#bbbbbb', windowBg: '#111111', border: '#555555',
                    btnBg: '#c0c0c0', btnText: '#000000', btnLight: '#eeeeee', btnDark: '#555555',
                    icon: '/win95_hourglass.svg', caption: 'SYSTEM_UPDATE.EXE',
                    ctlBg: '#c0c0c0', ctlText: '#000000', ctlLight: '#ffffff', ctlDark: '#404040', ctlShade: '#808080'
                };
                const mono = '"Courier New",Courier,monospace';

                const wrap = document.createElement('div');
                wrap.id = 'nishaBootRecoveryBanner';
                wrap.setAttribute('role', 'alertdialog');
                wrap.setAttribute('aria-modal', 'true');
                wrap.setAttribute('aria-labelledby', 'nishaBootRecoveryTitle');
                wrap.setAttribute('aria-describedby', 'nishaBootRecoveryText');
                wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.92);display:flex;align-items:center;justify-content:center;padding:max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom));font-family:' + mono + ';-webkit-text-size-adjust:100%;';

                const win = document.createElement('div');
                win.style.cssText = 'width:100%;max-width:380px;background:' + t.windowBg + ';border:2px outset ' + t.border + ';box-shadow:0 0 40px rgba(0,0,0,0.8);box-sizing:border-box;';

                const bar = document.createElement('div');
                bar.style.cssText = 'background:' + t.header + ';padding:10px 14px;border-bottom:2px inset ' + t.border + ';display:flex;align-items:center;justify-content:space-between;gap:10px;';
                const caption = document.createElement('span');
                caption.textContent = t.caption;
                caption.style.cssText = 'color:#ffffff;font-weight:700;font-size:13px;letter-spacing:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
                // Кнопки заголовка Win95 (свернуть / развернуть / закрыть) — как у окна «Ничего не найдено»:
                // выпуклые серые (зимой — сливочные) клавиши, значки нарисованы пикселями. Декоративные.
                const dots = document.createElement('span');
                dots.setAttribute('aria-hidden', 'true');
                dots.style.cssText = 'flex-shrink:0;display:flex;align-items:center;gap:2px;pointer-events:none;';
                const ctlGlyph = {
                    min: 'left:3px;top:7px;width:6px;height:2px;background:' + t.ctlText + ';',
                    max: 'left:2px;top:1px;width:9px;height:8px;box-sizing:border-box;border:1px solid ' + t.ctlText + ';border-top-width:2px;',
                    close: 'left:3px;top:2px;width:1px;height:1px;box-shadow:' + [
                        [0, 0], [1, 0], [6, 0], [7, 0], [1, 1], [2, 1], [5, 1], [6, 1], [2, 2], [3, 2], [4, 2], [5, 2],
                        [3, 3], [4, 3], [2, 4], [3, 4], [4, 4], [5, 4], [1, 5], [2, 5], [5, 5], [6, 5], [0, 6], [1, 6], [6, 6], [7, 6]
                    ].map(function (xy) { return xy[0] + 'px ' + xy[1] + 'px ' + t.ctlText; }).join(',') + ';'
                };
                ['min', 'max', 'close'].forEach(function (kind) {
                    const ctl = document.createElement('span');
                    ctl.style.cssText = 'position:relative;box-sizing:border-box;width:16px;height:14px;background:' + t.ctlBg
                        + ';border:1px solid;border-color:' + t.ctlLight + ' ' + t.ctlDark + ' ' + t.ctlDark + ' ' + t.ctlLight
                        + ';box-shadow:inset -1px -1px 0 ' + t.ctlShade + ';' + (kind === 'close' ? 'margin-left:2px;' : '');
                    const glyph = document.createElement('span');
                    glyph.style.cssText = 'position:absolute;' + ctlGlyph[kind];
                    ctl.appendChild(glyph);
                    dots.appendChild(ctl);
                });
                bar.appendChild(caption);
                bar.appendChild(dots);

                const body = document.createElement('div');
                body.style.cssText = 'padding:22px 20px 20px;text-align:center;';

                const icon = document.createElement('img');
                icon.src = t.icon;
                icon.alt = '';
                icon.width = 44;
                icon.height = 44;
                icon.setAttribute('aria-hidden', 'true');
                icon.style.cssText = 'display:block;width:44px;height:44px;margin:0 auto 14px;image-rendering:pixelated;';
                icon.onerror = function () { icon.style.display = 'none'; };

                const titleEl = document.createElement('div');
                titleEl.id = 'nishaBootRecoveryTitle';
                titleEl.textContent = copy.title;
                titleEl.style.cssText = 'color:' + t.accent + ';font-weight:700;font-size:15px;letter-spacing:1px;margin-bottom:10px;';

                const textEl = document.createElement('p');
                textEl.id = 'nishaBootRecoveryText';
                textEl.textContent = copy.text;
                textEl.style.cssText = 'font-family:Tahoma,Verdana,sans-serif;font-size:13px;line-height:1.55;margin:0 0 20px;color:' + t.text + ';';

                const btn = document.createElement('button');
                btn.type = 'button';
                btn.textContent = copy.btn;
                const btnBorder = function (pressed) {
                    btn.style.borderColor = pressed
                        ? t.btnDark + ' ' + t.btnLight + ' ' + t.btnLight + ' ' + t.btnDark
                        : t.btnLight + ' ' + t.btnDark + ' ' + t.btnDark + ' ' + t.btnLight;
                };
                btn.style.cssText = 'display:block;width:100%;min-height:46px;padding:12px 16px;background:' + t.btnBg + ';color:' + t.btnText + ';border:2px solid;border-radius:0;font-family:' + mono + ';font-size:14px;font-weight:700;letter-spacing:0.5px;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;';
                btnBorder(false);
                btn.addEventListener('pointerdown', function () { btnBorder(true); });
                btn.addEventListener('pointerup', function () { btnBorder(false); });
                btn.addEventListener('pointerleave', function () { btnBorder(false); });
                btn.addEventListener('click', function () {
                    btn.disabled = true;
                    btn.textContent = copy.busy;
                    btn.style.cursor = 'wait';
                    btn.style.opacity = '0.75';
                    try {
                        sessionStorage.removeItem(CHUNK_COUNT_KEY);
                        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
                    } catch (e) {}
                    Promise.all([clearHtmlCaches(), flushStaleServiceWorkers(true), refreshAssetHttpCache()]).then(navigateFreshUrl);
                });

                body.appendChild(icon);
                body.appendChild(titleEl);
                body.appendChild(textEl);
                body.appendChild(btn);
                win.appendChild(bar);
                win.appendChild(body);
                wrap.appendChild(win);
                document.body.appendChild(wrap);
            } catch (e) {}
        };

        const tryRecoverStaleChunk = function () {
            try {
                if (recoveryInFlight) return;
                if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
                const now = Date.now();
                const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
                let count = Number(sessionStorage.getItem(CHUNK_COUNT_KEY) || '0');
                // Reset attempt counter if previous recovery was over 45s ago
                if (last && (now - last) > 45000) {
                    count = 0;
                }
                if (count >= MAX_AUTO_RECOVERIES) {
                    showManualRecoveryBanner();
                    return;
                }
                if (last && (now - last) < 2500) return;

                recoveryInFlight = true;
                const nextCount = count + 1;
                sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
                sessionStorage.setItem(CHUNK_COUNT_KEY, String(nextCount));

                // On 2nd recovery attempt, force-unregister stale SW so fresh deploy HTML loads cleanly
                Promise.all([
                    clearHtmlCaches(),
                    flushStaleServiceWorkers(nextCount >= 2),
                    refreshAssetHttpCache()
                ]).then(navigateFreshUrl);
            } catch (e) {}
        };
        window.addEventListener('vite:preloadError', function (event) {
            if (event && typeof event.preventDefault === 'function') event.preventDefault();
            tryRecoverStaleChunk();
        });
        window.addEventListener('error', function (event) {
            const target = event && event.target;
            if (!target || target === window) return;
            const tag = target.tagName;
            const url = (tag === 'SCRIPT' ? target.src : (tag === 'LINK' ? target.href : '')) || '';
            if (!/\/assets\/[^?#]+\.(?:js|css)(?:[?#]|$)/i.test(url)) return;

            if (tag === 'LINK' && target.rel === 'stylesheet') {
                if (target.dataset && target.dataset.retried) {
                    tryRecoverStaleChunk();
                    return;
                }
                try {
                    if (target.dataset) target.dataset.retried = '1';
                    const cleanHref = url.split('?')[0];
                    if (typeof caches !== 'undefined' && caches && typeof caches.keys === 'function') {
                        caches.keys().then(function (keys) {
                            keys.forEach(function (k) {
                                caches.open(k).then(function (c) { c.delete(cleanHref); }).catch(function () {});
                            });
                        }).catch(function () {});
                    }
                    const fallbackLink = document.createElement('link');
                    fallbackLink.rel = 'stylesheet';
                    fallbackLink.href = cleanHref + '?cb=' + Date.now();
                    if (fallbackLink.dataset) fallbackLink.dataset.retried = '1';
                    fallbackLink.onerror = function () {
                        tryRecoverStaleChunk();
                    };
                    document.head.appendChild(fallbackLink);
                } catch (e) {
                    tryRecoverStaleChunk();
                }
                return;
            }

            tryRecoverStaleChunk();
        }, true);
        window.addEventListener('unhandledrejection', function (event) {
            const reason = event && event.reason;
            const msg = reason && (reason.message || String(reason));
            if (msg && /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(msg)) {
                tryRecoverStaleChunk();
            }
        });
        setTimeout(function () {
            if (!window.__nishaAppBooted && typeof navigator !== 'undefined' && navigator.onLine !== false) {
                tryRecoverStaleChunk();
            }
        }, 4500);
        setTimeout(function () {
            if (!window.__nishaAppBooted && typeof navigator !== 'undefined' && navigator.onLine !== false) {
                showManualRecoveryBanner();
            }
        }, 9000);
    } catch (e) {}
    try {
        const locHash = (window.location && window.location.hash) || '';
        const locSearch = (window.location && window.location.search) || '';
        if (/(?:^|[#&?])type=recovery(?:&|$)/i.test(locHash) || /(?:^|[&?])type=recovery(?:&|$)/i.test(locSearch)) {
            window.__NISHA_PASSWORD_RECOVERY_PENDING__ = true;
            try { sessionStorage.setItem('nisha_pw_recovery_pending', '1'); } catch (e) {}
        }
        if (locSearch && locSearch.includes('_sw_upd=') && window.history && typeof window.history.replaceState === 'function') {
            const cleanedUrl = new URL(window.location.href);
            cleanedUrl.searchParams.delete('_sw_upd');
            window.history.replaceState(null, '', cleanedUrl.pathname + cleanedUrl.search + cleanedUrl.hash);
        }
    } catch (e) {}
})();
