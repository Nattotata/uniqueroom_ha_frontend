<script lang="ts">
  import { StatusBadge } from "#components/dev";
  import { Muted } from "#components/typography";
  import * as Card from "#shadcn/card";
  import { isSetupDoc, isUiVisible } from "#lib/topics.js";
  import {
    dispatch,
    feedbackFor,
    store,
    visibleOwners,
  } from "#lib/topics.svelte.js";
  import CommandPalette from "./CommandPalette.svelte";
  import Disclosure from "./Disclosure.svelte";
  import ActionButton from "./ActionButton.svelte";
  import LogPanel from "./LogPanel.svelte";
  import Stat from "./Stat.svelte";
  import TopicsManifest from "./TopicsManifest.svelte";
  import Warning from "./Warning.svelte";
  import { GAME } from "#lib/game.js";
  import { Publisher } from "#components/dev";

  interface Props {
    id: string;
  }

  const { id }: Props = $props();

  let paletteOpen = $state(false);

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";

  const parseKv = (raw: string): Record<string, string> =>
    Object.fromEntries(
      raw
        .split(/\s+/)
        .filter(Boolean)
        .map((pair) => {
          const at = pair.indexOf("=");
          return at === -1
            ? [pair, ""]
            : [pair.slice(0, at), pair.slice(at + 1)];
        }),
    );

  const owner = $derived(store.owners[id]);
  // The announced UI name (the game's display name); "Hra" until it arrives.
  const meta = $derived(store.meta[id]);
  const title = $derived(meta?.label ?? "Hra");

  const commands = $derived(
    owner?.docs.filter(
      (d) => d.kind === "command" && isUiVisible(d),
    ) ?? [],
  );
  const setup = $derived(commands.find(isSetupDoc));
  const others = $derived(commands.filter((d) => d !== setup));

  const roomState = $derived(
    owner?.events[`${GAME}/room/state`] ?? "unknown",
  );

  // Room-level reasons when the room is not READY; the agent publishes them
  // as JSON so a GM can see which puzzle is holding the room back.
  const reasons = $derived.by(
    (): { owner: string; reason: string }[] => {
      const raw = owner?.events[`${GAME}/room/not_ready`];
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed?.reasons) ? parsed.reasons : [];
      } catch {
        return [];
      }
    },
  );

  // Host diagnostics live on the mqtt_node owner, not the room.
  const host = $derived(store.owners["mqtt_node"]);
  const version = $derived(
    host?.events[`${GAME}/mqtt_node/version`] ?? "",
  );
  const vitals = $derived(
    parseKv(host?.events[`${GAME}/mqtt_node/vitals`] ?? ""),
  );
  const ignored = $derived(store.blacklist);

  // Puzzles off their baseline. Not a call to action — the game may simply be
  // being played — so it just names them (by their announced UI label).
  const notSetUp = $derived(
    visibleOwners()
      .filter((owner) => owner !== id)
      .filter(
        (owner) =>
          store.owners[owner]?.events[
            `${GAME}/${owner}/puzzle_state`
          ] === "IN_PROGRESS",
      )
      .map((owner) => store.meta[owner]?.label ?? owner)
      .sort(),
  );

  const REASONS =
    "space-y-1 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs";
</script>

{#if owner}
  <Card.Root class={PAD}>
    <Card.Header>
      <div class="flex items-center justify-between gap-3">
        <Card.Title>{title}</Card.Title>
        <StatusBadge
          variant="lifecycle"
          state={roomState}
          title="Stav hry"
        />
      </div>
    </Card.Header>
    <Card.Content class="space-y-5">
      {#if meta?.description}
        <Muted>{meta.description}</Muted>
      {/if}

      {#if meta?.warning}
        <Warning>{meta.warning}</Warning>
      {/if}

      {#if reasons.length}
        <ul class={REASONS}>
          {#each reasons as r (r.owner)}
            <li class="flex gap-1.5">
              <span class="font-semibold">{r.owner}</span>
              <span class="text-muted-foreground">{r.reason}</span>
            </li>
          {/each}
        </ul>
      {/if}

      {#if notSetUp.length}
        <Muted>Nenasetupované: {notSetUp.join(", ")}</Muted>
      {/if}

      {#if setup}
        <div class="space-y-2">
          <ActionButton
            class="w-full py-3 text-base"
            label="Nasetupovat"
            hold
            feedback={feedbackFor(setup, "SETUP")}
            action={() => dispatch(setup, "SETUP")}
          />
        </div>
      {/if}

      {#if others.length}
        <div class="flex flex-wrap items-center gap-2">
          {#each others as doc (doc.topic)}
            {#each doc.payloads as payload (payload.value)}
              <ActionButton
                label={payload.label ?? payload.value}
                hint={payload.doc ?? doc.doc}
                feedback={feedbackFor(doc, payload.value)}
                action={() => dispatch(doc, payload.value)}
              />
            {/each}
          {/each}
        </div>
      {/if}

      <Disclosure title="Odesílání příkazů">
        <Publisher bare />
      </Disclosure>

      <Disclosure title="Sledování příkazů">
        <LogPanel bare />
      </Disclosure>

      <Disclosure title="Diagnostika">
        <dl class="space-y-2">
          <Stat label="Teplota" value={vitals.temp} />
          <Stat label="Paměť" value={vitals.mem} />
          <Stat
            label="Ignorováno"
            value={ignored.length ? ignored.join(", ") : "—"}
          />
          <Stat label="Verze" value={version} />
        </dl>
      </Disclosure>

      <Disclosure title="Manifest témat">
        <TopicsManifest />
      </Disclosure>

      <!-- The palette trigger is hidden for now: it overlaps the
           publisher below. Ctrl-K still opens it. -->
      <CommandPalette bind:open={paletteOpen} />
    </Card.Content>
  </Card.Root>
{/if}
