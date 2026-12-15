import json, sys, tempfile, threading, unittest, wave
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from signup_notifier import api
from signup_notifier.core import (Backoff, Config, ConfigError, SignupEvent, StateStore, hash_token, load_config,
                                  local_hhmm, make_token, parse_env_text, parse_response, plan_notices)
from signup_notifier.poller import Poller
from signup_notifier.sound import generate_chime

TOKEN = "x" * 40
ENV = {"SUPABASE_URL": "https://a.supabase.co/", "SUPABASE_ANON_KEY": "k", "NOTIFIER_TOKEN": TOKEN}


def ev(i, name="u"):
    return SignupEvent(i, name, "a***@b.c", "email", "")


class ConfigTests(unittest.TestCase):
    def test_env_parsing(self):
        self.assertEqual(parse_env_text('# c\nA=1\nB = "two"\nbad\n C=\'3\'\n'), {"A": "1", "B": "two", "C": "3"})

    def test_ok_and_defaults(self):
        c = load_config(ENV)
        self.assertEqual((c.url, c.poll_seconds, c.display_seconds, c.mute), ("https://a.supabase.co", 5.0, 10.0, False))

    def test_rejects_bad(self):
        for patch in ({"SUPABASE_URL": "http://x"}, {"SUPABASE_ANON_KEY": ""}, {"NOTIFIER_TOKEN": "short"}, {"POLL_SECONDS": "abc"}):
            with self.assertRaises(ConfigError):
                load_config({**ENV, **patch})

    def test_clamps(self):
        self.assertEqual(load_config({**ENV, "POLL_SECONDS": "0.1"}).poll_seconds, 2.0)
        self.assertEqual(load_config({**ENV, "DISPLAY_SECONDS": "9999"}).display_seconds, 120.0)

    def test_token_hash_matches_sha256(self):
        t, h = make_token()
        self.assertGreaterEqual(len(t), 32)
        self.assertEqual(h, hash_token(t))
        self.assertEqual(len(h), 64)


class ParseTests(unittest.TestCase):
    def test_parse_sorted_and_cleaned(self):
        latest, evs = parse_response({"latest_id": 5, "events": [
            {"id": 5, "username": "b\x07ob", "email_mask": None, "provider": None}, {"id": 4, "username": ""}, "junk", {"id": "x"}]})
        self.assertEqual(latest, 5)
        self.assertEqual([e.id for e in evs], [4, 5])
        self.assertEqual(evs[1].username, "bob")
        self.assertEqual(evs[0].username, "User")
        self.assertEqual(evs[0].provider, "email")

    def test_invalid(self):
        for bad in (None, [], {"events": []}, {"latest_id": -1}, {"latest_id": True}):
            with self.assertRaises(ValueError):
                parse_response(bad)

    def test_notices(self):
        self.assertEqual(plan_notices([]), [])
        self.assertEqual(len(plan_notices([ev(1), ev(2), ev(3)])), 3)
        s = plan_notices([ev(i) for i in range(1, 8)])
        self.assertEqual((len(s), s[0].count), (1, 7))


class TimeTests(unittest.TestCase):
    def test_local_hhmm(self):
        import datetime as d
        iso = "2026-12-15T09:52:03.5+00:00"
        expect = d.datetime(2026, 12, 15, 9, 52, tzinfo=d.timezone.utc).astimezone().strftime("%H:%M")
        self.assertEqual(local_hhmm(iso), expect)
        self.assertEqual(local_hhmm(iso.replace("+00:00", "Z")), expect)

    def test_local_hhmm_garbage(self):
        for bad in ("", "nonsense", "2026-12-15T09:52:03", None):
            self.assertEqual(local_hhmm(bad), "")

    def test_notice_has_stamp(self):
        e = SignupEvent(1, "u", "", "email", "2026-12-15T09:52:03+00:00")
        self.assertRegex(plan_notices([e])[0].stamp, r"^\d\d:\d\d$")
        self.assertEqual(plan_notices([ev(1)])[0].stamp, "")


class PollerTests(unittest.TestCase):
    def make(self, fetch, start=None):
        saved = []
        return Poller(fetch, lambda: start, saved.append), saved

    def test_first_run_sets_baseline_without_notices(self):
        p, saved = self.make(lambda after: (42, []))
        self.assertEqual(p.poll_once(), [])
        self.assertEqual((p.cursor, saved), (42, [42]))

    def test_new_events_advance_cursor(self):
        p, saved = self.make(lambda after: (12, [ev(11), ev(12)]), start=10)
        self.assertEqual(len(p.poll_once()), 2)
        self.assertEqual(p.cursor, 12)

    def test_no_events_keeps_cursor(self):
        p, saved = self.make(lambda after: (10, []), start=10)
        self.assertEqual(p.poll_once(), [])
        self.assertEqual(saved, [])

    def test_pages_are_drained_and_summarised(self):
        pages = {0: [ev(i) for i in range(1, 21)], 20: [ev(i) for i in range(21, 26)]}
        p, _ = self.make(lambda after: (25, pages[after]), start=0)
        n = p.poll_once()
        self.assertEqual((len(n), n[0].count, p.cursor), (1, 25, 25))

    def test_table_reset_resets_cursor(self):
        p, saved = self.make(lambda after: (3, []), start=50)
        p.poll_once()
        self.assertEqual(p.cursor, 3)

    def test_fetch_error_propagates_and_cursor_untouched(self):
        def boom(after):
            raise api.ApiError("x")
        p, saved = self.make(boom, start=7)
        with self.assertRaises(api.ApiError):
            p.poll_once()
        self.assertEqual((p.cursor, saved), (7, []))


class StateAndBackoff(unittest.TestCase):
    def test_state_roundtrip_and_corruption(self):
        with tempfile.TemporaryDirectory() as d:
            s = StateStore(Path(d) / "state.json")
            self.assertIsNone(s.load())
            s.save(9)
            self.assertEqual(s.load(), 9)
            (Path(d) / "state.json").write_text("{broken")
            self.assertIsNone(s.load())

    def test_backoff(self):
        b = Backoff(5, cap=60)
        self.assertEqual([b.fail() for _ in range(5)], [10, 20, 40, 60, 60])
        self.assertEqual(b.ok(), 5)


class Handler(BaseHTTPRequestHandler):
    mode = "ok"
    seen = {}

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        Handler.seen = {"path": self.path, "body": body, "apikey": self.headers["apikey"]}
        code, out = {"ok": (200, {"latest_id": 2, "events": [{"id": 2, "username": "z"}]}),
                     "forbidden": (403, {"message": "forbidden"}), "missing": (404, {}), "err": (500, {}), "bad": (200, {"x": 1})}[Handler.mode]
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(json.dumps(out).encode())

    def log_message(self, *a):
        pass


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.cfg = Config(f"http://127.0.0.1:{cls.srv.server_port}", "anon", TOKEN)

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def test_ok_request_shape(self):
        Handler.mode = "ok"
        latest, evs = api.fetch(self.cfg, 1)
        self.assertEqual((latest, evs[0].username), (2, "z"))
        self.assertEqual(Handler.seen["path"], "/rest/v1/rpc/get_signup_events")
        self.assertEqual(Handler.seen["body"], {"p_token": TOKEN, "p_after": 1})
        self.assertEqual(Handler.seen["apikey"], "anon")

    def test_errors(self):
        for mode, fatal in (("forbidden", True), ("missing", True), ("err", False), ("bad", False)):
            Handler.mode = mode
            with self.assertRaises(api.ApiError) as c:
                api.fetch(self.cfg, 1)
            self.assertEqual(c.exception.fatal, fatal, mode)

    def test_error_message_has_no_token(self):
        Handler.mode = "forbidden"
        with self.assertRaises(api.ApiError) as c:
            api.fetch(self.cfg, 1)
        self.assertNotIn(TOKEN, str(c.exception))

    def test_network_down(self):
        with self.assertRaises(api.ApiError) as c:
            api.fetch(Config("http://127.0.0.1:1", "a", TOKEN), 1, timeout=1)
        self.assertFalse(c.exception.fatal)


class SoundAndSql(unittest.TestCase):
    def test_chime_is_valid_wav(self):
        with tempfile.TemporaryDirectory() as d:
            p = generate_chime(Path(d) / "c.wav")
            with wave.open(str(p)) as w:
                self.assertEqual((w.getnchannels(), w.getsampwidth()), (1, 2))
                self.assertGreater(w.getnframes(), 10000)

    def test_sql_is_additive_and_locked_down(self):
        sql = (Path(__file__).resolve().parents[1] / "sql" / "001_signup_events.sql").read_text().lower()
        for banned in ("alter table public.profiles", "drop table public.profiles", "on auth.users", "create policy", "supabase_realtime"):
            self.assertNotIn(banned, sql)
        self.assertEqual(sql.count("enable row level security"), 2)
        self.assertIn("exception when others", sql)
        self.assertIn("set search_path = ''", sql)


if __name__ == "__main__":
    unittest.main()
