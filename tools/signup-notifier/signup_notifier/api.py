"""Запрос к Supabase RPC get_signup_events. Только стандартная библиотека."""
from __future__ import annotations

import json
import urllib.error
import urllib.request

from .core import Config, SignupEvent, parse_response


class ApiError(Exception):
    def __init__(self, message: str, fatal: bool = False):
        super().__init__(message)
        self.fatal = fatal  # fatal: повтор бессмысленен (неверный токен/ключ)


def fetch(cfg: Config, after: int | None, timeout: float = 10.0) -> tuple[int, list[SignupEvent]]:
    body = json.dumps({"p_token": cfg.token, "p_after": after}).encode("utf-8")
    req = urllib.request.Request(
        f"{cfg.url}/rest/v1/rpc/get_signup_events",
        data=body,
        method="POST",
        headers={
            "apikey": cfg.anon_key,
            "Authorization": f"Bearer {cfg.anon_key}",
            "Content-Type": "application/json",
            "User-Agent": "nisha-signup-notifier/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # Тело ответа НЕ логируем целиком: там может быть лишнее.
        if exc.code in (401, 403):
            raise ApiError(f"Доступ запрещён (HTTP {exc.code}): проверьте NOTIFIER_TOKEN и SUPABASE_ANON_KEY", fatal=True)
        if exc.code == 404:
            raise ApiError("Функция get_signup_events не найдена: SQL ещё не применён?", fatal=True)
        raise ApiError(f"HTTP {exc.code}")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise ApiError(f"Нет связи: {type(exc).__name__}")
    except ValueError:
        raise ApiError("Ответ не JSON")
    try:
        return parse_response(payload)
    except ValueError as exc:
        raise ApiError(str(exc))
