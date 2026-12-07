// @ts-check
// Sentry Session Replay: отдельный ленивый чанк (feature-sentry-replay).
// Грузится только после инициализации Sentry и только в проде, поэтому основной бандл не растёт.
// Настройки приватности лежат в sentry-replay-config.js (там же их проверяют тесты).
import { replayIntegration } from '@sentry/browser';
import { getReplayOptions } from './sentry-replay-config.js';

export function createReplayIntegration() {
    return replayIntegration(getReplayOptions());
}
