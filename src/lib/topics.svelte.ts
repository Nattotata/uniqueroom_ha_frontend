import {
  publishMqtt,
  subscribeMqtt,
  type Hass,
  type MqttMessage,
} from "#lib/ha.js";
import { onHass, startHass } from "#lib/hass.svelte.js";
import {
  leafOf,
  parseTopicDoc,
  type OwnerMeta,
  type TopicDoc,
} from "#lib/topics.js";
import { validate } from "#lib/schema.js";
import { GAME } from "#lib/game.js";

// Discovery is the source of truth: the UI builds itself from whatever
// the modules advertise on the broker, exactly like op-publish.sh does.

export type Availability = "online" | "offline" | "unknown";

// Published is not "happened": a bypass is only real once the node
// acknowledges it on its own topic.
export type Feedback =
  | "idle"
  | "pending"
  | "confirmed"
  | "sent"
  | "unconfirmed"
  | "failed";

export interface Owner {
  id: string;
  availability: Availability;
  docs: TopicDoc[];
  events: Record<string, string>;
}

export interface InFlight {
  state: Feedback;
  at: number;
}

export interface LogEntry {
  id: number;
  at: number;
  topic: string;
  payload: string;
  retain: boolean;
  // undefined when the topic is not a known event to validate
  valid?: boolean;
}

const DISCOVERY = `${GAME}/available_topics/#`;
const DEVICES = `${GAME}/available_devices/+`;
const EVERYTHING = `${GAME}/#`;
const ACK_TIMEOUT = 6000;
const LOG_MAX = 500;

export const store = $state({
  connected: false,
  roomState: "unknown",
  // owner id -> announced UI metadata, from the owner's registry doc
  meta: {} as Record<string, OwnerMeta>,
  blacklist: [] as string[],
  owners: {} as Record<string, Owner>,
  commands: {} as Record<string, InFlight>,
  log: [] as LogEntry[],
  // event topic -> last payload failed its advertised schema (drift)
  invalid: {} as Record<string, boolean>,
});

let hass: Hass | null = null;
let subscribed = false;
let logId = 0;
const docsByTopic: Record<string, TopicDoc> = {};

// A command is identified by owner + topic + payload, the same tuple
// op-publish.sh uses.
const keyOf = (owner: string, topic: string, value: string) =>
  `${owner}|${topic}|${value}`;

export const feedbackFor = (doc: TopicDoc, value: string): Feedback =>
  store.commands[keyOf(doc.owner, doc.topic, value)]?.state ?? "idle";

// A command's terminal state is a moment, not a state: the durable
// state lives in the events (the active segment, the setup badge). Once
// a command resolves, fall back to idle so no button keeps a stale mark.
const SETTLE_MS = 1500;
const settle = (key: string) => {
  setTimeout(() => {
    const state = store.commands[key]?.state;
    if (state === "sent" || state === "confirmed") {
      store.commands[key] = { state: "idle", at: Date.now() };
    }
  }, SETTLE_MS);
};

const ensureOwner = (id: string): Owner => {
  const existing = store.owners[id];
  if (existing) return existing;
  const owner: Owner = {
    id,
    availability: "unknown",
    docs: [],
    events: {},
  };
  store.owners[id] = owner;
  return owner;
};

const onDiscovery = (message: MqttMessage) => {
  // The registry doc (`<owner>/manifest`) is not a topic: it lists the
  // owner's docs and carries its UI metadata (label/description/warning/ui).
  if (message.topic.endsWith("/manifest")) {
    try {
      const body = JSON.parse(message.payload) as OwnerMeta;
      if (body.owner) store.meta[body.owner] = body;
    } catch {
      // a malformed registry just means no metadata
    }
    return;
  }
  const doc = parseTopicDoc(message.topic, message.payload);
  if (!doc) return;
  const owner = ensureOwner(doc.owner);
  if (!owner.docs.some((d) => d.topic === doc.topic)) {
    owner.docs.push(doc);
  }
  docsByTopic[doc.topic] = doc;
};

const onDevice = (message: MqttMessage) => {
  const id = message.topic.split("/")[2] ?? "";
  if (!id) return;
  ensureOwner(id).availability =
    message.payload === "online"
      ? "online"
      : message.payload === "offline"
        ? "offline"
        : "unknown";
};

const resolveAck = (ownerId: string, payload: string) => {
  // ack payload is "<verb> <command> [id]", e.g. "maglock LOCK".
  const fields = payload.trim().split(/\s+/);
  const verb = fields[0];
  const command = fields[1];
  for (const key in store.commands) {
    if (store.commands[key].state !== "pending") continue;
    const [owner, topic, value] = key.split("|");
    if (owner !== ownerId) continue;
    if (verb === leafOf(topic) && command === value.split(/\s+/)[0]) {
      store.commands[key] = { state: "confirmed", at: Date.now() };
      settle(key);
    }
  }
};

const onAnything = (message: MqttMessage) => {
  const doc = docsByTopic[message.topic];
  const event = doc?.kind === "event" ? doc : null;
  const check = event ? validate(event, message.payload) : null;

  store.log.unshift({
    id: ++logId,
    at: Date.now(),
    topic: message.topic,
    payload: message.payload,
    retain: message.retain,
    valid: check?.ok,
  });
  if (store.log.length > LOG_MAX) store.log.splice(LOG_MAX);

  const ownerId = message.topic.split("/")[1] ?? "";
  const owner = store.owners[ownerId];
  const structural =
    message.topic.includes("available_topics") ||
    message.topic.includes("available_devices");
  if (owner && !structural)
    owner.events[message.topic] = message.payload;

  // Every advertised event is parsed against its schema; a payload it
  // does not accept is drift, surfaced rather than silently shown.
  if (event && check) store.invalid[message.topic] = !check.ok;

  if (message.topic === `${GAME}/room/state`) {
    store.roomState = message.payload;
  }

  if (message.topic === `${GAME}/room/blacklist`) {
    try {
      const list = JSON.parse(message.payload);
      if (Array.isArray(list)) store.blacklist = list.map(String);
    } catch {
      // a malformed blacklist just means "nothing ignored"
    }
  }

  if (message.topic.endsWith("/ack")) {
    resolveAck(ownerId, message.payload);
  }
};

export const dispatch = async (doc: TopicDoc, value: string) => {
  if (!hass || doc.kind === "event") return;
  const key = keyOf(doc.owner, doc.topic, value);

  // Validate before publish; a bad payload never reaches the broker.
  if (!validate(doc, value).ok) {
    store.commands[key] = { state: "failed", at: Date.now() };
    return;
  }

  store.commands[key] = { state: "pending", at: Date.now() };

  try {
    await publishMqtt(hass, doc.topic, value);
  } catch {
    store.commands[key] = { state: "failed", at: Date.now() };
    return;
  }

  // Every command is acknowledged on <owner>/ack now (bypass and control
  // alike); a still-pending command expires to "unconfirmed".
  const expire = () =>
    setTimeout(() => {
      if (store.commands[key]?.state === "pending") {
        store.commands[key] = {
          state: "unconfirmed",
          at: Date.now(),
        };
      }
    }, ACK_TIMEOUT);
  expire();
};

export const clearLog = () => {
  store.log.splice(0);
};

export const connect = () => {
  startHass();
  onHass((h) => {
    hass = h;
    store.connected = true;
    if (subscribed) return;
    subscribed = true;
    subscribeMqtt(h, DISCOVERY, onDiscovery);
    subscribeMqtt(h, DEVICES, onDevice);
    subscribeMqtt(h, EVERYTHING, onAnything);
  });
};

// Membership is open: any owner that advertises on the broker is in. The room
// publishes a blacklist of owners to ignore (duplicates, retired boards), and
// an owner can also hide itself with `ui: false` in its registry doc; the UI
// just applies both.
export const isOwnerVisible = (id: string) =>
  !store.blacklist.includes(id) && store.meta[id]?.ui !== false;

export const visibleOwners = () =>
  Object.keys(store.owners).filter(isOwnerVisible).sort();
