# घर से दूर · Ghar Se Door

*jo peeche chhoot gaya, saath sunte hain — what got left behind, we listen to together.*

You left. For coaching in Kota, for the hostel when the holidays ended, on the
Sunday-night bus back to the city job. The sounds of home didn't come with you
— but tonight, everyone who left hears the same track at the same instant.
That's the whole idea: sync isn't a feature here, it's how far-away people sit
in one coach together.

The journey passes *through* the places where India used to listen together —
and those are the stations. The barber's radio deciding what the whole salon
hummed during the ₹20 cut. The platform tea stall's speaker crackling the same
Kumar Sanu song over every glass of cutting chai before your train. The truck
or bus cab on NH-44, a two-seat concert hall doing 60 through the night. The
music was never yours or mine — it was *the place's*, and everyone in the place
heard the same beat at the same instant.

Ghar Se Door makes each of those a station anyone can open — named anything,
themed any vibe: your Kota coaching train, your first-night hostel room, your
Shillong bedroom-tapes crew, your "something nobody's thought of yet".
Everyone tuned in hears the **same track at the same position, actually
synchronized** — not a decorative "28 online" counter, but real clients
scheduled onto one shared clock.

## Run it

```bash
npm install
npm start          # builds the client, then serves app + ws on http://localhost:4600
npm test           # clock-sync unit tests (Vitest)
npm run dev        # optional: Vite HMR client (run `npm run serve` alongside)
```

Open `http://localhost:4600` in two browser windows, join the same station in
both, and watch the position readouts tick in lockstep.

## How the sync works

The server's clock is the only clock that matters. Every station stores one
timestamp — `startedAtServerMs`, the server-clock instant its current track
started — and broadcasts it to every member. Clients never trust their own
wall clock; they measure how wrong it is and correct for it.

### 1. Clock-offset estimation (`lib/sync/clock.ts`)

NTP-style ping/pong sampling, run on every connect **and every reconnect**:

```
client                                server
  │  ping {t0 = local clock}            │
  │ ───────────────────────────────────▶│
  │                                     │ stamps serverNow
  │  pong {t0, serverNow}               │
  │ ◀─────────────────────────────────── │
  │ t1 = local clock                    │
  │                                     │
  │ rtt    = t1 − t0                    │
  │ offset = serverNow + rtt/2 − t1     │   ×7 samples
```

`estimateOffset()` picks the **minimum-RTT** sample rather than averaging: the
fastest round trip spent the least time in network/event-loop queues, so its
"the server stamped this halfway through" assumption is the most honest.

### 2. Scheduled playback (`src/player.ts`)

On receiving `station-state {trackId, startedAtServerMs, serverNow}` a client
never calls a bare "play now". It computes where the station *is* and schedules
the Web Audio clock to land exactly there:

```
serverNow()   = Date.now() + offset                 // local clock, corrected
elapsed       = elapsedAt(startedAtServerMs, serverNow() + lead)
position      = elapsed % trackDuration             // tracks loop seamlessly
source.start(audioCtx.currentTime + lead, position) // scheduled, with offset
```

Same broadcast timestamp + same correction math on every client ⇒ every client
lands on the same sample.

### 3. Late join

A client joining 43s into a track receives the station's **original**
`startedAtServerMs`, so the same formula naturally yields `elapsed ≈ 43s` and
playback starts mid-track — never from zero. `lib/sync/clock.test.ts` pins
this with a mid-track-join test asserting a non-zero elapsed position.

### 4. Reconnect = resync, never restart

Drop the wifi and the socket dies; the client retries with exponential backoff
(0.5s → 8s cap). On reopening it **re-measures the clock offset first** (a
laptop that slept may have drifted), rejoins its station, receives the
untouched `startedAtServerMs`, and reschedules at the station's *current*
position. The station's timeline lives on the server and is never affected by
any client's connection state.

### 5. Offline replay (`public/sw.js`)

A hand-written, committed service worker (no build step generates it). Its
fetch handler has an explicit audio branch: any request under `/audio/` or
`/media/` (or with an audio extension) is answered **from the Cache API**
cache-first; misses are fetched once and cached. After one listen, stop the
server entirely — the music still plays.

## Stations are yours (no preset list)

Server state is one `Map` keyed by the slug of whatever name you typed:
`"Bhai Ka Garage 🔧"` → `bhai-ka-garage`. The five stations you see at boot
are seeded through the exact same `createStation()` call a user's station
goes through — nothing in the create/join path consults any fixed list.

Every station has a shareable link (`/#/s/Hostel%20Room%20204`) — send it to
a friend and they land already tuned in, one tap to unmute.

Each station carries a `vibe` that picks its visual skin — "one station, any
vibe", literally. The skins are the journey itself: the window seat with
sodium streetlights through rain, the night bus with one strip light left on,
the platform under its yellow name board at 11pm — each a full-bleed
photograph under a warm night-blue scrim, destination-board display type,
lowercase mono for everything small (reservation-chart energy), film grain.
Imagery credited and md5-pinned in `public/img/CREDITS.md`.

The seeded stations are the stops on the way out of your hometown:

| seeded station | the stop | vibe/skin |
|---|---|---|
| Platform 1 Chai | the last cup before boarding | warm · window seat |
| Kota Express | the coaching train | warm · window seat |
| NH-44 Night Run | the overnight bus back to the city | warm-night · night bus |
| Hostel Room 204 | first night away, indie on a phone speaker | moody · platform |
| Shillong Bedroom Tapes | Northeast indie, from the far end of the map | moody · platform |

## Bring your own cassette

The repo ships only **CC0, self-synthesized instrumental loops**
(`public/audio/`, provenance in `public/audio/LICENSE.md`) — no copyrighted
audio is in this repository or its history, ever.

Your personal music goes in the gitignored `media/` directory: drop any
`mp3/ogg/wav/m4a/flac` in there and the server auto-discovers it on the next
refresh — it appears in every station's cassette changer, marked 📼. Your
files never enter git; they're your cassettes, plugged into the shared deck.

## Verifying the sync yourself

- **Two windows, one station:** join the same station in two browser windows;
  the `position` readout (top of the deck) ticks the same value in both. The
  listeners line ("sab sun rahe hain — 2 log") is real membership.
- **Late join:** start one window, wait ~20s, join from a second — it enters
  mid-track at the station's position, not at 0:00.
- **Simulated drop:** DevTools → Network → Offline (or kill the wifi) in one
  window. Watch the footer go "disconnected — retrying…", flip back online,
  and the client resyncs into the still-running station. The server log shows
  distinct `[leave]`/`[join]` lines; other listeners never notice a restart.
- **Two stations, two timelines:** join different stations in two windows —
  different tracks at independent positions (each station's `startedAtServerMs`
  is its own).
- **Offline replay:** load a station once, stop the server (`Ctrl-C`), reload
  the page — the shell and the audio come out of the service worker's caches.

## Stack

Plain TypeScript, no framework: a Vite-built vanilla client, a Node
[`ws`](https://github.com/websockets/ws) server run with `tsx`, Vitest for the
clock math. The load-bearing sync code is ~150 lines across
`lib/sync/clock.ts`, `src/player.ts`, and the ping/pong handlers — on purpose.
