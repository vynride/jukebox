# Artwork prompts

Prompts for the illustration slots that are wired in code but not yet painted.
Companion to `CREDITS.md`, which records what has already landed.

Nothing here is broken today: when a file is absent the layer simply does not
paint and the screen falls back to its vibe illustration. These are missing
*distinctions*, not missing frames.

> **As of 2026-08-18 the app wears one hero.** `dusk-window.jpg` is the
> painting on the lobby, `/new` and every station; every skin's `--art` in
> `src/style.css` is one `:root` value. Only two per-station layers are wired
> in `STATION_ART` (`src/main.ts`): **NH-44 Night Run → `bus-night.jpg`** (the
> sleeper bus, already in the tree) and **Hostel Room 204 → `hostel-lamp.jpg`**,
> a repaint of the hostel scene that has NOT been painted yet — the old
> `hostel-room.jpg` came out grimy and is no longer used. Its prompt is block 4
> of `prompts.txt`; the station falls back to the hero until the file lands.
> Everything below describes the fuller per-scene wiring as it was and as it
> can be again.

---

## Read this before generating anything

**Four of the five wired filenames are currently unreachable.** The
per-station art map in `src/main.ts` is keyed by station slug:

| `STATION_ART` key | painting | a station with this name is seeded? |
|---|---|---|
| `platform-1-chai` | `chai-tapri.jpg` | **no** |
| `shillong-bedroom-tapes` | `hill-bedroom.jpg` | **no** |
| `deluxe-hair-art` | `barber-shop.jpg` | **no** |
| `nh-44-truck-cab` | `truck-cab.jpg` | **no** |

The stations `server/index.ts` actually seeds are `kota-express`,
`nh-44-night-run`, and `hostel-room-204`, and until option A was chosen none
of them had an entry. A painting made for `chai-tapri.jpg` still only appears
if someone types "Platform 1 Chai" into the create form by hand.

**Option A was chosen (2026-08-15) and is already wired.** `kota-express`,
`nh-44-night-run` and `hostel-room-204` now have entries in `STATION_ART`, so
the three paintings in §2 will appear as soon as the files land. The four
older names in §3 are kept as they were: they paint only for someone who makes
a station with that exact name.

The four files to paint are therefore §1 and §2. **Ready-to-paste prompts for
exactly those four are in `prompts.txt` next to this file** — that is the one
to work from; the blocks below are the working notes behind it.

The options as they were put:

- **A — paint for the stations that exist.** *(chosen)*
- **B — reseed to match the map.** Re-add Platform 1 Chai / Shillong Bedroom
  Tapes / Deluxe Hair Art as seeds, then paint §3.
- **C — leave them as easter eggs.** Paint §3 anyway; the scenes appear only
  for people who name a station exactly that.

---

## House style — prefix every prompt with this

> Hand-painted 90s Indian film-poster and Ghibli background-painting register.
> Visible brush and paper texture, slightly off-register colour like cheap
> offset printing. Warm Indian vernacular: enamel-sign palette, truck-art
> ornament, sun-bleached paint. Muted, filmic, never glossy. One faceless
> traveller recurring across the scenes — always turned away, in silhouette or
> cropped, never a rendered face.

## And suffix every prompt with this

> No text, no lettering, no signage copy, no watermark, no logo. No faces. No
> glassy 3D render, no neon purple, no lens flare, no HDR sheen. 16:9.

Text is drawn by the app *over* these paintings — anything baked in will clash
with the wordmark and comes out garbled from image generators anyway.

## Palette anchors

`#f5ecd8` ticket cream · `#0b0e1a` night · `#1f4e8c` IR blue · `#b8452b` rust ·
amber accents `#f2c230` `#f0a23a` `#ff7a3d` `#f7b733`.

## Composition is load-bearing

Huge type is set into these paintings by CSS, so **where the painting is quiet
matters as much as what it shows.**

- **`create-station.jpg`** — type sits in the **right half** (`--face-inset`
  is 47–58% and the crop is pulled to `80% center`). Keep the right of frame
  open sky/wall; put the subject left.
- **Per-station paintings (§2, §3)** — these layer over whichever vibe the
  creator picked, so the type position is not known in advance. **Keep the top
  third quiet across the full width**; put the subject in the lower half.

---

## §1 — `create-station.jpg` · the `/new` create view

Reachable today. Currently falls back to `platform-night.jpg`, so `/new` and
the lobby are the only two screens that share a painting.

> An empty night railway platform bench under a single sodium lamp, seen from
> a low angle. A rolled-up bedroll and a steel tiffin sit on the bench, nobody
> in them yet. Departure board frame visible but blank. Open dark sky filling
> the right half of the frame. The sense is a seat kept for someone who has
> not arrived.

*Open area: right half.*

---

## §2 — for the stations that are actually seeded (option A)

Wired already. Filenames follow the convention the existing four use: named
for the scene, not for the station.

### `coach-aisle.jpg` · Kota Express — *the coaching train, leaving at dusk*

> Interior of a crowded second-class train compartment pulling out at dusk,
> seen down the aisle. Steel trunks and a stack of exam guidebooks roped to a
> berth, a thermos on the ledge. Orange dusk pouring through barred windows,
> the platform sliding away outside. Quiet upper frame, luggage and figures
> low in the composition.

### `dhaba-night.jpg` · NH-44 Night Run — *overnight bus back to the city*

> A dhaba on a national highway at 2am, seen from the roadside. Charpais under
> a bare bulb, a truck's tail-lights pulling out, steam off a tea pan. The
> highway running away into black. Warm bulb-light pool low in frame, dark
> open sky above.

### `hostel-room.jpg` · Hostel Room 204 — *first night away, rain on the window*

> A bare hostel room on the first night: one iron cot, an unopened suitcase, a
> bucket, a poster corner peeling. Rain streaking the window, streetlight
> orange coming through. A shirt on a nail. The upper wall empty and dim.

---

## §3 — the already-wired names (options B and C)

### `chai-tapri.jpg` · Platform 1 Chai

> A platform tea stall at first light: kettle on the boil, rows of glass
> tumblers, a stack of newspapers weighted with a stone. Steam catching low
> sun. The vendor's back turned. Empty platform stretching away, sky quiet
> above.

### `hill-bedroom.jpg` · Shillong Bedroom Tapes

> A hill-town bedroom converted to a recording corner: an old guitar, a
> four-track and a stack of cassettes, cables on a rug. Pine trees and low
> cloud through the window, cold blue afternoon. Warm lamp on the desk against
> the cold outside. Ceiling and upper wall bare.

### `barber-shop.jpg` · Deluxe Hair Art

> A small-town barber shop at evening: one chair, a spotted mirror, combs in
> blue disinfectant, a transistor radio on the shelf. Enamel-painted walls in
> mint and cream, a strip light. Nobody in the chair. Mirror and shelf low,
> plain wall above.

### `truck-cab.jpg` · NH-44 truck cab

> Inside a decorated truck cab at night: tinsel fringe over the windscreen, a
> small deity on the dash with a marigold garland, a cassette deck glowing.
> Highway and oncoming headlights beyond the glass. Ornament low around the
> dash, windscreen dark and open above.

---

## When the images come back

Hand them over as PNGs (or whatever the generator gives) and I will do the
rest. For reference, the conversion matches how the existing four were made:

```sh
ffmpeg -i scene.png -vf scale=1920:-2 -q:v 4 public/img/<name>.jpg
md5sum public/img/<name>.jpg
```

Then per file: move the row from `CREDITS.md`'s "Wired, waiting on the art"
table up into the credits table with its md5. The `STATION_ART` keys for §2
are already in place. The lobby is currently borrowing `dusk-window.jpg` as a
temporary hero (see the note in `src/style.css`); once these land, that can go
back to `platform-night.jpg` by reverting one `--art` line and its accent.
