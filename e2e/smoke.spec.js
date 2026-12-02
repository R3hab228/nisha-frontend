import { test, expect } from '@playwright/test';

test.describe('NISHA STORE — Production Smoke E2E', () => {
    test('loads catalog without CSP errors, Push errors, failed CDN requests, or NO SIGNAL images', async ({ page }) => {
        const cspErrors = [];
        const pushErrors = [];
        const failedCdnRequests = [];

        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                const text = msg.text();
                if (/content security policy|csp/i.test(text)) cspErrors.push(text);
                if (/Push error:/i.test(text)) pushErrors.push(text);
            }
        });

        page.on('requestfailed', (req) => {
            if (req.url().includes('cdn.nisha-store.shop')) {
                failedCdnRequests.push(`${req.url()} (${req.failure()?.errorText || 'failed'})`);
            }
        });

        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const cards = page.locator('#itemsGrid .item-card');
        await expect(cards.first()).toBeVisible({ timeout: 15000 });

        await page.evaluate(() => window.scrollBy(0, 1200));
        await page.waitForTimeout(1500);

        const cardCount = await cards.count();
        expect(cardCount).toBeGreaterThan(4);

        const noSignalCount = await page.locator('#itemsGrid .item-card >> text=NO SIGNAL').count();
        expect(noSignalCount).toBe(0);

        expect(cspErrors).toEqual([]);
        expect(pushErrors).toEqual([]);
        expect(failedCdnRequests).toEqual([]);
    });

    test('accepts rules modal if shown and adds item to cart', async ({ page }) => {
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const acceptRulesBtn = page.locator('#rulesModal.is-open [data-action="accept-rules"]');
        if (await acceptRulesBtn.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) {
            await acceptRulesBtn.click();
            await expect(page.locator('#rulesModal')).not.toHaveClass(/is-open/, { timeout: 5000 });
        }

        const closeTourBtn = page.locator('.driver-popover-close-btn');
        if (await closeTourBtn.waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false)) {
            await closeTourBtn.click();
            await expect(page.locator('.driver-popover')).toBeHidden({ timeout: 5000 });
        }

        const firstCard = page.locator('#itemsGrid .item-card:not(.skeleton-card)').first();
        await expect(firstCard).toBeVisible({ timeout: 15000 });

        const addBtn = firstCard.locator('[data-action="add-to-cart"]').first();
        await expect(addBtn).toBeVisible({ timeout: 5000 });
        await addBtn.click();

        await expect(page.locator('#cartCount')).toHaveText(/[1-9]/, { timeout: 5000 });
    });

    test('renders mobile catalog with CSS containment, flat layers, and 3+2 top-nav', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addInitScript(() => {
            localStorage.setItem('siteLang', 'en');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const cards = page.locator('#itemsGrid .item-card:not(.skeleton-card)');
        await expect(cards.first()).toBeVisible({ timeout: 15000 });

        const metrics = await page.evaluate(() => {
            const card = document.querySelector('#itemsGrid .item-card:not(.skeleton-card)');
            const slider = card?.querySelector('.card-slider-wrapper');
            const info = card?.querySelector('.item-info');
            const star = card?.querySelector('.fav-star');
            const unseen = document.querySelector('#itemsGrid .item-card.unseen-pulse');
            const navLinks = Array.from(document.querySelectorAll('.top-nav a')).map((a) => ({
                text: a.textContent?.trim(),
                top: Math.round(a.getBoundingClientRect().top),
            }));
            const rowTops = [...new Set(navLinks.map((n) => n.top))].sort((a, b) => a - b);
            const sliderRect = slider?.getBoundingClientRect();

            return {
                cardContain: card ? getComputedStyle(card).contain : null,
                sliderWidth: sliderRect ? Math.round(sliderRect.width) : 0,
                sliderHeight: sliderRect ? Math.round(sliderRect.height) : 0,
                infoTransform: info ? getComputedStyle(info).transform : null,
                starTransform: star ? getComputedStyle(star).transform : null,
                unseenAnim: unseen ? getComputedStyle(unseen).animationName : null,
                navRowsCount: rowTops.length,
                row1Count: navLinks.filter((n) => Math.abs(n.top - rowTops[0]) <= 4).length,
                row2Count: rowTops[1] !== undefined
                    ? navLinks.filter((n) => Math.abs(n.top - rowTops[1]) <= 4).length
                    : 0,
            };
        });

        expect(metrics.cardContain).toMatch(/^(content|strict)$|(?=.*layout)(?=.*style)(?=.*paint)/);
        expect(metrics.sliderWidth).toBeGreaterThan(140);
        expect(metrics.sliderHeight).toBe(160);
        expect(metrics.infoTransform).toBe('none');
        expect(metrics.starTransform).toBe('none');
        if (metrics.unseenAnim !== null) {
            expect(metrics.unseenAnim).toBe('none');
        }
        expect(metrics.navRowsCount).toBe(2);
        expect(metrics.row1Count).toBe(3);
        expect(metrics.row2Count).toBe(2);
    });

    test('critical funnel: active filter chips -> lazy product modal -> cart -> lazy Nova Poshta checkout', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'ua');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const firstCard = page.locator('#itemsGrid .item-card:not(.skeleton-card)').first();
        await expect(firstCard).toBeVisible({ timeout: 15000 });

        // 1. Active filter chips: enable "Only Sale" or search -> chip appears -> click removes it
        // Ввод показывает живую подсказку; фильтр каталога (и чип) применяется по Enter
        const searchInput = page.locator('#mainSearch');
        await searchInput.fill('nike');
        await searchInput.press('Enter');

        const searchChip = page.locator('#activeFiltersBar .filter-chip[data-filter-type="search"]');
        await expect(searchChip).toBeVisible({ timeout: 5000 });
        await expect(page.locator('#activeFiltersBar .filter-chip-reset')).toHaveCount(0);

        await searchChip.click();
        await expect(page.locator('#activeFiltersBar')).toBeHidden({ timeout: 5000 });
        await expect(searchInput).toHaveValue('');

        // 2. Open product modal (verifies lazy `app-product` chunk loads cleanly)
        const targetCard = page.locator('#itemsGrid .item-card:not(.skeleton-card):not(.sold-out):not(.reserved-item)').first();
        await expect(targetCard).toBeVisible({ timeout: 10000 });
        await targetCard.locator('.card-slider-wrapper').click();

        const productModal = page.locator('#productModal');
        await expect(productModal).toBeVisible({ timeout: 8000 });
        await expect(page.locator('#modalItemTitle')).not.toHaveText('', { timeout: 5000 });

        // 2b. Open PhotoSwipe zoom -> close with X -> product modal stays open
        const slideLink = page.locator('#sliderWrapper a.slide').first();
        if (await slideLink.isVisible({ timeout: 3000 }).then(() => true, () => false)) {
            await slideLink.click();
            const pswpCloseBtn = page.locator('.pswp__button--close');
            if (await pswpCloseBtn.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) {
                // PhotoSwipe игнорирует закрытие во время 200-мс анимации открытия — повторяем клик, пока галерея не закроется
                await expect(async () => {
                    if (await pswpCloseBtn.isVisible()) await pswpCloseBtn.click();
                    await expect(page.locator('.pswp')).toBeHidden({ timeout: 1000 });
                }).toPass({ timeout: 8000 });
                await page.waitForTimeout(300);
                await expect(productModal).toBeVisible();
            }
        }

        // 3. Add item to cart from modal -> open checkout (verifies lazy `app-checkout` chunk + Nova Poshta inputs)
        const modalAddBtn = page.locator('#modalCartBtn');
        await expect(modalAddBtn).toBeVisible({ timeout: 5000 });
        await modalAddBtn.click();
        await expect(page.locator('#cartCount')).toHaveText(/[1-9]/, { timeout: 5000 });

        // Close product modal and open checkout
        await page.keyboard.press('Escape');
        await expect(productModal).toBeHidden({ timeout: 5000 });

        await page.evaluate(() => window.openCheckoutModal && window.openCheckoutModal());
        const checkoutModal = page.locator('#checkoutModal');
        await expect(checkoutModal).toBeVisible({ timeout: 8000 });
        await expect(page.locator('#orderCity')).toBeVisible({ timeout: 5000 });
        await expect(page.locator('#orderBranch')).toBeVisible({ timeout: 5000 });
    });

    test('deep-link ?item=<id> opens target product modal directly', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'ua');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const targetCard = page.locator('#itemsGrid .item-card:not(.skeleton-card)').first();
        await expect(targetCard).toBeVisible({ timeout: 15000 });
        const itemId = await targetCard.getAttribute('data-id');
        expect(itemId).toBeTruthy();

        await page.goto(`/?item=${encodeURIComponent(itemId)}`, { waitUntil: 'domcontentloaded' });
        const productModal = page.locator('#productModal');
        await expect(productModal).toBeVisible({ timeout: 10000 });
        await expect(page.locator('#modalItemTitle')).not.toHaveText('', { timeout: 5000 });
    });

    test('orders modal lazy chunk loads cleanly and renders localized tracking UI', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'en');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        await expect(page.locator('#itemsGrid .item-card:not(.skeleton-card)').first()).toBeVisible({ timeout: 15000 });

        await page.evaluate(() => window.openOrdersModal && window.openOrdersModal());
        const ordersModal = page.locator('#ordersModal');
        await expect(ordersModal).toBeVisible({ timeout: 8000 });
        await expect(page.locator('#ordersSearchPhone')).toBeVisible({ timeout: 5000 });

        // Inject a synthetic shipped order with TTN and verify SVG truck tracker renders without overflow
        await page.evaluate(() => {
            if (typeof window.setOrdersData === 'function') {
                window.setOrdersData([
                    {
                        id: 'e2e12345-0000-0000-0000-000000000001',
                        status: 'Отправлен',
                        created_at: new Date().toISOString(),
                        tracking_number: '20483289403202',
                        total_sum: 2100,
                        items: [{ id: 'it-e2e-1', name: 'Archive Hoodie', size: 'L', price: 2100 }]
                    }
                ]);
                window.setCurrentOrderTab?.('shipped');
                window.updateOrderTabCounters?.();
                window.renderFilteredOrders?.();
            }
        });

        const tracker = ordersModal.locator('.np-tracker[data-np-tracker-ttn="20483289403202"]');
        await expect(tracker).toBeVisible({ timeout: 5000 });
        await expect(tracker.locator('.np-truck-svg')).toBeVisible();
        await expect(tracker.locator('.np-track-dot')).toHaveCount(4);
    });

    test('mobile product modal and inline bargain controls render without horizontal overflow', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'ua');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const availableCard = page.locator('#itemsGrid .item-card:not(.skeleton-card):not(.sold-out):not(.reserved-item)').first();
        await expect(availableCard).toBeVisible({ timeout: 15000 });
        await availableCard.locator('.card-slider-wrapper').click();

        const productModal = page.locator('#productModal');
        await expect(productModal).toBeVisible({ timeout: 8000 });

        const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflowPx).toBeLessThanOrEqual(2);
    });

    test('currency switcher updates visible catalog prices live and persists across reload', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'ua');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const firstPrice = page.locator('#itemsGrid .item-card:not(.skeleton-card) .item-price').first();
        await expect(firstPrice).toBeVisible({ timeout: 15000 });
        // Гривна в каталоге отображается как «грн» (раньше «₴») — принимаем оба формата
        await expect(firstPrice).toContainText(/₴|грн/);

        // Cycle UAH -> USD -> EUR via the public currency API and verify live DOM + cookie persistence
        await page.evaluate(() => window.cycleCurrency?.());
        await expect(firstPrice).toContainText('$', { timeout: 5000 });

        await page.evaluate(() => window.cycleCurrency?.());
        await expect(firstPrice).toContainText('€', { timeout: 5000 });

        const persistedState = await page.evaluate(() => ({
            ls: localStorage.getItem('nisha_currency'),
            cookie: document.cookie
        }));
        expect(persistedState.ls).toBe('EUR');
        expect(persistedState.cookie).toContain('nisha_currency=EUR');

        // Reload page and confirm EUR stays active without reverting to UAH
        await page.reload({ waitUntil: 'domcontentloaded' });
        const reloadedPrice = page.locator('#itemsGrid .item-card:not(.skeleton-card) .item-price').first();
        await expect(reloadedPrice).toBeVisible({ timeout: 15000 });
        await expect(reloadedPrice).toContainText('€', { timeout: 5000 });
    });

    test('smart filter URL restores query & sale filters on load and cleans URL on reset', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'ua');
        });
        await page.goto('/?q=nike&sale=1', { waitUntil: 'domcontentloaded' });

        await expect(page.locator('#mainSearch')).toHaveValue('nike', { timeout: 15000 });
        await expect(page.locator('#onlySaleCb')).toBeChecked({ timeout: 5000 });
        await expect(page.locator('#activeFiltersBar .filter-chip[data-filter-type="search"]')).toBeVisible({ timeout: 5000 });

        await page.evaluate(() => window.resetToMain?.());
        await expect(page.locator('#mainSearch')).toHaveValue('', { timeout: 5000 });
        await expect(page.locator('#onlySaleCb')).not.toBeChecked({ timeout: 5000 });
        await expect(page.locator('#activeFiltersBar')).toBeHidden({ timeout: 5000 });

        const finalSearch = await page.evaluate(() => window.location.search);
        expect(finalSearch).not.toContain('q=nike');
        expect(finalSearch).not.toContain('sale=1');
    });

    test('footer language Floating UI popover opens without overflow and switches language cleanly', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'ua');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        const footerTrigger = page.locator('#currentLangLabelFooter');
        await footerTrigger.scrollIntoViewIfNeeded();
        await expect(footerTrigger).toBeVisible({ timeout: 15000 });
        await footerTrigger.click();

        const langMenu = page.locator('#footerLangWrapper .footer-lang-menu');
        await expect(langMenu).toBeVisible({ timeout: 5000 });

        const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflowPx).toBeLessThanOrEqual(2);

        await langMenu.locator('a[data-lang="en"]').click();
        await expect(footerTrigger).toContainText('[EN]', { timeout: 5000 });
        const htmlLang = await page.evaluate(() => document.documentElement.lang);
        expect(htmlLang).toBe('en');
    });

    test('DROP_ITEM.EXE payout readout formats with commas and restores autosaved draft after reload', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('nisha_rules_accepted', 'true');
            localStorage.setItem('nisha_tour_completed', 'true');
            localStorage.setItem('nisha_lang', 'ua');
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });

        await page.waitForFunction(() => typeof window.openProposeModal === 'function', null, { timeout: 15000 });
        await page.evaluate(() => window.openProposeModal?.());

        const modal = page.locator('#proposeModal');
        await expect(modal).toBeVisible({ timeout: 8000 });

        await modal.locator('#propName').fill('Archive Carhartt Detroit Jacket');
        await modal.locator('#propPrice').fill('1580');

        const payoutHint = modal.locator('#propPayoutHint');
        await expect(payoutHint).toBeVisible({ timeout: 5000 });
        await expect(payoutHint).toContainText('1,454');
        await expect(payoutHint).toContainText('126');

        // Wait for debounced draft autosave to persist into localStorage
        await page.waitForFunction(
            () => Boolean(localStorage.getItem('nisha_drop_draft_v1')),
            null,
            { timeout: 5000 }
        );

        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => typeof window.openProposeModal === 'function', null, { timeout: 15000 });
        await page.evaluate(() => window.openProposeModal?.());

        await expect(modal).toBeVisible({ timeout: 8000 });
        await expect(modal.locator('#propName')).toHaveValue('Archive Carhartt Detroit Jacket', { timeout: 5000 });
        await expect(modal.locator('#propPrice')).toHaveValue('1580', { timeout: 5000 });
        await expect(modal.locator('#propPayoutHint')).toContainText('1,454', { timeout: 5000 });
    });
});
