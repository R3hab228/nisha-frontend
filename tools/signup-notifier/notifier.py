#!/usr/bin/env python3
"""NISHA: звук + окно в стиле Win95 при каждой новой регистрации на сайте. См. README.md."""
from __future__ import annotations

import argparse
import logging
import socket
import sys
import threading
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from signup_notifier import api  # noqa: E402
from signup_notifier.core import Backoff, ConfigError, Notice, StateStore, SignupEvent, hash_token, load_config, make_token, parse_env_text, plan_notices  # noqa: E402
from signup_notifier.poller import Poller  # noqa: E402
from signup_notifier.sound import Player  # noqa: E402

log = logging.getLogger("notifier")
LOCK_PORT = 47653


def setup_logging() -> None:
    log.setLevel(logging.INFO)
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(message)s")
    fh = RotatingFileHandler(HERE / "notifier.log", maxBytes=200_000, backupCount=2, encoding="utf-8")
    fh.setFormatter(fmt)
    sh = logging.StreamHandler()
    sh.setFormatter(fmt)
    log.addHandler(fh)
    log.addHandler(sh)


def read_env() -> dict[str, str]:
    import os

    env: dict[str, str] = {}
    f = HERE / ".env"
    if f.is_file():
        env.update(parse_env_text(f.read_text(encoding="utf-8")))
    env.update({k: v for k, v in os.environ.items() if k in env or k.startswith(("SUPABASE_", "NOTIFIER_"))})
    return env


def acquire_lock() -> socket.socket | None:
    s = socket.socket()
    try:
        s.bind(("127.0.0.1", LOCK_PORT))
        return s
    except OSError:
        return None


def worker(cfg, ui) -> None:
    poller = Poller(lambda after: api.fetch(cfg, after), StateStore(HERE / "state.json").load, StateStore(HERE / "state.json").save)
    backoff = Backoff(cfg.poll_seconds)
    last_error = ""
    delay = cfg.poll_seconds
    while True:
        try:
            for notice in poller.poll_once():
                log.info("Новая регистрация: %s", " / ".join(notice.lines))
                ui.push(notice)
            if last_error:
                log.info("Связь восстановлена")
                last_error = ""
            delay = backoff.ok()
        except api.ApiError as exc:
            delay = max(backoff.fail(), 120.0 if exc.fatal else 0)
            if str(exc) != last_error:
                log.error("%s", exc)
                last_error = str(exc)
                if exc.fatal:
                    ui.push(Notice("ERROR.EXE", (f"> {exc}",)))
        except Exception:  # никогда не падаем в фоне
            log.exception("Неожиданная ошибка опроса")
            delay = backoff.fail()
        time.sleep(delay)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--make-token", action="store_true", help="сгенерировать токен и показать SQL")
    ap.add_argument("--check", action="store_true", help="проверить подключение и выйти")
    ap.add_argument("--test", action="store_true", help="показать тестовое окно и звук без сети")
    args = ap.parse_args()

    if args.make_token:
        token, h = make_token()
        print("Скопируйте в .env (ОДИН раз, нигде не публикуйте):\n  NOTIFIER_TOKEN=" + token)
        print("\nSQL для Supabase (в чат/репозиторий токен НЕ отправляйте, хэш можно):")
        print(f"  insert into public.signup_notifier_config (token_hash) values ('{h}')\n    on conflict (singleton) do update set token_hash = excluded.token_hash, updated_at = now();")
        return 0

    setup_logging()
    try:
        import tkinter  # noqa: F401
    except ImportError:
        if not args.check:
            print("Не найден tkinter. Windows/macOS: переустановите Python с python.org. Linux: sudo apt install python3-tk")
            return 2

    if args.test:
        from signup_notifier.ui import Notifier

        cfg_mute = parse_env_text((HERE / ".env").read_text(encoding="utf-8")).get("MUTE", "0") if (HERE / ".env").is_file() else "0"
        player = Player(muted=cfg_mute == "1", log=log.warning)
        ui = Notifier(10, player.play)
        for n in plan_notices([SignupEvent(1, "demo_user", "d***@gmail.com", "google", "")]):
            ui.push(n)
        ui.root.after(13000, ui.root.destroy)
        ui.run()
        return 0

    try:
        cfg = load_config(read_env())
    except ConfigError as exc:
        print(f"Ошибка настройки: {exc}\nСм. README.md и .env.example")
        return 2

    if args.check:
        try:
            latest, _ = api.fetch(cfg, None)
        except api.ApiError as exc:
            print(f"ОШИБКА: {exc}")
            return 1
        print(f"OK. Подключение работает, последний id регистрации: {latest}")
        return 0

    lock = acquire_lock()
    if lock is None:
        print("Уже запущено (второй экземпляр дублировал бы уведомления).")
        return 1

    from signup_notifier.ui import Notifier

    player = Player(cfg.sound_file, cfg.mute, log.warning)
    ui = Notifier(cfg.display_seconds, player.play)
    threading.Thread(target=worker, args=(cfg, ui), daemon=True).start()
    log.info("Запущено. Опрос каждые %.0f с. Закрыть: Ctrl+C в терминале.", cfg.poll_seconds)
    try:
        ui.run()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
