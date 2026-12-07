// @ts-check
// Минимальная точка входа Sentry SDK: только то, что использует приложение.
// Импорт по именам даёт tree-shaking: чанк в разы меньше, чем весь @sentry/browser.
export { init, captureException, captureMessage, addIntegration } from '@sentry/browser';
