# Underground

An open-world street racing game that runs in the browser. Night, sunset or full daylight; eight rivals who remember you.

## Play

Run `npm install && npm run build`, then open `dist/underground.html` in Chrome, Edge, Safari or Firefox. It is one self-contained file and needs no internet connection.

| Key | |
| --- | --- |
| W A S D or arrows | Drive |
| Space | Handbrake, starts a drift |
| Shift | Nitrous |
| C | Change camera |
| B | Look back |
| R | Back on the road |
| T | Night, sunset or day |
| H, M | Horn, music on or off |
| Esc | Pause |

Gamepads, mouse steering and touch screens work too. Rivals, picture and sound are in Settings.

## Work on it

```bash
npm install
npm start        # http://localhost:5180
npm test         # handling checks and a full AI race on every track
npm run build    # writes dist/underground.html
```

| Folder | What is in it |
| --- | --- |
| `src/world` | Road network, tracks, city generator |
| `src/sim` | Car physics, collisions, races, traffic, police, difficulty |
| `src/ai` | Rival drivers, their personalities and memory |
| `src/gfx` | Car bodies, shaders, city rendering, post effects |
| `src/audio` | Engine, tyre, siren and music synthesis |
| `src/game`, `src/ui` | Game flow, cameras, replay, menus and HUD |

Cars and city are generated in code. Music, engine, crash and tyre recordings and surface textures are listed in [CREDITS.md](CREDITS.md).
