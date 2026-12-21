<script lang="ts">
  import { onMount } from "svelte";
  import { Lightbulb, Power } from "@lucide/svelte";
  import * as Card from "#shadcn/card";
  import { Caption, Muted } from "#components/typography";
  import { getHassInstance } from "#lib/hass.svelte.js";
  import type { HassEntity } from "#lib/ha.js";
  import type { Feedback } from "#lib/topics.svelte.js";
  import {
    asControl,
    type GameControl,
    type GameEntities,
    type GameTimer as GameTimerConfig,
  } from "#lib/topics.js";
  import GameTimer from "./GameTimer.svelte";
  import ActionButton from "./ActionButton.svelte";
  import ToggleSwitch from "./ToggleSwitch.svelte";

  interface Props {
    // the game clock, announced in the room registry
    timer?: string | GameTimerConfig;
    // result-recording API for the clock
    records?: GameEntities["records"];
    // HA entities driven directly (light.*, switch.*, input_boolean.*,
    // input_button.* / button.*), announced in the room registry; a plain
    // id or `{ entity, label }` when the UI name differs from HA's
    entities: (string | GameControl)[];
  }

  const { timer, records, entities }: Props = $props();

  const controls = $derived(entities.map(asControl));

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";

  const hass = $derived(getHassInstance());

  const domainOf = (id: string) => id.split(".")[0];
  const isToggle = (id: string) =>
    ["light", "switch", "input_boolean"].includes(domainOf(id));
  const isPress = (id: string) =>
    ["input_button", "button"].includes(domainOf(id));

  // Friction follows the consequence, the way MQTT bypass commands hold:
  // switches and lights are dragged to commit, buttons are held. Neither
  // the row nor a plain tap ever fires — the misclick is the problem.
  interface Wish {
    // the state we expect ("on"/"off"), or "pressed" for a button
    target: string;
    // the button's state before the press (its state is a timestamp)
    previous: string;
    at: number;
  }

  const PENDING_MS = 4000;
  const CONFIRM_MS = 1500;

  let wishes = $state<Record<string, Wish>>({});
  let failed = $state<Record<string, boolean>>({});
  let confirmed = $state<Record<string, boolean>>({});

  const without = <T,>(record: Record<string, T>, key: string) =>
    Object.fromEntries(
      Object.entries(record).filter(([id]) => id !== key),
    ) as Record<string, T>;

  // Resolve a wish when the entity reports it; anything older than
  // PENDING_MS never arrived — that is what „Nepotvrzeno“ shows.
  onMount(() => {
    const tick = setInterval(() => {
      const now = Date.now();
      const current = hass?.states ?? {};
      for (const [id, wish] of Object.entries(wishes)) {
        const state = current[id]?.state;
        const seen =
          wish.target === "pressed"
            ? state !== wish.previous
            : state === wish.target;
        if (seen) {
          wishes = without(wishes, id);
          if (wish.target === "pressed") {
            confirmed = { ...confirmed, [id]: true };
            setTimeout(
              () => (confirmed = without(confirmed, id)),
              CONFIRM_MS,
            );
          }
        } else if (now - wish.at > PENDING_MS) {
          wishes = without(wishes, id);
          failed = { ...failed, [id]: true };
          setTimeout(
            () => (failed = without(failed, id)),
            PENDING_MS,
          );
        }
      }
    }, 500);
    return () => clearInterval(tick);
  });

  const stateOf = (id: string): HassEntity | undefined =>
    hass?.states[id];
  const nameOf = (id: string, entity?: HassEntity) =>
    String(entity?.attributes.friendly_name ?? id);
  // The announced label wins over the HA name, which wins over the id.
  const displayName = (control: GameControl, entity?: HassEntity) =>
    control.label ?? nameOf(control.entity, entity);

  const commitToggle = (id: string, next: boolean) => {
    failed = without(failed, id);
    wishes = {
      ...wishes,
      [id]: {
        target: next ? "on" : "off",
        previous: "",
        at: Date.now(),
      },
    };
    void hass
      ?.callService(domainOf(id), next ? "turn_on" : "turn_off", {
        entity_id: id,
      })
      .catch(() => undefined);
  };

  const pressEntity = (id: string) => {
    failed = without(failed, id);
    wishes = {
      ...wishes,
      [id]: {
        target: "pressed",
        previous: hass?.states[id]?.state ?? "",
        at: Date.now(),
      },
    };
    void hass
      ?.callService(domainOf(id), "press", { entity_id: id })
      .catch(() => undefined);
  };

  const pressFeedback = (id: string): Feedback => {
    if (wishes[id]) return "pending";
    if (failed[id]) return "unconfirmed";
    if (confirmed[id]) return "confirmed";
    return "idle";
  };

  const onText = (entity?: HassEntity) => {
    if (!entity) return "—";
    if (entity.state === "unavailable") return "Nedostupné";
    return entity.state === "on" ? "Zapnuto" : "Vypnuto";
  };

  // A light also reports its brightness while on.
  const lightText = (entity?: HassEntity) => {
    if (!entity || entity.state !== "on") return onText(entity);
    const brightness = entity.attributes.brightness;
    return typeof brightness === "number"
      ? `Zapnuto · ${Math.round((brightness / 255) * 100)} %`
      : "Zapnuto";
  };

  const toggleText = (id: string, entity?: HassEntity) => {
    if (wishes[id]) return "Odesílám…";
    if (failed[id]) return "Nepotvrzeno";
    return domainOf(id) === "light"
      ? lightText(entity)
      : onText(entity);
  };

  // The slider follows the requested side while the wish is in flight.
  const toggleOn = (id: string, entity?: HassEntity) =>
    wishes[id] ? wishes[id].target === "on" : entity?.state === "on";

  // An input_button's state is the time it was last pressed.
  const pressedAt = (entity?: HassEntity) => {
    const at = Date.parse(entity?.state ?? "");
    if (!Number.isFinite(at)) return "";
    return new Date(at).toLocaleTimeString("cs-CZ", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const showPressed = (id: string, entity?: HassEntity) =>
    !wishes[id] &&
    !failed[id] &&
    !confirmed[id] &&
    Boolean(pressedAt(entity));

  const ROW =
    "flex items-center justify-between gap-3 rounded-md border px-3 py-2";
  const ICON =
    "flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground";
  const NAME = "block text-sm font-semibold";
  const STATE = "block text-xs text-muted-foreground";
</script>

<Card.Root class={PAD}>
  <Card.Header>
    <Card.Title>Ovládání hry</Card.Title>
  </Card.Header>
  <Card.Content class="space-y-5">
    {#if timer}
      <GameTimer clock={timer} {records} />
    {/if}

    {#if timer && entities.length}
      <div class="border-t"></div>
    {/if}

    <div class="space-y-2">
      {#each controls as control (control.entity)}
        {@const id = control.entity}
        {@const entity = stateOf(id)}
        {#if isToggle(id)}
          <div class={ROW}>
            <span class="flex min-w-0 items-center gap-3">
              <span
                class={`${ICON} ${
                  entity?.state === "on"
                    ? "bg-primary/15 text-primary"
                    : ""
                }`}
              >
                {#if domainOf(id) === "light"}
                  <Lightbulb class="size-4" />
                {:else}
                  <Power class="size-4" />
                {/if}
              </span>
              <span class="min-w-0">
                <span class={NAME}>
                  {displayName(control, entity)}
                </span>
                <span
                  class={STATE}
                  class:text-destructive={failed[id]}
                >
                  {toggleText(id, entity)}
                </span>
              </span>
            </span>
            <ToggleSwitch
              on={toggleOn(id, entity)}
              pending={Boolean(wishes[id])}
              disabled={!entity || entity.state === "unavailable"}
              size="xl"
              label={`${displayName(control, entity)} (táhni pro přepnutí)`}
              oncommit={(next) => commitToggle(id, next)}
            />
          </div>
        {:else if isPress(id)}
          <div class="space-y-1">
            <ActionButton
              class="w-full"
              label={displayName(control, entity)}
              hint={`Drž pro: ${displayName(control, entity)}`}
              hold
              feedback={pressFeedback(id)}
              action={() => pressEntity(id)}
            />
            {#if showPressed(id, entity)}
              <Caption as="span" class="block px-1 text-right">
                Naposledy {pressedAt(entity)}
              </Caption>
            {/if}
          </div>
        {:else}
          <Muted>
            Nepodporovaná entita <code>{id}</code>
            .
          </Muted>
        {/if}
      {/each}
    </div>
  </Card.Content>
</Card.Root>
