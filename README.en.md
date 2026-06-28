# all-star-quiz 🎯

[日本語](README.md)

A **buzzer-style multiple-choice quiz** for phones on the same Wi-Fi (office LAN or
home network). Everyone answers at once, and the ranking is built from the number of
correct answers and the answer time — inspired by the "answer together, then rank by
score and speed" format of a certain TV quiz show.

> **No external service or cloud storage is used.** The owner runs one small local
> server (Python standard library only) on their PC, and players just open
> `http://<owner-ip>:8000` in Chrome on the same Wi-Fi. Game state lives only in the
> server's memory and is never persisted anywhere.

---

## Quick start

**👑 Owner (host / question author — does not answer): how to set up**

1. Run `make serve` on your PC, then share the printed `http://<owner-ip>:8000` with players.
2. Open that URL, enter a nickname, and pick **Owner**.
3. Prepare questions (**Sample** / **Load JSON** / **+ Add question**; 2–4 choices, mark the correct one, up to 10).
4. **Create room** — the lobby then shows the **join address (URL) and room code**.
5. Once **2+ answering members** have joined, press **Start** — then just host the game.

> 📺 **Tip — share your screen**: cast the owner's PC screen to a TV/projector and everyone
> can see the **address and room code** in the lobby, and the **current question** during play
> (the owner never answers, so sharing won't reveal the answers).

**🙋 Members (players who answer): what to do**

1. Open the owner's URL (`http://<owner-ip>:8000`, shown on the shared screen) in Chrome on your phone.
2. Enter a nickname, pick **Member**, type the **room code**, and **Join**.
3. Wait in the lobby (owner status is shown) → when it starts, **tap A–D to answer**. Ranking is shown at the end.

> Keep everyone on the same Wi-Fi. The owner does not answer — they only start and host the game.

---

## Highlights

- 📱 **Built for mobile Chrome** (mobile-first). No install — just open the URL.
- ⚡ **Simultaneous questions on every device.** Answer time is measured per device as
  "render → tap" in **milliseconds**, so network latency does not affect scoring.
- ⏱️ **10 seconds per question.** Advances when everyone has answered or time runs out.
- 🏆 **Show-style ranking.** Sorted by correct count (desc) then total answer time
  (asc), displayed on all devices.
- 🧩 **Questions are owner-provided.** Load a preset, upload a local JSON file, or build
  them in place (2–4 choices, mark the correct one, up to 10 questions).

## How it works

```
[owner PC] python3 scripts/server.py   (stdlib only / 0.0.0.0:8000)
   ├ serves web/             ├ in-memory game state (no storage)
   └ SSE push to everyone  +  JSON POST for actions
        ▲ http://192.168.x.x:8000
   [phone1] [phone2] [phone3] … (Chrome / same Wi-Fi)
```

Browser JavaScript alone cannot discover devices or listen on sockets on the LAN, so
**one machine (the owner's) acts as the server**. This is a server on your local LAN,
not the cloud (AWS/GCP, etc.).

## Usage

### 1. Owner (host) — the PC that runs the server

```bash
make serve          # custom port: make serve PORT=9000
```

It prints a shareable URL (e.g. `http://192.168.1.23:8000`). Open it in a browser, then:

1. Enter a nickname and pick **Owner**.
2. Prepare questions (**Load sample** / **Load JSON** / **+ Add question**).
3. **Create room**, and share the displayed **room code** with players.
4. Once 2+ players have joined, press **Start**.

### 2. Members (players) — phones on the same Wi-Fi

1. Open the owner's URL (`http://<owner-ip>:8000`) in Chrome.
2. Enter a nickname, pick **Member**, enter the **room code**, and join.
3. Wait in the lobby (the owner's status is shown). Just answer once the game starts.

## Question JSON format

```json
{
  "title": "Sample set",
  "questions": [
    { "text": "Tallest mountain in Japan?", "choices": ["Fuji", "Kita", "Okuhotaka", "Yari"], "answer": 0 }
  ]
}
```

- `choices`: **2–4 items**. `answer`: the **0-based index** of the correct choice.
- `questions`: **up to 10**.
- Sample: `web/questions/sample.json` (two 4-choice, two 2-choice, one 3-choice).

## Make targets

| Command | Description |
| --- | --- |
| `make serve` | Start the local server (run on the owner's PC) |
| `make run` | Alias for `make serve` |
| `make open` | Open the app on this machine (`http://127.0.0.1:8000`) |
| `make clean` | Remove Python caches |

## Requirements / notes

- Python 3.8+ (standard library only; nothing to install).
- All devices must be on the **same Wi-Fi**.
- macOS may prompt to allow incoming connections on first launch.
- Japanese is the default UI language; a **JP/EN toggle** in the header switches between
  Japanese and English (the whole client UI is localized; only server-returned error
  messages stay Japanese).

## Going over the internet (optional architectures)

The current goal is LAN-local, self-contained play. To deliver the same experience
(simultaneous questions and real-time scoring across devices) over the internet, replace the
three load-bearing parts of the local implementation — **server→all-clients push over a
persistent connection**, the **server-driven question timer** (10s → reveal → next), and
**room state** — with managed services.

| Concern | Local implementation | AWS | GCP |
| --- | --- | --- | --- |
| Static hosting (`web/`) | `http.server` | S3 + CloudFront | Firebase Hosting (or Cloud Storage + Cloud CDN) |
| Real-time push (SSE) | SSE + Queue | API Gateway WebSocket API | Firestore real-time listeners (`onSnapshot`) |
| Actions (create/join/answer/start) | POST handlers | Lambda | Cloud Functions / Cloud Run |
| Room state (memory) | `rooms{}` dict | DynamoDB (+ TTL auto-cleanup) | Firestore (+ TTL policy) |
| Connection tracking | SSE queues | DynamoDB (connectionId) + API GW Management API | Automatic fan-out via Firestore subscriptions |
| Question timer (10s / reveal) | `threading.Timer` | Step Functions (`Wait`) or EventBridge Scheduler | Cloud Tasks (delayed) or Cloud Scheduler |
| Auth (optional) | none | Amazon Cognito | Firebase Auth / Identity Platform |

**Optimal AWS combination (serverless / WebSocket)**

- Frontend: **CloudFront + S3**.
- Real-time: **API Gateway WebSocket API + Lambda** (`$connect` / `$disconnect` / message routes).
- State: **DynamoDB** (rooms, players, answers, connectionIds; **TTL** for auto-cleanup).
- Game loop: **Step Functions** (`Wait` states drive 10s → reveal → next as a state machine — precise timing is the crux).
- Broadcast: Lambda calls **ApiGatewayManagementApi `postToConnection`** to push to every connection in the room.

**Optimal GCP combination (Firebase-centric, minimal)**

- Frontend: **Firebase Hosting**.
- Real-time + state: **Firestore**. Keep a room as one document; each client subscribes with
  `onSnapshot`, which **replaces both SSE and the broadcast logic** at once (most of the server
  disappears).
- Actions + progression: **Cloud Functions** (create/join/answer/start, plus a **Cloud Tasks**
  job to fire the state transition after 10s).
- Question timer: **Cloud Tasks** (delayed task).
- Auth (optional): **Firebase Auth**.

**Long-running-server alternative**: to own the WebSocket yourself, use **ECS/Fargate** (or App
Runner) on AWS instead of Lambda, or **Cloud Run (WebSocket) + Memorystore (Redis)** for pub/sub
on GCP. Either way the 10-second timer must be **server-driven**, so serverless needs Step
Functions / Cloud Tasks.

---

*Made with [Claude Code](https://claude.ai/code) (Claude Opus 4.8)*
