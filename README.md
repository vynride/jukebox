# सुर अड्डा · Sur Adda

*har adda, ek dhun — one station, any vibe.*

In the 90s and 2000s nobody in India listened alone. The barber's radio decided
what the whole salon hummed while you got the ₹20 cut. The dhaba's speaker
crackled the same Kumar Sanu song over every glass of cutting chai. A truck
cab on NH-44 was a two-seat concert hall doing 60 through the night. The music
wasn't yours or mine — it was *the place's*, and everyone in the place heard
the same beat at the same instant.

Sur Adda brings that back, but the *place* is now a station anyone can open —
named anything, themed any vibe. Your barber-shop revival, your trucker night
run, your Shillong bedroom-tapes crew, your "something nobody's thought of
yet". Everyone tuned to a station hears the **same track at the same position,
actually synchronized** — not a decorative "28 online" counter, but real
clients scheduled onto one shared clock.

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

Every station has a shareable link (`/#/s/Night%20Bus%20to%20Chandigarh`) —
send it to a friend and they land already tuned in, one tap to unmute.

Each station carries a `vibe` that picks its visual skin — "one station, any
vibe", literally. Skins are dark and photographic: a full-bleed gig / night-road
photograph per vibe under a heavy scrim, Anton poster type, film grain —
imagery credited in `public/img/CREDITS.md`.

| seeded station | world | vibe/skin |
|---|---|---|
| Deluxe Hair Art | 90s Bollywood barber shop | warm |
| NH-44 Night Run | trucker cab, night highway | warm-night |
| Cutting Chai Tapri | tea stall | warm |
| Night Bus to Chandigarh | Hindi indie rock | moody |
| Shillong Bedroom Tapes | Northeast indie | moody |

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
