"""Один цикл опроса: курсор, догрузка страниц, сводка. Сеть и хранилище подставляются снаружи (тестируемо)."""
from __future__ import annotations

from typing import Callable

from .core import Notice, SignupEvent, plan_notices

PAGE = 20
MAX_PAGES = 5


class Poller:
    def __init__(self, fetch: Callable[[int | None], tuple[int, list[SignupEvent]]], load: Callable[[], int | None], save: Callable[[int], None]):
        self.fetch, self.load, self.save = fetch, load, save
        self.cursor: int | None = load()

    def poll_once(self) -> list[Notice]:
        if self.cursor is None:
            latest, _ = self.fetch(None)  # первая установка: ничего не показываем, фиксируем точку отсчёта
            self._set(latest)
            return []
        collected: list[SignupEvent] = []
        for _ in range(MAX_PAGES):
            latest, events = self.fetch(self.cursor)
            if latest < self.cursor:  # таблицу очистили/пересоздали
                self._set(latest)
                break
            if not events:
                break
            collected.extend(events)
            self._set(events[-1].id)
            if len(events) < PAGE:
                break
        return plan_notices(collected)

    def _set(self, value: int) -> None:
        self.cursor = value
        try:
            self.save(value)
        except OSError:
            pass  # не смогли записать курсор: в худшем случае покажем повторно после перезапуска
