# uniqueroom_ha_frontend

The escape-room GM frontend:
a SvelteKit static site embedded in Home Assistant.

It is a **leaf flake** — it imports nothing — built per game and dropped into
a Home Assistant config's `www`, served at `/local/...`.
Embedded that way, it reads the live `hass` object from the parent document and
calls services with no token of its own.

Two consumers import it:
the MQTT node repo (`uniqueroom_room_modules`, which also owns the dev mock)
and the escape-room HA repo (`uniqueroom-rpi-main-server`).
Both build it through the flake and pass their `game`.

## Flake

| output | what it is |
| ------ | ---------- |
| `lib.mkUi { pkgs, game, basePath }` | the built static site, for a consumer that has `pkgs` |
| `packages.<system>.default` | `mkUi` with the defaults, for a plain `nix build` |
| `nixosModules.default` | wires the build into `services.home-assistant` (see below) |
| `checks.<system>.build` | the site, so `nix flake check` proves it builds |
| `formatter.<system>` | `nixfmt-rfc-style`, for `nix fmt` |
| `devShells.<system>.default` | node, just and nixfmt |

```
nix build                       # the site for the default game
nix build .#packages.x86_64-linux.default
```

The `game` is the MQTT namespace baked into the bundle (`VITE_GAME`, see
`src/lib/game.ts`); `basePath` is where the site is served (`BASE_PATH`,
default `/local/ha-sandbox`).

### The NixOS module

The module does **not** touch the filesystem — the config dir's composition
(www contents, dashboards) belongs to the consumer.
It exposes the built site and its cache-busting version:

```nix
services.uniqueroom-ha-frontend = {
  enable = true;
  game = "pulpecen";
};

# then, in the consumer:
#   config.services.uniqueroom-ha-frontend.package  -> symlink into <config>/www
#   config.services.uniqueroom-ha-frontend.version  -> append as ?v= to the iframe URL
```

## Stack

- SvelteKit 3, Svelte 5 (runes), TypeScript
- Tailwind 4 and shadcn-svelte
- `adapter-static`, prerendered to plain files
- mode-watcher for light and dark mode

The conventions mirror the `sirius` and `uniquegames` projects:
short lines (Prettier 70), subpath imports (`#lib`, `#shadcn`,
`#components`), barrel files, arrow functions, no `$effect`.

## Commands

| command             | what it does                               |
| ------------------- | ------------------------------------------ |
| `npm run dev`       | dev server at http://localhost:5173        |
| `npm run build`     | build to `./build` for `/local/ha-sandbox` |
| `npm run check`     | types                                      |
| `npm run lint`      | prettier + eslint                          |
| `npm run format`    | prettier write                             |
| `just add <name>`   | add shadcn components                      |
| `just deploy <dir>` | rsync build into a HA config folder        |
| `nix build`         | build through the flake                    |

## How embedding works

`src/lib/ha.ts` finds the `hass` object on the parent document:

```ts
window.parent.document.querySelector("home-assistant").hass;
```

That only exists when the page is inside Home Assistant,
so `getHass()` returns `null` in a plain browser tab.
The page then shows the standalone state instead of failing.

## How it is built from discovery

The UI has no hard-coded topics. It subscribes through Home
Assistant and builds itself from what the modules advertise:

- `<game>/available_topics/#` — one retained JSON doc per topic
  (`kind: command|event`, `payloads[].doc`). Commands feed the
  palette and each owner card; events feed the state badges.
- `<game>/available_devices/+` — online / offline per node.
- `<game>/#` — everything, into the log.

This mirrors `op-publish.sh` / `op-subscribe.sh` in
`uniqueroom_room_modules`.

### Membership is open; owners hide themselves

Any owner that advertises on the broker belongs. Replacing a board
needs no redeploy — the new one announces and appears. An owner can
hide itself with `ui: false` in its registry doc (the puzzle's intent),
and the room publishes a retained `<game>/room/blacklist` (JSON array
of owner ids) for the ones that cannot advertise at all (duplicates,
retired boards). The room and the UI apply both. Nothing lives on the
HA side.

### Feedback: published is not happened

A command only reads `confirmed` once the node acknowledges it on
`<game>/<owner>/ack` (`<verb> <command> [id]`, not retained). That is
one channel for both directions: bypass and control commands alike are
acked, and the ack echoes the sender's correlation id. Until it arrives
the command is `pending`; if nothing comes it falls to `unconfirmed`.

### Friction follows the namespace

`<game>/bypass/...` is high risk, so its payloads are press-and-hold
(800 ms). `<game>/control/...` and room commands are a plain click.
Derived from the discovery `category`, so "solve" is not special-cased.

### Room setup is a shared broadcast

The room owns `<game>/control/room/<verb>` (e.g. `setup`). Puzzles
subscribe to that namespace, so one publish reaches all of them;
`esp` already reads `<game>/control/#`, so no ACL change is needed.
Each puzzle that complies publishes `<game>/<puzzle>/ack`
(`setup SETUP <token>`), and the room folds the puzzles' `puzzle_state`s
into `<game>/room/state`: `READY` when every required puzzle is at
baseline, `FINISHED` when every one is done, `IN_PROGRESS` for anything
in between (`NOT_READY` for a missing or offline one). The setup command
carries `confirm: hold`; it is high consequence.

### puzzle_state: what a module must report

The header badge and the setup button follow a per-puzzle lifecycle,
advertised as a retained report:

    <game>/<puzzle>/puzzle_state      READY | IN_PROGRESS | FINISHED

- `READY` — in the boot / freshly-set-up state (matches the declared baseline).
- `IN_PROGRESS` — it has left that state, whether a player or a GM
  moved something.
- `FINISHED` — the puzzle is solved. Reserved for multi-step puzzles;
  nothing emits it yet.

Publish it retained, and republish `READY` when `setup` runs. Schema 2
discovery is atomic — there is no `state` block; tie a command to the
report it moves by the `<module>_state` name.

The room folds the same way: `room/state` is `IN_PROGRESS` when any
required puzzle is. A door-holding maglock latches open (only a manual
`LOCK`, `setup` or a reboot relocks it), so after a run the room stays
`IN_PROGRESS` until a GM re-arms it — the badge names the state, and the
room card lists the puzzles that are off baseline.

This replaces the old `<game>/<puzzle>/phase` event. The mock
(`src/lib/mock/mock-schema.ts`, `ha.mock.ts`) is the reference
implementation.

### UI names: the registry `label`

Code names stay stable and English (`spoon`, `door`, `winery`, `room`);
the UI shows a separate display name. Each owner announces its own in the
registry doc (`<game>/available_topics/<owner>/manifest`, `label`), so
the puzzle manifests and `games/<game>.yaml` (in the node repo) are the
only place a Czech name lives — nothing is guessed in the UI. Falling
back to a prettified id when no label is announced.

### HA entities: the registry `entities`

Not everything the GM drives is an MQTT topic.
The game clock, the voice message and the room's lights/switches/buttons
are plain Home Assistant entities,
so they cannot be advertised per puzzle.
`games/<game>.yaml` (node repo) carries an `entities:` block
(timer, voice pair, controls, the records API),
the room agent announces it in its registry doc (`entities`),
and this UI binds the names to `hass.states` and the HA services
directly.
Puzzle modules and the room ignore the block;
the mock generator emits the same doc, so `npm run dev` shows the same
cards.

### `ui`: which topics the GM UI shows

Discovery is what the UI builds from, but not every discovered topic is
for the GM. A module can set `ui: false` on a topic to keep it out of the
cards and the command palette while it stays discoverable for
`op-publish`, the room agent, and the log — the operator/console topics
(`console`/`REPL`, `sync_state`, the host `ping`/`get_vitals`, `diag`).

The UI never hardcoded those names; it obeys the advertised intent
(`isUiVisible` in `src/lib/topics.ts`). The mock and the host/room agents
pass the flag through, and the manifest view tags such topics `hidden`.

## Local dev without Home Assistant

`npm run dev` injects a fake HASS: an in-browser MQTT broker plus a
few node behaviours, in `src/lib/ha.mock.ts`. The app talks to it
through the same `hass` surface it uses against real Home Assistant
(`mqtt.publish` via `callService`, `mqtt/subscribe` via the WebSocket
API), so the production code path is what runs. Installed from
`src/hooks.client.ts` only when `dev` is true, and tree-shaken from
the production build.

### The mock schema is handed in, not committed

The mock stands in for the owners (the node has no real ESPs on the home
node), so it publishes the discovery docs they would. Those fixtures are
**game-specific and live in the node repo**, not here — this repo stays
game-agnostic. The node repo generates the two halves:

- **Puzzle half** — from the puzzle repository's manifests
  (`protocol/tools/gen_mock_schema.py`).
- **Room/host half** — from the node repo's own manifests:
  `room/topics.yaml`, `host/topics.yaml` and the game labels in
  `games/<game>.yaml` (its `tools/gen_mock_room.py`, sharing
  `room/discovery.py` with the room agent).

The dev server loads them through the `virtual:mock-schema` module
(see `mockSchema` in `vite.config.ts`), which reads the two JSON files
from `MOCK_SCHEMA_DIR`. Point it at the node repo's generated dir:

    MOCK_SCHEMA_DIR=…/uniqueroom_room_modules/ha-sandbox/src/lib/mock \
      VITE_GAME=pulpecen npm run dev

Without `MOCK_SCHEMA_DIR` the mock still runs, just with nothing
advertised (the standalone state).

`mock-schema.ts` only merges the two halves (and rebases the canonical
`winery` namespace to the build's game). The node repo's on-broker seed
imports the same module, so the mock and the seed cannot drift.

## Wiring it into Home Assistant

Build, then copy `build/` into the Home Assistant config:

```sh
npm run build
just deploy ~/Documents/repos/uniqueroom-rpi-main-server
```

That lands in `www/ha-sandbox/`, served at `/local/ha-sandbox/`.

In a NixOS consumer, import the flake and use the module instead
(no manual copy):

```nix
# flake.nix
inputs.uniqueroom-ha-frontend.url = "github:Nattotata/uniqueroom_ha_frontend";
# module
services.uniqueroom-ha-frontend = { enable = true; game = "pulpecen"; };
# symlink config.services.uniqueroom-ha-frontend.package into the config dir's www,
# and version the iframe URL below with config.services.uniqueroom-ha-frontend.version.
```

Show it either with a webpage card on a dashboard:

```yaml
type: iframe
url: /local/ha-sandbox/index.html?v=<version>
aspect_ratio: 100%
```

or as a sidebar panel in `configuration.yaml`
(HA 2026.x removed `panel_iframe`, so use `panel_custom`):

```yaml
panel_custom:
  - name: ha-sandbox
    sidebar_title: Sandbox
    sidebar_icon: mdi:test-tube
    url_path: ha-sandbox
    module_url: /local/ha-sandbox/index.html?v=<version>
    embed_iframe: true
```

## Notes

- The base path lives in `vite.config.ts`
  (`BASE_PATH`, default `/local/ha-sandbox`). `npm run dev` overrides it to
  empty so the dev server sits at the root.
- `export const prerender = true` in `src/routes/+layout.ts`
  makes a real static `index.html`.
  If you add client-side routes and need deep links to survive a
  reload, switch `adapter({ fallback: "index.html" })` in
  `vite.config.ts` for SPA mode.
- Anything in `www/` is served without authentication.

## License

MIT — see [LICENSE](LICENSE).
