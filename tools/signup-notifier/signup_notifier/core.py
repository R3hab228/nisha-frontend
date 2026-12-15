"""Чистая логика без сети и GUI: конфиг, разбор ответов, очередь, backoff, состояние."""
from __future__ import annotations

import json
import os
from datetime import datetime
import secrets
import hashlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any

MAX_SHOWN_INDIVIDUALLY = 3  # больше — одно сводное окно "N новых регистраций"


class ConfigError(Exception):
    pass


def parse_env_text(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if key:
            out[key] = value
    return out


@dataclass(frozen=True)
class Config:
    url: str
    anon_key: str
    token: str
    poll_seconds: float = 5.0
    display_seconds: float = 10.0
    sound_file: str = ""
    mute: bool = False


def _num(env: dict[str, str], key: str, default: float, lo: float, hi: float) -> float:
    raw = env.get(key, "").strip()
    if not raw:
        return default
    try:
        val = float(raw)
    except ValueError:
        raise ConfigError(f"{key} должно быть числом, а не «{raw}»")
    return min(max(val, lo), hi)


def load_config(env: dict[str, str]) -> Config:
    url = env.get("SUPABASE_URL", "").strip().rstrip("/")
    if not url.startswith("https://"):
        raise ConfigError("SUPABASE_URL должен начинаться с https://")
    anon = env.get("SUPABASE_ANON_KEY", "").strip()
    if not anon:
        raise ConfigError("Не задан SUPABASE_ANON_KEY")
    token = env.get("NOTIFIER_TOKEN", "").strip()
    if len(token) < 32:
        raise ConfigError("NOTIFIER_TOKEN пуст или слишком короткий. Создайте: python notifier.py --make-token")
    return Config(
        url=url,
        anon_key=anon,
        token=token,
        poll_seconds=_num(env, "POLL_SECONDS", 5.0, 2.0, 300.0),
        display_seconds=_num(env, "DISPLAY_SECONDS", 10.0, 3.0, 120.0),
        sound_file=env.get("SOUND_FILE", "").strip(),
        mute=env.get("MUTE", "0").strip().lower() in ("1", "true", "yes", "on"),
    )


def make_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class SignupEvent:
    id: int
    username: str
    email_mask: str
    provider: str
    created_at: str


def _clean(value: Any, limit: int = 60) -> str:
    text = "" if value is None else str(value)
    text = "".join(ch for ch in text if ch.isprintable()).strip()
    return text[:limit]


def parse_response(payload: Any) -> tuple[int, list[SignupEvent]]:
    """Разбирает ответ get_signup_events. Мусор отбрасывается, а не роняет программу."""
    if not isinstance(payload, dict):
        raise ValueError("неожиданный формат ответа")
    latest = payload.get("latest_id")
    if not isinstance(latest, int) or isinstance(latest, bool) or latest < 0:
        raise ValueError("нет latest_id")
    events: list[SignupEvent] = []
    for item in payload.get("events") or []:
        if not isinstance(item, dict):
            continue
        eid = item.get("id")
        if not isinstance(eid, int) or isinstance(eid, bool):
            continue
        events.append(
            SignupEvent(
                id=eid,
                username=_clean(item.get("username")) or "User",
                email_mask=_clean(item.get("email_mask")),
                provider=_clean(item.get("provider"), 20) or "email",
                created_at=_clean(item.get("created_at"), 40),
            )
        )
    events.sort(key=lambda e: e.id)
    return latest, events


def local_hhmm(iso: str) -> str:
    """'2026-12-15T09:52:03.5+00:00' -> '11:52' в часовом поясе ноутбука; при мусоре пустая строка."""
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            return ""
        return dt.astimezone().strftime("%H:%M")
    except (ValueError, AttributeError, OverflowError, OSError):
        return ""


@dataclass(frozen=True)
class Notice:
    title: str
    lines: tuple[str, ...]
    count: int = 1
    stamp: str = ""  # время регистрации HH:MM, показывается в правом верхнем углу тела окна


def plan_notices(events: list[SignupEvent]) -> list[Notice]:
    """Одиночные окна для 1..3 событий, иначе одно сводное окно."""
    if not events:
        return []
    if len(events) <= MAX_SHOWN_INDIVIDUALLY:
        return [
            Notice(
                title="NEW_USER.EXE",
                lines=tuple(l for l in (f"> {e.username}", f"  {e.email_mask}" if e.email_mask else "", f"  via {e.provider}") if l),
                stamp=local_hhmm(e.created_at),
            )
            for e in events
        ]
    names = ", ".join(e.username for e in events[:3])
    return [Notice("NEW_USERS.EXE", (f"> +{len(events)} регистраций!", f"  {names}…"), count=len(events), stamp=local_hhmm(events[-1].created_at))]


class Backoff:
    """Экспоненциальная задержка после ошибок сети: base, 2*base, ... до cap."""

    def __init__(self, base: float, cap: float = 120.0):
        self.base, self.cap, self.failures = base, cap, 0

    def ok(self) -> float:
        self.failures = 0
        return self.base

    def fail(self) -> float:
        self.failures += 1
        return min(self.base * (2 ** self.failures), self.cap)


class StateStore:
    """Курсор (последний показанный id) в локальном JSON; запись атомарная."""

    def __init__(self, path: Path):
        self.path = path

    def load(self) -> int | None:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            val = data.get("last_id")
            return val if isinstance(val, int) and not isinstance(val, bool) and val >= 0 else None
        except (OSError, ValueError, AttributeError):
            return None

    def save(self, last_id: int) -> None:
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"last_id": last_id}), encoding="utf-8")
        os.replace(tmp, self.path)
