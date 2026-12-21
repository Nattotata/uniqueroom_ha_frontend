import type { Hass } from "./ha.js";
import { GAME } from "./game.js";
import {
  buildMockSchema,
  type PuzzleSchema,
  type RoomSchema,
} from "./mock/mock-schema.js";
import fixtures from "virtual:mock-schema";

// Dev-only stand-in for Home Assistant: a tiny in-browser MQTT broker
// plus a node simulator. The app talks to it through the same `hass`
// surface it would use against real Home Assistant (mqtt.publish via
// callService, mqtt/subscribe via the WebSocket API), so the production
// code path is what runs in dev.
//
// Everything is inside `installMockHass` on purpose: the module then
// has no top-level side effects and is dropped from production builds.
//
// The advertised docs and boot values come from `virtual:mock-schema`, which
// the dev server fills from the two generated halves under MOCK_SCHEMA_DIR.
// Those are game fixtures, produced by the node repo from the puzzle and room
// manifests; this repo commits none, so it stays game-agnostic.

interface Envelope {
  topic: string;
  payload: string;
  retain: boolean;
}

type Listener = (message: Envelope) => void;

export const installMockHass = () => {
  if (document.querySelector("home-assistant")) return;

  const mockSchema = buildMockSchema(
    GAME,
    fixtures.puzzles as PuzzleSchema,
    fixtures.room as RoomSchema,
  );

  // Command topic -> its discovery doc, for the node behaviours below.
  const DOCS: Record<string, Record<string, unknown>> = {};
  for (const d of mockSchema.docs) {
    if (
      d.body.kind === "command" &&
      typeof d.body.topic === "string"
    ) {
      DOCS[d.body.topic] = d.body;
    }
  }

  // The puzzles the mock room distributes setup to (everything but the room,
  // the host, and the blacklisted legacy alias).
  const PUZZLES = Object.keys(mockSchema.available).filter(
    (owner) =>
      owner !== "room" &&
      owner !== "mqtt_node" &&
      owner !== "tmp_metallophone",
  );

  const retained = new Map<string, string>();
  const listeners = new Set<{ pattern: string; cb: Listener }>();

  const matches = (pattern: string, topic: string): boolean => {
    const p = pattern.split("/");
    const t = topic.split("/");
    for (let i = 0; i < p.length; i++) {
      if (p[i] === "#") return true;
      if (p[i] === "+") {
        if (t[i] === undefined) return false;
        continue;
      }
      if (p[i] !== t[i]) return false;
    }
    return p.length === t.length;
  };

  const emit = (topic: string, payload: string, retain: boolean) => {
    for (const listener of listeners) {
      if (matches(listener.pattern, topic)) {
        listener.cb({ topic, payload, retain });
      }
    }
  };

  const publish = (
    topic: string,
    payload: string,
    retain = false,
  ) => {
    if (retain) retained.set(topic, payload);
    emit(topic, payload, retain);
  };

  const subscribe = (pattern: string, cb: Listener) => {
    const listener = { pattern, cb };
    listeners.add(listener);
    // retained messages arrive on subscribe, like a real broker
    for (const [topic, payload] of retained) {
      if (matches(pattern, topic))
        cb({ topic, payload, retain: true });
    }
    return () => {
      listeners.delete(listener);
    };
  };

  // --- a few node behaviours, so commands cause something ------------

  // A node only notices a command on its next MQTT poll, so a publish is
  // not acted on the instant it lands. Model that ~1 s latency here so the
  // buttons feel async, like the real ESP32 nodes.
  const POLL_MS = 1000;

  // A command is "<verb> <command> [id]"; the ack echoes it on <owner>/ack.
  const ack = (owner: string, verb: string, value: string) =>
    publish(`${GAME}/${owner}/ack`, `${verb} ${value}`, false);

  // The room folds its puzzles the way a puzzle folds its modules: READY
  // when every one is at baseline, FINISHED when every one is done, else
  // IN_PROGRESS. The mock is the room here, so it tracks what it reported.
  const puzzleStates: Record<string, string> = {};
  for (const owner of PUZZLES) puzzleStates[owner] = "READY";

  const publishRoomState = () => {
    const states = PUZZLES.map((owner) => puzzleStates[owner]);
    const state = states.every((s) => s === "READY")
      ? "READY"
      : states.every((s) => s === "FINISHED")
        ? "FINISHED"
        : "IN_PROGRESS";
    publish(`${GAME}/room/state`, state, true);
  };

  // A setup is a soft reset: outputs and mode snap back to their boot
  // state, while Wi-Fi and MQTT stay up. The seed is the boot state.
  const bootReset = (owner: string) => {
    const prefix = `${GAME}/${owner}/`;
    for (const [topic, value] of Object.entries(mockSchema.events)) {
      if (topic.startsWith(prefix)) publish(topic, value, true);
    }
    puzzleStates[owner] = "READY";
    publish(`${GAME}/${owner}/puzzle_state`, "READY", true);
    publishRoomState();
  };

  const reactState = (
    owner: string,
    ns: string,
    leaf: string,
    command: string,
  ) => {
    if (leaf === "setup") {
      bootReset(owner);
      return;
    }

    const set = (event: string, payload: string) =>
      publish(`${GAME}/${owner}/${event}`, payload, true);
    // A manual change moves the puzzle off its boot state, so it is no longer
    // READY: report IN_PROGRESS until it is set up again.
    const disturb = () => {
      puzzleStates[owner] = "IN_PROGRESS";
      publish(`${GAME}/${owner}/puzzle_state`, "IN_PROGRESS", true);
      publishRoomState();
    };
    const doc = DOCS[`${GAME}/${ns}/${owner}/${leaf}`];

    // A trigger holds both outputs, which no single `drives` expresses.
    if (leaf === "trigger" && command === "TRIGGER") {
      disturb();
      set("door_state", "UNLOCKED");
      set("light_state", "ON");
      return;
    }

    disturb();

    // A solve also fires the momentary solved pulse (its `drives` is the run).
    if (leaf === "solve" && command === "SOLVE") {
      set("solved", "SOLVED");
      if (owner === "metallophone") {
        publish(
          `${GAME}/${owner}/strike`,
          JSON.stringify({
            bar: "G5",
            e: 38074,
            onset: 68732,
            norms: { G5: 19.9, D6: 9.4, "A#6": 3.8 },
            margin: 2.1,
            votes: ["G5", "G5", "G5"],
            match: true,
          }),
          false,
        );
      }
      setTimeout(() => set("solved", "RELEASED"), 2500);
    }

    // Everything else is generic: report the state the command drives, mapping
    // the action token to the state token with the doc's `values`.
    const drives = doc?.drives;
    if (typeof drives === "string") {
      const values = (doc?.values ?? {}) as Record<string, string>;
      publish(drives, values[command] ?? command, true);
    }
  };

  // Stand-in for the room module: on a shared setup broadcast, the
  // puzzles comply one by one, then the room reports its state.
  const roomSetup = (token: string) => {
    publish(`${GAME}/room/state`, "SETUP", true);
    PUZZLES.forEach((owner, i) =>
      setTimeout(
        () => {
          publish(
            `${GAME}/${owner}/ack`,
            `setup SETUP ${token}`,
            false,
          );
          bootReset(owner);
        },
        500 + i * 350,
      ),
    );
    setTimeout(() => publishRoomState(), 1900);
  };

  const react = (topic: string, value: string) => {
    const fields = value.split(/\s+/);
    if (
      topic === `${GAME}/control/room/setup` &&
      fields[0] === "SETUP"
    ) {
      roomSetup(fields[1] ?? String(Date.now()));
      return;
    }

    const [game, ns, owner, leaf] = topic.split("/");
    if (game !== GAME || !owner || !leaf) return;
    if (ns !== "bypass" && ns !== "control") return;

    // Every command is acked, bypass and control alike.
    setTimeout(() => ack(owner, leaf, value), POLL_MS);
    setTimeout(
      () => reactState(owner, ns, leaf, value.split(/\s+/)[0]),
      POLL_MS,
    );
  };

  // A few PTZ entities, so the camera pad shows in dev. In production
  // these come from the tapo_control integration; the pad hides itself
  // when they are absent.
  const ptzStates = {
    "button.tapo_pulpecen_move_up": {
      state: "unknown",
      attributes: {},
    },
    "button.tapo_pulpecen_move_down": {
      state: "unknown",
      attributes: {},
    },
    "button.tapo_pulpecen_move_left": {
      state: "unknown",
      attributes: {},
    },
    "button.tapo_pulpecen_move_right": {
      state: "unknown",
      attributes: {},
    },
    "button.tapo_pulpecen_calibrate": {
      state: "unknown",
      attributes: {},
    },
    "number.tapo_pulpecen_movement_angle": {
      state: "15",
      attributes: { min: 5, max: 90, step: 5 },
    },
    "select.tapo_pulpecen_move_to_preset": {
      state: "unknown",
      attributes: { options: ["Vstup", "Stůl", "Sejf"] },
    },
  };

  // --- HA entities the GM UI drives (timer, voice, switches) ----------
  //
  // The room registry advertises them (`entities` in its registry body,
  // from the generated schema); the UI binds them to hass.states, so the
  // mock has to expose them like HA would. The states object is replaced
  // wholesale on every change, the way HA swaps `hass`, so the app's
  // poller notices.

  interface MockEntity {
    state: string;
    attributes: Record<string, unknown>;
  }

  const roomRegistry = mockSchema.docs.find(
    (doc) => doc.body.owner === "room" && !("topic" in doc.body),
  );
  const gameEntities = (roomRegistry?.body.entities ?? {}) as {
    timer?: string | { entity?: string; minutes?: number };
    voice?: { text?: string; play?: string };
    controls?: (string | { entity?: string })[];
  };

  const states: Record<string, MockEntity> = { ...ptzStates };

  // The configured duration per timer, so cancel/finish reset to it the
  // way HA does ("resets to its configured value").
  const configuredTimers: Record<string, number> = {};

  const prettyId = (id: string) =>
    (id.split(".")[1] ?? id)
      .replaceAll("_", " ")
      .replace(/^./, (char) => char.toUpperCase());

  const seedEntity = (id: string | undefined) => {
    if (!id || states[id]) return;
    const domain = id.split(".")[0];
    const attributes: Record<string, unknown> = {
      friendly_name: prettyId(id),
    };
    if (domain === "timer") {
      // Created long, as headroom: HA refuses to grow a timer past its
      // run's duration, so the run is created generously long and started
      // by moving down to the game's length.
      configuredTimers[id] = 300 * 60;
      states[id] = {
        state: "idle",
        attributes: {
          ...attributes,
          duration: "05:00:00",
          remaining: "05:00:00",
        },
      };
    } else if (domain === "input_button" || domain === "button") {
      states[id] = { state: "unknown", attributes };
    } else if (domain === "input_text") {
      states[id] = { state: "", attributes };
    } else {
      states[id] = { state: "off", attributes };
    }
  };

  const controlIds = (gameEntities.controls ?? []).map((entry) =>
    typeof entry === "string" ? entry : (entry.entity ?? ""),
  );

  const timerId =
    typeof gameEntities.timer === "string"
      ? gameEntities.timer
      : gameEntities.timer?.entity;

  for (const id of [
    timerId,
    gameEntities.voice?.text,
    gameEntities.voice?.play,
    ...controlIds,
  ]) {
    seedEntity(id);
  }

  // --- entity services: enough of timer/light/helpers to drive the UI --

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const fmtDur = (seconds: number) => {
    const s = Math.max(0, Math.round(seconds));
    return `${pad2(Math.floor(s / 3600))}:${pad2(
      Math.floor((s % 3600) / 60),
    )}:${pad2(s % 60)}`;
  };
  // "HH:MM:SS" or seconds; a leading "-" subtracts (timer.change).
  const toSecs = (value: unknown): number => {
    if (typeof value === "number" && Number.isFinite(value))
      return value;
    if (typeof value !== "string") return 0;
    const text = value.trim();
    const sign = text.startsWith("-") ? -1 : 1;
    const parts = text.replace(/^-/, "").split(":").map(Number);
    if (parts.some((part) => !Number.isFinite(part))) return 0;
    const abs =
      parts.length === 3
        ? parts[0] * 3600 + parts[1] * 60 + parts[2]
        : parts.length === 2
          ? parts[0] * 60 + parts[1]
          : (parts[0] ?? 0);
    return sign * abs;
  };
  const remainingOf = (entity: MockEntity) => {
    if (entity.state === "active") {
      const finish = Date.parse(
        String(entity.attributes.finishes_at ?? ""),
      );
      if (Number.isFinite(finish))
        return Math.max(0, (finish - Date.now()) / 1000);
    }
    return toSecs(
      entity.state === "paused"
        ? entity.attributes.remaining
        : entity.attributes.duration,
    );
  };

  const entityService = (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
  ): boolean => {
    const id = String(data?.entity_id ?? "");
    const entity = states[id];
    if (!entity) return false;

    if (domain === "timer") {
      // Cancel and finish reset to the configured duration, the way HA
      // does; extending a run grows only that run.
      const configured = () =>
        configuredTimers[id] ?? toSecs(entity.attributes.duration);
      if (service === "start") {
        // No duration: resume a paused timer with what was left, or
        // (re)start an idle one with its configured duration.
        const explicit = data?.duration !== undefined;
        const left = explicit
          ? toSecs(data?.duration)
          : entity.state === "paused"
            ? toSecs(entity.attributes.remaining)
            : configured();
        states[id] = {
          ...entity,
          state: "active",
          attributes: {
            ...entity.attributes,
            duration: explicit
              ? fmtDur(left)
              : entity.attributes.duration,
            remaining: fmtDur(left),
            finishes_at: new Date(
              Date.now() + left * 1000,
            ).toISOString(),
          },
        };
      } else if (service === "pause") {
        if (entity.state === "active")
          states[id] = {
            ...entity,
            state: "paused",
            attributes: {
              ...entity.attributes,
              remaining: fmtDur(remainingOf(entity)),
            },
          };
      } else if (service === "cancel") {
        const duration = configured();
        states[id] = {
          ...entity,
          state: "idle",
          attributes: {
            ...entity.attributes,
            duration: fmtDur(duration),
            remaining: fmtDur(duration),
          },
        };
      } else if (service === "finish") {
        const duration = configured();
        states[id] = {
          ...entity,
          state: "idle",
          attributes: {
            ...entity.attributes,
            duration: fmtDur(duration),
            remaining: fmtDur(0),
          },
        };
      } else if (service === "change" && entity.state === "active") {
        // Only a running timer takes time, and HA refuses to push the
        // remaining time past the run's duration ("not possible to change
        // timer ... beyond duration") — the UI restarts such a timer with
        // the new duration instead.
        const next = Math.max(
          0,
          remainingOf(entity) + toSecs(data?.duration),
        );
        if (next > toSecs(entity.attributes.duration)) {
          throw new Error(
            `Not possible to change timer ${id} beyond duration`,
          );
        }
        states[id] = {
          ...entity,
          attributes: {
            ...entity.attributes,
            remaining: fmtDur(next),
            finishes_at: new Date(
              Date.now() + next * 1000,
            ).toISOString(),
          },
        };
      }
      return true;
    }

    if (
      domain === "light" ||
      domain === "switch" ||
      domain === "input_boolean"
    ) {
      const on =
        service === "toggle"
          ? entity.state !== "on"
          : service === "turn_on";
      states[id] = {
        ...entity,
        state: on ? "on" : "off",
        attributes:
          domain === "light" && on
            ? { ...entity.attributes, brightness: 180 }
            : entity.attributes,
      };
      return true;
    }

    if (domain === "input_button" || domain === "button") {
      if (service === "press")
        states[id] = { ...entity, state: new Date().toISOString() };
      return true;
    }

    if (domain === "input_text") {
      if (service === "set_value")
        states[id] = { ...entity, state: String(data?.value ?? "") };
      return true;
    }

    return false;
  };

  // A stand-in for tapo_ptz: track each camera's angle and refuse past the
  // range, so the pad's queue/refusal UI can be exercised without a camera.
  const PTZ_LIMIT = 90;
  const ptzPos: Record<string, { x: number; y: number }> = {};

  // Per-account scratch for `frontend/*_user_data` (the voice library).
  const userData = new Map<string, unknown>();

  const element = document.createElement(
    "home-assistant",
  ) as HTMLElement & {
    hass?: Hass;
  };
  element.style.display = "none";
  document.body.appendChild(element);

  const callWS = (message: Record<string, unknown>) => {
    const type = String(message.type ?? "");
    const key = String(message.key ?? "");
    if (type === "frontend/get_user_data")
      return Promise.resolve({ value: userData.get(key) ?? null });
    if (type === "frontend/set_user_data") {
      userData.set(key, message.value ?? null);
      return Promise.resolve(null);
    }
    return Promise.resolve(null);
  };

  const makeHass = (): Hass => ({
    states: { ...states },
    callService,
    callWS,
    user: { name: "Sandbox GM", id: "sandbox" },
    connection: {
      subscribeMessage: (handler, message) => {
        if (message.type === "mqtt/subscribe") {
          const pattern = String(message.topic ?? "");
          const unsubscribe = subscribe(pattern, (m) => handler(m));
          return Promise.resolve(unsubscribe);
        }
        return Promise.resolve(() => undefined);
      },
    },
  });

  const sync = () => {
    element.hass = makeHass();
  };

  const callService = (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
  ) => {
    if (domain === "mqtt" && service === "publish") {
      const topic = String(data?.topic ?? "");
      const payload = String(data?.payload ?? "");
      publish(topic, payload, Boolean(data?.retain));
      react(topic, payload);
    } else if (domain === "tapo_ptz") {
      const pos = (ptzPos[String(data?.camera ?? "")] ??= {
        x: 0,
        y: 0,
      });
      if (service === "calibrate") {
        pos.x = 0;
        pos.y = 0;
        return Promise.resolve({ ok: true });
      }
      pos.x += Number(data?.x ?? 0);
      pos.y += Number(data?.y ?? 0);
      if (
        Math.abs(pos.x) > PTZ_LIMIT ||
        Math.abs(pos.y) > PTZ_LIMIT
      ) {
        pos.x = Math.max(-PTZ_LIMIT, Math.min(PTZ_LIMIT, pos.x));
        pos.y = Math.max(-PTZ_LIMIT, Math.min(PTZ_LIMIT, pos.y));
        return Promise.resolve({
          ok: false,
          error:
            "Maximum Pan/Tilt range reached (MOTOR_LOCKED_ROTOR)",
          code: -64304,
        });
      }
      return Promise.resolve({ ok: true });
    } else if (domain === "homeassistant" && service === "toggle") {
      const id = String(data?.entity_id ?? "");
      entityService(id.split(".")[0], "toggle", data);
      sync();
    } else {
      // A refused service call rejects the promise, the way HA does.
      try {
        if (entityService(domain, service, data)) sync();
      } catch (error) {
        return Promise.reject(error);
      }
    }
    return Promise.resolve(null);
  };

  // Seed the retained discovery docs, availability, and boot values.
  for (const doc of mockSchema.docs) {
    retained.set(doc.topic, JSON.stringify(doc.body));
  }
  for (const [owner, value] of Object.entries(mockSchema.available)) {
    retained.set(`${GAME}/available_devices/${owner}`, value);
  }
  for (const [topic, value] of Object.entries(mockSchema.events)) {
    retained.set(topic, value);
  }

  sync();
};
