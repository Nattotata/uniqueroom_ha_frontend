// The discovery contract, as published by the puzzle modules and the
// room module. One retained JSON document per owned topic:
//
//   winery/available_topics/<owner>/<seg>/<leaf>
//
// See puzzle_modules/mqtt_topics.md and
// uniqueroom_room_modules/op-publish.sh for the source of truth.

import type { TypeDesc } from "./schema.js";

export type Risk = "low" | "medium" | "high";
export type Confirm = "click" | "hold";
export type Seg = "event" | "bypass" | "control";

export interface PayloadDoc {
  value: string;
  // plain-language text for the control, if the raw value is cryptic
  label?: string;
  doc?: string;
}

export interface TopicDoc {
  kind: "command" | "event";
  owner: string;
  topic: string;
  doc: string;
  // short display label (Czech) for the control/chip, when the raw leaf or
  // token is cryptic; announced by the module. Falls back to a prettified leaf.
  label?: string;
  payloads: PayloadDoc[];
  seg: Seg;
  category?: string;
  retain?: boolean;
  break_setup?: boolean;
  // GM-UI intent: false keeps the topic discoverable but out of the cards
  // and the palette (operator/console topics). Defaults to true.
  ui?: boolean;
  // optional wire type; falls back to an enum of `payloads`
  type?: TypeDesc;
  // the report this command drives (a topic), and the action -> state token
  // map where the two vocabularies differ
  drives?: string;
  values?: Record<string, string>;
  // not in the wire schema yet; derived from `seg` unless a module
  // decides to advertise them
  risk: Risk;
  confirm: Confirm;
}

const SEGS: ReadonlySet<string> = new Set([
  "bypass",
  "control",
  "event",
]);

// Owner-level UI metadata: announced once per owner in the registry doc
// (`<game>/available_topics/<owner>/manifest`), not repeated per topic.
export interface OwnerMeta {
  owner: string;
  // display name (Czech, colloquial); falls back to a prettified id
  label?: string;
  // card description and one operational warning
  description?: string;
  warning?: string;
  // false hides the whole owner from the GM UI (and the room ignores it)
  ui?: boolean;
  // HA entities the owner drives directly (announced by the room, from
  // games/<game>.yaml). Not MQTT topics: the UI binds them to hass.states.
  entities?: GameEntities;
}

// The game's Home Assistant entities: things that are not MQTT topics, so
// they cannot be advertised per puzzle. See games/<game>.yaml.
export interface GameEntities {
  // game clock; the object form announces the game's real length (HA's
  // timer is created longer, as headroom for upward nudges)
  timer?: string | GameTimer;
  // GM voice message to the room: the file name written on `text`, the
  // playback triggered by pressing `play`
  voice?: { text: string; play: string };
  // lights, switches and buttons the GM drives; a plain entity id, or an
  // object when the UI name should differ from the HA friendly name
  controls?: (string | GameControl)[];
  // result recording („Zapsat čas“): the API the GM page posts to
  records?: {
    api: string;
    game: string;
    max_minutes: number;
    players: number[];
    // the records app's shared code (sent as `kod`); empty when it has none
    code?: string;
  };
}

export interface GameTimer {
  entity: string;
  // the game's real length; Play starts the clock at this, and it is what
  // the idle clock shows
  minutes?: number;
}

// A `timer` entry, normalized: a plain id and an object both become one.
export const asTimer = (entry: string | GameTimer): GameTimer =>
  typeof entry === "string" ? { entity: entry } : entry;

export interface GameControl {
  entity: string;
  // the UI name (Czech); falls back to the HA friendly name, then the id
  label?: string;
}

// A `controls` entry, normalized: plain ids and objects both become one.
export const asControl = (
  entry: string | GameControl,
): GameControl =>
  typeof entry === "string" ? { entity: entry } : entry;

export const parseDiscoveryTopic = (topic: string) => {
  const parts = topic.split("/");
  return {
    owner: parts[2] ?? "",
    seg: (parts[3] ?? "event") as Seg,
    leaf: parts[4] ?? "",
  };
};

const RISK_BY_SEG: Record<Seg, Risk> = {
  bypass: "high",
  control: "medium",
  event: "low",
};

const normalizePayloads = (raw: unknown): PayloadDoc[] => {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p): PayloadDoc[] => {
    if (typeof p === "string") return [{ value: p }];
    const value = String((p as PayloadDoc)?.value ?? "");
    return value
      ? [
          {
            value,
            label: (p as PayloadDoc).label,
            doc: (p as PayloadDoc).doc,
          },
        ]
      : [];
  });
};

export const parseTopicDoc = (
  discoveryTopic: string,
  raw: string,
): TopicDoc | null => {
  let json: Partial<TopicDoc>;
  try {
    json = JSON.parse(raw) as Partial<TopicDoc>;
  } catch {
    return null;
  }
  if (!json.topic) return null;

  const { owner, seg } = parseDiscoveryTopic(discoveryTopic);
  // A stale retained doc from an older schema can sit under a segment that is
  // no longer valid (`command`, `report`, ...). Ignore it rather than render a
  // ghost control next to the live one.
  if (!SEGS.has(seg)) return null;
  const risk = (json.risk as Risk) ?? RISK_BY_SEG[seg];
  return {
    kind: json.kind === "event" ? "event" : "command",
    owner: json.owner ?? owner,
    topic: json.topic,
    doc: json.doc ?? "",
    label: json.label,
    payloads: normalizePayloads(json.payloads),
    seg,
    category: json.category,
    retain: json.retain,
    break_setup: json.break_setup,
    ui: json.ui === false ? false : true,
    type: json.type as TypeDesc | undefined,
    drives: json.drives as string | undefined,
    values: json.values as Record<string, string> | undefined,
    risk,
    confirm:
      (json.confirm as Confirm) ??
      (risk === "high" ? "hold" : "click"),
  };
};

export const leafOf = (topic: string) =>
  topic.split("/").pop() ?? topic;

// The puzzle-wide automatic/manual switch, advertised as an AUTO/MANUAL
// command. It is the GM's main override — check on the players, then
// drive the puzzle by hand — so it is rendered first and loud.
export const isModeDoc = (doc: TopicDoc) =>
  doc.kind === "command" &&
  doc.payloads.length === 2 &&
  doc.payloads.some((p) => p.value === "AUTO") &&
  doc.payloads.some((p) => p.value === "MANUAL");

// Setup re-initialises a puzzle's outputs and detector. Consequential,
// so it leads the card and is always a hold-to-call, whatever the
// module advertises.
export const isSetupDoc = (doc: TopicDoc) =>
  doc.kind === "command" && leafOf(doc.topic) === "setup";

// Whether a discovered topic belongs in the GM UI. The module declares it
// (`ui: false`); the UI just obeys, so operator/console topics stay out of
// the cards and palette without a hardcoded name list.
export const isUiVisible = (doc: TopicDoc) => doc.ui !== false;
