#!/usr/bin/env python3
"""all-star-quiz local server.

A single owner machine runs this server on the LAN; every player joins from
Chrome at http://<owner-ip>:8000. No external service or cloud storage is used
and nothing is persisted to disk -- all game state lives in memory only.

Realtime sync uses Server-Sent Events (SSE) to push a full state snapshot to
every connected client, plus JSON POST endpoints for actions. Question timing
is driven server-side with threading.Timer; per-player answer time is measured
on the client (render -> tap) and sent in milliseconds so network latency does
not affect fairness.

Standard library only.
"""

import json
import os
import queue
import random
import socket
import string
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HOST = "0.0.0.0"
PORT = int(os.environ.get("PORT", "8000"))
WEB_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")

TIME_LIMIT_MS = 10_000     # per-question answer window
REVEAL_MS = 3_000          # how long the answer is shown before the next question
MAX_QUESTIONS = 10
ROOM_CODE_LEN = 4
# Unambiguous code alphabet (no O/0/I/1).
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
}

_lock = threading.RLock()
_rooms = {}  # code -> Room
SERVER_URLS = []  # shareable LAN join URLs, computed once at startup


def now_ms():
    return int(time.time() * 1000)


class Player:
    def __init__(self, pid, name, role):
        self.pid = pid
        self.name = name
        self.role = role          # "owner" | "member"
        self.connected = False
        self.queue = queue.Queue()  # SSE outbox


class Room:
    def __init__(self, code, owner):
        self.code = code
        self.owner_id = owner.pid
        self.players = {owner.pid: owner}
        self.order = [owner.pid]          # stable join order for display
        self.state = "lobby"              # lobby | playing | reveal | finished
        self.owner_activity = "idle"      # idle | editing | ready
        self.questions = []               # [{text, choices[], answer}]
        self.current_index = -1
        self.question_started_at = 0
        self.answers = {}                 # qindex -> {pid: {choice, elapsed_ms, correct}}
        self.timer = None                 # active threading.Timer
        self.created_at = now_ms()

    # --- helpers -----------------------------------------------------------
    def connected_players(self):
        return [p for p in self.players.values() if p.connected]

    def members(self):
        # The owner is the host/MC only -- not a competitor.
        return [p for p in self.players.values() if p.role == "member"]

    def connected_members(self):
        return [p for p in self.members() if p.connected]

    def answered_pids(self, qidx):
        return set(self.answers.get(qidx, {}).keys())

    def can_start(self):
        return (
            self.state == "lobby"
            and len(self.connected_members()) >= 2
            and 1 <= len(self.questions) <= MAX_QUESTIONS
        )


# ---------------------------------------------------------------------------
# Snapshot / broadcast
# ---------------------------------------------------------------------------
def build_snapshot(room):
    """Full client-renderable state. The same payload goes to every player;
    the client picks out what concerns it using its own pid."""
    players = []
    answered = room.answered_pids(room.current_index)
    for pid in room.order:
        p = room.players.get(pid)
        if not p:
            continue
        players.append({
            "pid": p.pid,
            "name": p.name,
            "role": p.role,
            "connected": p.connected,
            "answered": pid in answered,
        })

    snap = {
        "type": "state",
        "code": room.code,
        "state": room.state,
        "ownerId": room.owner_id,
        "ownerActivity": room.owner_activity,
        "players": players,
        "questionCount": len(room.questions),
        "canStart": room.can_start(),
        "serverUrls": SERVER_URLS,
        "serverNow": now_ms(),
        "question": None,
        "reveal": None,
        "results": None,
    }

    if room.state in ("playing", "reveal") and 0 <= room.current_index < len(room.questions):
        q = room.questions[room.current_index]
        snap["question"] = {
            "index": room.current_index,
            "total": len(room.questions),
            "text": q["text"],
            "choices": q["choices"],
            "timeLimitMs": TIME_LIMIT_MS,
            "startedAt": room.question_started_at,
        }

    # Note: no per-question correctness is revealed during play -- the correct
    # answer is never put on the wire mid-round (players don't learn right/wrong
    # until the final ranking; the owner can review answers after the game).

    if room.state == "finished":
        snap["results"] = compute_results(room)
        # Game is over: expose the full Q&A so the owner can review answers.
        snap["questions"] = [
            {"text": q["text"], "choices": q["choices"], "answer": q["answer"]}
            for q in room.questions
        ]

    return snap


def compute_results(room):
    rows = []
    for pid in room.order:
        p = room.players.get(pid)
        if not p or p.role != "member":  # the owner is the host, not ranked
            continue
        correct = 0
        total_ms = 0
        for qidx in range(len(room.questions)):
            a = room.answers.get(qidx, {}).get(pid)
            if a and a["correct"]:
                correct += 1
                total_ms += a["elapsed_ms"]
        rows.append({"pid": pid, "name": p.name, "correct": correct, "totalMs": total_ms})
    # Rank by correct desc, then total answer time asc (only correct answers count).
    rows.sort(key=lambda r: (-r["correct"], r["totalMs"]))
    rank = 0
    prev = None
    for i, r in enumerate(rows):
        key = (r["correct"], r["totalMs"])
        if key != prev:
            rank = i + 1
            prev = key
        r["rank"] = rank
    return rows


def broadcast(room):
    snap = build_snapshot(room)
    payload = json.dumps(snap, ensure_ascii=False)
    for p in list(room.players.values()):
        try:
            p.queue.put_nowait(payload)
        except queue.Full:
            pass


# ---------------------------------------------------------------------------
# Game progression (called under _lock; timers re-acquire it)
# ---------------------------------------------------------------------------
def _cancel_timer(room):
    if room.timer is not None:
        room.timer.cancel()
        room.timer = None


def start_question(room, idx):
    room.state = "playing"
    room.current_index = idx
    room.question_started_at = now_ms()
    room.answers.setdefault(idx, {})
    _cancel_timer(room)
    room.timer = threading.Timer(TIME_LIMIT_MS / 1000.0, on_question_timeout, args=(room.code, idx))
    room.timer.daemon = True
    room.timer.start()
    broadcast(room)


def on_question_timeout(code, idx):
    with _lock:
        room = _rooms.get(code)
        if room and room.state == "playing" and room.current_index == idx:
            end_question(room, idx)


def end_question(room, idx):
    _cancel_timer(room)
    room.state = "reveal"
    broadcast(room)
    room.timer = threading.Timer(REVEAL_MS / 1000.0, on_reveal_done, args=(room.code, idx))
    room.timer.daemon = True
    room.timer.start()


def on_reveal_done(code, idx):
    with _lock:
        room = _rooms.get(code)
        if not room or room.state != "reveal" or room.current_index != idx:
            return
        if idx + 1 < len(room.questions):
            start_question(room, idx + 1)
        else:
            finish_game(room)


def finish_game(room):
    _cancel_timer(room)
    room.state = "finished"
    broadcast(room)


def maybe_finish_question_early(room, idx):
    """If every connected member has answered, reveal immediately (the owner is
    the host and does not answer)."""
    connected = [p.pid for p in room.connected_members()]
    if connected and room.answered_pids(idx).issuperset(connected):
        end_question(room, idx)


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------
def validate_questions(questions):
    """Return (ok, error_message). Mirrors the client-side rules."""
    if not isinstance(questions, list) or not (1 <= len(questions) <= MAX_QUESTIONS):
        return False, f"問題は1〜{MAX_QUESTIONS}問で指定してください。"
    for i, q in enumerate(questions):
        if not isinstance(q, dict):
            return False, f"問{i + 1}の形式が不正です。"
        text = q.get("text")
        choices = q.get("choices")
        answer = q.get("answer")
        if not isinstance(text, str) or not text.strip():
            return False, f"問{i + 1}の問題文が空です。"
        if not isinstance(choices, list) or not (2 <= len(choices) <= 4):
            return False, f"問{i + 1}の選択肢は2〜4個にしてください。"
        if any((not isinstance(c, str) or not c.strip()) for c in choices):
            return False, f"問{i + 1}に空の選択肢があります。"
        if not isinstance(answer, int) or not (0 <= answer < len(choices)):
            return False, f"問{i + 1}の正解の指定が不正です。"
    return True, ""


def new_room_code():
    while True:
        code = "".join(random.choice(CODE_ALPHABET) for _ in range(ROOM_CODE_LEN))
        if code not in _rooms:
            return code


def new_pid():
    return "p_" + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(10))


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    server_version = "all-star-quiz/1.0"

    def log_message(self, fmt, *args):
        # Quieter logs; keep errors only.
        pass

    # --- response helpers --------------------------------------------------
    def _send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None

    # --- routing -----------------------------------------------------------
    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path == "/api/events":
            return self._sse(parse_qs(parsed.query))
        return self._serve_static(path)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        routes = {
            "/api/create": self._api_create,
            "/api/join": self._api_join,
            "/api/owner_activity": self._api_owner_activity,
            "/api/start": self._api_start,
            "/api/answer": self._api_answer,
            "/api/leave": self._api_leave,
        }
        handler = routes.get(path)
        if not handler:
            return self._send_json({"error": "not found"}, 404)
        body = self._read_json()
        if body is None:
            return self._send_json({"error": "不正なJSONです。"}, 400)
        return handler(body)

    # --- static files ------------------------------------------------------
    def _serve_static(self, path):
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        full = os.path.normpath(os.path.join(WEB_DIR, rel))
        if not full.startswith(WEB_DIR + os.sep) and full != WEB_DIR:
            return self._send_json({"error": "forbidden"}, 403)
        if not os.path.isfile(full):
            return self._send_json({"error": "not found"}, 404)
        ext = os.path.splitext(full)[1].lower()
        ctype = CONTENT_TYPES.get(ext, "application/octet-stream")
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # --- SSE ---------------------------------------------------------------
    def _sse(self, qs):
        code = (qs.get("code", [""])[0]).upper()
        pid = qs.get("pid", [""])[0]
        with _lock:
            room = _rooms.get(code)
            player = room.players.get(pid) if room else None
            if not room or not player:
                return self._send_json({"error": "room or player not found"}, 404)
            player.connected = True
            outbox = player.queue
            # Drain any stale messages so the first thing sent is current state.
            while not outbox.empty():
                try:
                    outbox.get_nowait()
                except queue.Empty:
                    break
            broadcast(room)

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        try:
            while True:
                try:
                    payload = outbox.get(timeout=15)
                    chunk = "data: " + payload + "\n\n"
                except queue.Empty:
                    chunk = ": keepalive\n\n"  # comment frame keeps the socket alive
                self.wfile.write(chunk.encode("utf-8"))
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with _lock:
                room = _rooms.get(code)
                if room and pid in room.players:
                    room.players[pid].connected = False
                    broadcast(room)

    # --- API ---------------------------------------------------------------
    def _api_create(self, body):
        name = (body.get("name") or "").strip()
        questions = body.get("questions")
        if not name:
            return self._send_json({"error": "名前を入力してください。"}, 400)
        ok, err = validate_questions(questions)
        if not ok:
            return self._send_json({"error": err}, 400)
        with _lock:
            owner = Player(new_pid(), name[:24], "owner")
            code = new_room_code()
            room = Room(code, owner)
            room.questions = [
                {"text": q["text"].strip(),
                 "choices": [c.strip() for c in q["choices"]],
                 "answer": int(q["answer"])}
                for q in questions
            ]
            room.owner_activity = "ready"
            _rooms[code] = room
        return self._send_json({"code": code, "pid": owner.pid, "role": "owner", "name": owner.name})

    def _api_join(self, body):
        name = (body.get("name") or "").strip()
        code = (body.get("code") or "").strip().upper()
        if not name:
            return self._send_json({"error": "名前を入力してください。"}, 400)
        with _lock:
            room = _rooms.get(code)
            if not room:
                return self._send_json({"error": "ルームが見つかりません。コードを確認してください。"}, 404)
            if room.players.get(room.owner_id) is None:
                return self._send_json({"error": "オーナーが不在のため参加できません。"}, 409)
            if room.state != "lobby":
                return self._send_json({"error": "ゲームは既に開始しています。"}, 409)
            if any(p.name == name[:24] for p in room.players.values()):
                return self._send_json({"error": "同じ名前が既に使われています。"}, 409)
            member = Player(new_pid(), name[:24], "member")
            room.players[member.pid] = member
            room.order.append(member.pid)
            broadcast(room)
        return self._send_json({"code": code, "pid": member.pid, "role": "member", "name": member.name})

    def _api_owner_activity(self, body):
        code = (body.get("code") or "").upper()
        pid = body.get("pid")
        activity = body.get("activity")
        if activity not in ("idle", "editing", "ready"):
            return self._send_json({"error": "invalid activity"}, 400)
        with _lock:
            room = _rooms.get(code)
            if not room or pid != room.owner_id:
                return self._send_json({"error": "forbidden"}, 403)
            room.owner_activity = activity
            broadcast(room)
        return self._send_json({"ok": True})

    def _api_start(self, body):
        code = (body.get("code") or "").upper()
        pid = body.get("pid")
        with _lock:
            room = _rooms.get(code)
            if not room or pid != room.owner_id:
                return self._send_json({"error": "オーナーのみ開始できます。"}, 403)
            if not room.can_start():
                return self._send_json({"error": "開始条件を満たしていません（回答メンバー2名以上＆問題が必要）。"}, 409)
            room.answers = {}
            start_question(room, 0)
        return self._send_json({"ok": True})

    def _api_answer(self, body):
        code = (body.get("code") or "").upper()
        pid = body.get("pid")
        qidx = body.get("qIndex")
        choice = body.get("choice")
        elapsed = body.get("elapsedMs")
        with _lock:
            room = _rooms.get(code)
            if not room or pid not in room.players:
                return self._send_json({"error": "not found"}, 404)
            if pid == room.owner_id:
                return self._send_json({"error": "出題者は回答できません。"}, 403)
            if room.state != "playing" or qidx != room.current_index:
                return self._send_json({"error": "回答受付時間外です。"}, 409)
            if not isinstance(choice, int) or not isinstance(qidx, int):
                return self._send_json({"error": "invalid answer"}, 400)
            q = room.questions[qidx]
            if not (0 <= choice < len(q["choices"])):
                return self._send_json({"error": "invalid choice"}, 400)
            bucket = room.answers.setdefault(qidx, {})
            if pid in bucket:
                return self._send_json({"ok": True})  # ignore double-submit
            elapsed_ms = int(elapsed) if isinstance(elapsed, (int, float)) else TIME_LIMIT_MS
            elapsed_ms = max(0, min(elapsed_ms, TIME_LIMIT_MS))
            bucket[pid] = {
                "choice": choice,
                "elapsed_ms": elapsed_ms,
                "correct": choice == q["answer"],
            }
            broadcast(room)
            maybe_finish_question_early(room, qidx)
        return self._send_json({"ok": True})

    def _api_leave(self, body):
        code = (body.get("code") or "").upper()
        pid = body.get("pid")
        with _lock:
            room = _rooms.get(code)
            if room and pid in room.players and room.state == "lobby":
                room.players.pop(pid, None)
                if pid in room.order:
                    room.order.remove(pid)
                if pid == room.owner_id:
                    # Owner left in lobby -> dissolve the room.
                    _rooms.pop(code, None)
                else:
                    broadcast(room)
        return self._send_json({"ok": True})


class QuizServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # Clients (especially SSE streams) disconnect routinely; don't spam the
        # owner's console with the resulting reset/broken-pipe tracebacks.
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, BrokenPipeError, ConnectionAbortedError)):
            return
        super().handle_error(request, client_address)


def lan_ips():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))  # no packet is actually sent
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except socket.gaierror:
        pass
    return sorted(i for i in ips if not i.startswith("127."))


def bind_server():
    """Bind starting at PORT, falling back to the next free port if it is busy
    (another app may already hold 8000). The actual port is printed below, so
    players just use whatever URL is shown."""
    import errno
    last_err = None
    for port in range(PORT, PORT + 21):
        try:
            return QuizServer((HOST, port), Handler), port
        except OSError as e:
            if e.errno in (errno.EADDRINUSE, errno.EACCES):
                last_err = e
                continue
            raise
    print(f"ports {PORT}-{PORT + 20} are all in use. Free one or set a port: "
          f"make serve PORT=9000", file=sys.stderr)
    raise SystemExit(1) from last_err


def main():
    global SERVER_URLS
    httpd, port = bind_server()
    SERVER_URLS = [f"http://{ip}:{port}" for ip in lan_ips()]
    lines = ["all-star-quiz server"]
    if port != PORT:
        lines.append(f"  note: port {PORT} was busy, using {port} instead.")
    lines.append(f"  local:   http://127.0.0.1:{port}")
    for url in SERVER_URLS:
        lines.append(f"  network: {url}   <- share this with players on the same Wi-Fi")
    lines.append("Press Ctrl+C to stop.")
    print("\n".join(lines), flush=True)  # flush so the URL shows even when piped
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped.")
        httpd.shutdown()


if __name__ == "__main__":
    main()
