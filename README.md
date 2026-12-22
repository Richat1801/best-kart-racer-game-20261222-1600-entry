# Embercup Grand Prix

[![make.fun bounty](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/Richat1801/best-kart-racer-game-20261222-1600-entry/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/Richat1801/best-kart-racer-game-20261222-1600-entry/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

An original 8-kart racer that plays offline in a desktop browser from static
files — no build step, no network, no libraries. Built for the
[make.fun](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
"best kart racer game" bounty.

Eight karts, three laps, one very smug trophy. You start at the back of the
grid on **Ember Coast Circuit** or **Pinewood Loop**, drift the sweepers to
charge a boost, grab `?` item boxes for a **TURBO**, **SHIELD**, oil **SLICK**
or homing **SPARK**, collect coins, and cross the chequered finish first.
Trailing racers draw stronger items, the seven rivals swing wide to pass and
rubber-band gently, and the HUD keeps position, lap, standings, minimap, item
slot and speed in view at all times. A podium and full results table close
every race.

## Play

```sh
node serve.ts        # then open http://localhost:8080
```

Or serve `game/` with any static HTTP server and open `game/index.html`.

- **Arrows / WASD** — drive (down reverses)
- **SHIFT** — drift; release after a long slide for a boost
- **SPACE** — fire your item (or click the item slot)
- **P** pause · **R** restart · **M** mute · **Enter** start

Pick circuit, laps (2/3/5) and rival strength (Club/Pro/Legend) on the title
screen with the mouse.

## Layout

- `game/index.html` — the page; everything it loads lives under `game/`
- `game/src/main.js` — race loop, kart physics, items, HUD, screens
- `game/src/track.js` — the two circuits as Catmull-Rom splines, scenery
- `game/src/racers.js` — the eight drivers and the item table
- `game/src/audio.js` — WebAudio synth: engine, countdown, pickups, fanfare
- `screenshots/` — four real renders of the game (cover first)
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to `/output`
  and writes `dossier.json` via `vendor/makefun-game.ts` (kit library, unchanged)
- `shots.json` — the deterministic `?shot=` scenes the screenshots were taken from

All art is drawn in code on a canvas; all sound is synthesized. Every name,
circuit and item is original to this game.

MIT licensed — see [LICENSE](LICENSE).
