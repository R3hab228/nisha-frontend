// Скриншот-тесты ключевых экранов в стиле Win95.
// Сеть замокана (e2e/visual/visual-helpers.js), поэтому снимки не зависят от товаров в базе.
// Если вёрстка поменялась намеренно, обновите снимки: npm run test:visual:docker -- --update-snapshots
// Подробности в e2e/visual/README.md.
import { test, expect } from '@playwright/test';
import { openCatalog, prepareVisualPage, settle } from './visual-helpers.js';

/**
 * Открывает карточку товара из сетки и ждёт, пока модалка отрисуется с фото.
 * @param {import('@playwright/test').Page} page
 * @param {string} itemId
 */
async function openProduct(page, itemId) {
    await page.locator(`#itemsGrid .item-card[data-id="${itemId}"] .card-slider-wrapper`).click();
    const modal = page.locator('#productModal');
    await expect(modal).toBeVisible({ timeout: 8000 });
    await expect(page.locator('#modalItemTitle')).not.toHaveText('', { timeout: 5000 });
    await settle(page);
    return modal;
}

/**
 * Кладёт товары в корзину кнопками на карточках (так же, как это делает покупатель).
 * @param {import('@playwright/test').Page} page
 * @param {string[]} itemIds
 */
async function addToCart(page, itemIds) {
    for (const [index, itemId] of itemIds.entries()) {
        // Сайт игнорирует повторное действие с корзиной чаще раза в 350 мс (защита от двойного тапа).
        if (index > 0) await page.waitForTimeout(400);
        await page.locator(`#itemsGrid .item-card[data-id="${itemId}"] [data-action="add-to-cart"]`).click();
        await expect(page.locator('#cartCount')).toHaveText(String(index + 1), { timeout: 5000 });
    }
}

test.describe('Visual: Win95 UI', () => {
    test.beforeEach(async ({ page }) => {
        await prepareVisualPage(page);
    });

    test('главная: шапка, фильтры и каталог', async ({ page }) => {
        await openCatalog(page);
        await expect(page).toHaveScreenshot('catalog.png', { fullPage: true });
    });

    test('каталог: фильтр «только со скидкой» и чип активного фильтра', async ({ page }) => {
        await openCatalog(page, '/?sale=1', 1);
        await expect(page.locator('#activeFiltersBar')).toBeVisible();
        await settle(page);
        await expect(page).toHaveScreenshot('catalog-sale-filter.png');
    });

    test('каталог: пустой результат поиска', async ({ page }) => {
        await openCatalog(page);
        const search = page.locator('#mainSearch');
        await search.fill('zzzz-нет-такой-вещи');
        await search.press('Enter');
        await expect(page.locator('#itemsGrid .item-card:not(.skeleton-card)')).toHaveCount(0, { timeout: 5000 });
        await search.blur();
        await settle(page);
        await expect(page).toHaveScreenshot('catalog-empty-search.png');
    });

    test('карточка товара', async ({ page }) => {
        await openCatalog(page);
        const modal = await openProduct(page, 'visual-0002');
        await expect(modal).toHaveScreenshot('product-modal.png');
    });

    test('корзина с двумя вещами', async ({ page }) => {
        await openCatalog(page);
        await addToCart(page, ['visual-0001', 'visual-0002']);
        await page.locator('#cartInfoWrapper').click();
        const dropdown = page.locator('#cartDropdown');
        await expect(dropdown).toBeVisible({ timeout: 5000 });
        await expect(dropdown.locator('#cartDropdownList')).toContainText('Vintage Carpenter Pants');
        await settle(page);
        await expect(dropdown).toHaveScreenshot('cart-dropdown.png');
    });

    test('оформление заказа: форма Новой Почты', async ({ page }) => {
        await openCatalog(page);
        await addToCart(page, ['visual-0003']);
        await page.evaluate(() => /** @type {any} */ (window).openCheckoutModal?.());
        const checkout = page.locator('#checkoutModal');
        await expect(checkout).toBeVisible({ timeout: 8000 });
        await expect(page.locator('#orderCity')).toBeVisible({ timeout: 5000 });
        await settle(page);
        await expect(checkout).toHaveScreenshot('checkout-modal.png');
    });
});
