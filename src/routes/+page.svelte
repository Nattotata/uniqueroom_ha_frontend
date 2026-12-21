<script lang="ts">
  import { onMount } from "svelte";
  import {
    CommunicationCard,
    ControlsCard,
    PuzzleCard,
    RoomCard,
  } from "#components/controls";
  import { StatusBadge } from "#components/dev";
  import { Page } from "#components/layout";
  import { Heading1, Kicker, Muted } from "#components/typography";
  import {
    mockAudioSources,
    cameraAudioSources,
  } from "#lib/mock/audio.js";
  import { mockCameras } from "#lib/mock/cameras.js";
  import {
    connect,
    store,
    visibleOwners,
  } from "#lib/topics.svelte.js";

  onMount(connect);

  // The mic list keeps the mock room inputs and adds each camera's
  // audio-only go2rtc stream, played over the relay (see CommunicationCard).
  const audioSources = [
    ...mockAudioSources,
    ...cameraAudioSources(mockCameras),
  ];

  // The game's HA entities (timer, voice message, switches), announced by
  // the room agent in its registry doc; absent until discovery settles.
  const entities = $derived(store.meta["room"]?.entities);

  // The host owner (`mqtt_node`) is not a puzzle: its vitals/version surface
  // inside the room card, so it does not get a card of its own.
  const order = (a: string, b: string) =>
    a === "room" ? -1 : b === "room" ? 1 : a.localeCompare(b);
  const owners = $derived(
    [...visibleOwners()]
      .filter((id) => id !== "mqtt_node")
      .sort(order),
  );

  // the brand underline: the hero's warm gradient, as a bar
  const BAR =
    "h-1 w-48 rounded-full bg-gradient-to-r from-amber-400 to-orange-500";
</script>

<Page>
  <header class="mb-8 space-y-4">
    <Kicker>UI sandbox</Kicker>
    <div class="flex flex-wrap items-center gap-3">
      <Heading1>unIQue room</Heading1>
      <StatusBadge
        variant="lifecycle"
        state={store.roomState}
        title="Stav hry"
      />
    </div>
    <div class={BAR}></div>
  </header>

  {#if !store.connected}
    <Muted>Čekám na Home Assistant…</Muted>
  {:else}
    <div class="grid gap-3 sm:gap-4">
      {#if entities?.timer || entities?.controls?.length}
        <ControlsCard
          timer={entities?.timer}
          records={entities?.records}
          entities={entities?.controls ?? []}
        />
      {/if}
      <CommunicationCard
        sources={audioSources}
        cameras={mockCameras}
        voice={entities?.voice}
      />
      {#each owners as id (id)}
        {#if id === "room"}
          <RoomCard {id} />
        {:else}
          <PuzzleCard {id} />
        {/if}
      {/each}
    </div>
  {/if}
</Page>
