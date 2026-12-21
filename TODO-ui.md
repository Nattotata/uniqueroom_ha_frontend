# GM UI improvements

Tracked work for the discovery-driven GM UI (ha-sandbox) and the
protocol/manifests behind it.

## Cards

- [x] Page reads communication, game, then puzzles.
- [x] One communication card (mic + cameras); audio messaging lands there.
- [x] The room card is the game card, titled with the announced game name
      (`Hra` until it arrives).
- [x] Publisher and log are `<details>` blocks, not nested cards.
- [x] All four collapsibles share one `Disclosure` component, so publisher,
      log, diagnostics and manifest look the same.
- [x] Puzzle card hierarchy: setup, manual/automatic, state, buttons, then a
      per-puzzle log (filtered to that owner's topics).
- [x] The palette trigger is hidden (overlaps the publisher); Ctrl-K works.

## Mock (single source)

- [x] The mock is generated, not hand-copied: puzzle half from the puzzle
      repo, room/host half from `room/topics.yaml`, `host/topics.yaml` and
      `games/<game>.yaml`, via `ha-sandbox/tools/gen_mock_room.py`
      (shares `room/discovery.py` with the room agent).
- [x] `just regenerate-mock-schema` / `just check-mock-schema` cover both halves.
- [x] The host agent reads `host/topics.yaml` too (was an inline Nix list).

## States

- [x] Availability vs lifecycle badges are visually distinct.
- [x] Puzzle states are prominent, not a footnote.
- [x] Room folds puzzle states: `READY` when all ready, `FINISHED` when all
      finished, else `IN_PROGRESS`; `NOT_READY` for missing/offline.
- [x] The badge says the wire state (`IN_PROGRESS`), not "needs setup": the
      game may simply be being played. The room card lists
      `Nenasetupované: <puzzle>` for the ones off baseline.

## Names

- [x] Code names stay stable and English; UI names are announced.
- [x] Puzzle manifests carry `label` + `description` + `warning`, emitted in
      the registry doc and rendered on the card.
- [x] `games/<game>.yaml` carries the game label; the room agent announces it
      in its registry and the game card shows it.
- [x] The UI reads owner metadata from `<owner>/manifest` and falls back to a
      prettified id.
- [x] `ui: false` at the owner level hides a puzzle everywhere (card,
      palette, publisher); the room agent ignores it. `games/<game>.yaml`'s
      `blacklist` is now only for owners that cannot advertise.
- [x] Per-puzzle `reset` deleted: `setup` is the one re-arm (firmware refs
      dropped from spoon/metallophone; `signal`/`trigger` bypasses too).

## Commands

- [x] Operator-only commands (`console`/REPL, `sync_state`, host
      `ping`/`get_vitals`, `diag`) carry `ui: false` and stay out of the
      cards and palette.
- [x] `reset` is `ui: false` (setup covers it).

## Protocol / manifests

- [x] `ui` intent field on the topic doc + manifest schemas; `label` on the
      manifest.
- [x] Rename `room/phase` -> `room/state`; v2 `drives`/`values`.
- [x] Prune ghost retained discovery docs (mock seeder + room agent).
- [x] Follow the puzzle repo's `door` -> `lights_candles` rename (game
      `expected` lists, mock responder, docs).

## Fixes

- [x] Guard the UI against stale discovery docs with an invalid `seg`.
- [x] `mqtt-mock.py` skipped the registry `manifest` doc (a `KeyError` on its
      missing `topic`) so the responder never ran; skip non-topic docs.
- [x] Ack every command in `mqtt-mock.py`, not just `bypass`.

## HA entities (timer, voice, switches)

- [x] Entities are announced per game: `games/<game>.yaml` gains an
      `entities:` block, the room agent passes it into its registry doc and the
      mock generator emits it too — no hard-coded entity names in the UI.
- [x] Timer card: the game clock (`entities.timer`), start/pause, ±5 min,
      cancel, live countdown.
- [x] „Zapsat čas“ dialog: prefills the remaining time from the clock, player
      chips and team name, posts to `entities.records`.
- [x] Voice message (hlasovka): record → preview → per-user library
      (`frontend/user_data`) → chunked delivery through
      `shell_command.hlasovka_cast`, `input_text` and `input_button`; lands in
      the communication card next to the mics.
- [x] Lights/switches/buttons card: `light.*` (with brightness),
      `switch.*` / `input_boolean.*` toggles and `input_button.*` press rows,
      driven straight through `hass`.
- [x] Home node gets matching demo helpers (`pulpecen_*` in
      `ha/configuration.yaml`), so the deployed sandbox shows them live.

## Improvements (UX pass)

Things that read wrong or invite misclicks, from a pass over the ported GM
UI. Friction and timer items were reported directly; all of them are
implemented now.

### Friction

- [x] „Konec hry“ (`input_button.*` press rows) holds to trigger like
      „Nasetupovat“ (`HoldButton`), including the pending/confirmed/
      unconfirmed marks. A `button`/`input_button` row only ever fires
      on the hold.
- [x] Lights and switch rows use the drag-to-commit `ToggleSwitch` from
      the manual/automatic mode, not the shadcn `Switch`: a tap (and a
      row click) does nothing, only the full drag commits, and
      „Odesílám…“ / „Nepotvrzeno“ carry over.
- [x] Where „hold vs click“ lives: fixed per shared control — buttons
      hold, toggles drag. No per-entity config for now; if a benign
      press ever appears, `entities.controls` can grow
      `{ entity, confirm, label }` objects.

### Timer

The timer is a stage prop, not a fail condition: groups are helped through
to the finish, so the clock hitting zero nearly never happens. Handle that
edge state gracefully, but do not design around it.

- [x] Transport buttons, in order: Play, Pause, +5, −5, set-to-X
      minutes, Stop. No start/pause toggle, no „Zrušit“; Stop keeps the
      destructive styling.
- [x] ±5 (`timer.change`) buttons are disabled unless the timer is
      running, with a hover hint.
- [x] Stop is disabled when the timer is idle.
- [x] Set-to-X always makes the remaining time X: while running,
      `timer.change` by (X − remaining); from idle or paused,
      `timer.start` with `duration: X` (then `timer.pause` right after,
      if it was paused).
- [x] „Zapsat čas“ moved out of the transport row: it sits next to the
      clock.
- [x] „končí v HH:MM“ shows next to the clock while running; the
      expiry stays best-effort (a „Vypršel“ label and the red clock).

### Feedback

- [x] Toast primitive (`#lib/toast.svelte.js` + `Toaster` in the
      layout); used by the records dialog („Zapsáno“), voice delivery
      („Odesláno do místnosti“ / errors), and library rename/delete.
- [x] HA entity actions show an „Odesílám…“ phase until the entity
      reports the expected state (timer transport, light/switch
      commits, button presses) and „Nepotvrzeno“ when it never does.

### Records dialog

- [x] `jmeno` is the logged-in GM (`hass.user.name`; `user` added to the
      `Hass` type, the mock has one too).
- [x] A stored result toasts „Zapsáno“.

### Voice recorder

- [x] Rename and delete use the shadcn `Dialog`; no `prompt()` /
      `confirm()` left.
- [x] While recording, the row shows the time left before the 120 s
      auto-stop („zbývá 1:47“).

### Names / labels

- [x] The room card's „Nenasetupované: …“ lists the announced labels.
- [x] The card is „Ovládání místnosti“ now; its description says that
      switches are dragged and buttons held.

### Round 2 (timer polish, reported)

- [x] Transport is icon-only (play/pause/stop need no words); the
      adjustments are +1 / −1 / +5 / −5, with the unit („minut“) stated
      once, next to the set input.
- [x] Set-to-X accepts up to 300 minutes, and always sets the remaining
      time exactly. No state label while running — „končí v“ carries the
      useful bit; „Pozastaveno“ / „Vypršel“ only when the clock alone
      cannot say it.
- [x] The timer is part of „Ovládání místnosti“, not a card of its own;
      the card descriptions are gone.
- [x] Press buttons are labelled with what they do (the entity's name,
      e.g. „Konec hry“), not with the interaction („Podržet“), and the
      last-press time is a quiet caption under the button.

### Round 3 (reported)

- [x] Card is „Ovládání hry“ (the game spans rooms), and it moves before
      the communication card; the page header is Czech and the dev
      paragraph is gone.
- [x] Timer rows: transport (play/pause/stop), then +1 / –1, +5 / –5,
      then „X minut [Set]“ — grouped, centred like a keypad on phones
      (`justify-center`), inline on wider screens. The step signs
      are vector marks (lucide), not glyphs: Raleway's `+` sits high and
      small, which read as a superscript next to the digit.
- [x] `games/<game>.yaml` controls entries may be `{ entity, label }`
      („Ukončit hru“ for the end-game button); the UI shows the
      announced label over the HA friendly name.
- [x] Command buttons use `payload.label ?? value`, like the segmented
      choice already did.
- [x] English `doc` lines above setup/command groups removed as noise;
      „Topics manifest“ → „Manifest témat“.
- [x] Ghost owners: the mock prunes stale `available_devices/+` too, so
      a renamed puzzle cannot leave a card behind (the `door` ghost).
- [x] Timer follow-ups: ± nudges show instantly (an optimistic offset
      until the poll catches up) and work on a paused timer (set the
      remaining explicitly, stay paused); an empty/zero set field does
      nothing; the button groups are spaced out, and buttons animate on
      press (translate + scale on `:active`, verified in the built CSS).
- [x] A click registers on a phone: the pressed ±/Set button keeps a
      quick 300 ms tint, and the clock turns brand gold while its time
      changes — colour only, no size pop.
- [x] HA's „not possible to change timer beyond duration“ is designed
      around, not worked around: the timer entity is created long
      (`duration: 05:00:00`) and `entities.timer.minutes` announces the
      game's real length; Play and Set start by moving _down_ from the
      long duration, so every upward nudge has headroom. One clamped
      `timer.change` path, no start-vs-change branching; the dev mock
      refuses beyond-duration changes like HA.
- [x] Puzzle controls and state chips show their announced labels: the
      puzzle protocol gained an optional `label` on topics and payloads
      (schema, generator, and the puzzle manifests), so e.g. the maglock
      reads „Zámek" over „Zamknout / Odemknout" and `switch_state` reads
      „Spínač" instead of the raw leaf. Falls back to the payload value /
      topic leaf when a module announces none.
- [x] One action button: `ActionButton` replaces `HoldButton` — a click
      for low-consequence actions, a hold for high — and both show the
      intent (pending / confirmed / unconfirmed / failed). An async
      `action` is tracked by the button itself; an MQTT command passes
      the node's ack. Used by the command cards, setup, room commands,
      the voice send/save, and the result dialog.
- [x] Camera microphones play: go2rtc's audio-only stream is MPEG-TS
      that hls.js cannot parse (`fragParsingError`); the audio player now
      uses go2rtc's own MSE `<video-stream>`, like the camera tiles, and
      keeps hls.js only for the dev mock playlists.
- [x] The audio focus ducking, DJ-style: playing or previewing a voice
      message fades the room microphones down (not paused) and brings them
      back when the message ends — so a cue never fights the customers.
      Starting a camera/room source pauses a running message preview.
- [x] Hlasovka recording is shaped on the way in: the mic's noisy first
      moments (its own startup transient, and the permission grant on
      first use) are held back by a frame-counting gate, and the recorder
      only starts once the gate opens — so the opening noise is never
      captured, not merely clipped. A gentle compressor + makeup gain
      levels the take. The container's missing duration is patched in
      (WebM carries none), so the length is known before the first play;
      finishing a take no longer plays it back — replay is its own action.
- [x] Recording states are shown: while the browser is asking for the
      mic the button reads „Čekám na mikrofon…", then „Připravuji…" while
      the mic warms up, then „Zastavit" once it is actually recording.
- [x] Repeats are inert: a tap whose delta works out to zero (the shown
      time already carries the pending nudge) does nothing — a
      double-delivered tap cannot move the clock twice. One tap is
      exactly one minute (verified with mouse and touch events).
- [x] Quick ± clicks no longer oscillate (the optimistic offset only
      counts while the entity still reports the pre-change time, so it is
      never double-subtracted); the clock rolls to the new value instead
      of jumping, capped at 700 ms so a throttled tab can't leave a stale
      number.
