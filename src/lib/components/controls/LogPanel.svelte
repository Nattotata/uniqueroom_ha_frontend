<script lang="ts">
  import { Button } from "#shadcn/button";
  import * as Card from "#shadcn/card";
  import { Caption, Muted } from "#components/typography";
  import {
    clearLog,
    store,
    type LogEntry,
  } from "#lib/topics.svelte.js";
  import { cn } from "#lib/utils.js";
  import { GAME } from "#lib/game.js";

  interface Props {
    // Restrict to one owner's traffic: <game>/<owner>/...,
    // <game>/{control,bypass}/<owner>/..., .../available_topics/<owner>/...
    owner?: string;
    // No card chrome: for embedding inside another card (a <details> body).
    bare?: boolean;
  }

  const { owner, bare = false }: Props = $props();

  let filter = $state("");
  let paused = $state(false);
  let snapshot = $state<LogEntry[]>([]);

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";

  const togglePause = () => {
    if (paused) {
      paused = false;
      return;
    }
    snapshot = [...store.log];
    paused = true;
  };

  // The owner a topic belongs to, whatever namespace it sits in.
  const ownerOf = (topic: string) => {
    const p = topic.split("/");
    if (p[1] === "control" || p[1] === "bypass") return p[2] ?? "";
    if (p[1] === "available_topics" || p[1] === "available_devices")
      return p[2] ?? "";
    return p[1] ?? "";
  };

  const source = $derived(paused ? snapshot : store.log);

  const scoped = $derived(
    owner
      ? source.filter((entry) => ownerOf(entry.topic) === owner)
      : source,
  );

  const visible = $derived.by(() => {
    const needle = filter.trim().toLowerCase();
    const list = needle
      ? scoped.filter((entry) =>
          entry.topic.toLowerCase().includes(needle),
        )
      : scoped;
    return list.slice(0, 200);
  });

  const time = (at: number) =>
    new Date(at).toLocaleTimeString("cs-CZ", { hour12: false });

  const FIELD =
    "w-full rounded-md border bg-transparent px-3 py-1.5 font-mono text-xs outline-none";
  const ROW =
    "flex items-baseline gap-2 border-b border-border/40 px-2 py-1 font-mono text-xs last:border-0";
</script>

{#snippet controls()}
  <div class="flex items-center gap-2">
    <Button variant="outline" size="sm" onclick={togglePause}>
      {paused ? "pokračovat" : "pozastavit"}
    </Button>
    {#if !owner}
      <Button variant="outline" size="sm" onclick={clearLog}>
        vyčistit
      </Button>
    {/if}
  </div>
{/snippet}

{#snippet body()}
  <input
    bind:value={filter}
    placeholder="filtr tématu…"
    class={FIELD}
  />
  <div class="max-h-72 overflow-y-auto rounded-md bg-muted/40">
    {#each visible as entry (entry.id)}
      <div
        class={cn(ROW, entry.valid === false && "text-destructive")}
      >
        <span class="text-muted-foreground">{time(entry.at)}</span>
        <span class="truncate">{entry.topic}</span>
        <span class="ml-auto shrink-0 text-muted-foreground">
          {entry.payload}
        </span>
      </div>
    {:else}
      <Muted class="px-2 py-4 text-center">Zatím nic.</Muted>
    {/each}
  </div>
{/snippet}

{#if bare}
  <div class="space-y-3">
    <div class="flex items-center justify-between gap-3">
      <Caption>{scoped.length} zpráv</Caption>
      {@render controls()}
    </div>
    {@render body()}
  </div>
{:else}
  <Card.Root class={PAD}>
    <Card.Header>
      <div class="flex items-center justify-between gap-3">
        <Card.Title>Log</Card.Title>
        {@render controls()}
      </div>
      <Card.Description>
        Vše na <code>{GAME}/#</code>
        , živě. {scoped.length} zpráv.
      </Card.Description>
    </Card.Header>
    <Card.Content class="space-y-3">
      {@render body()}
    </Card.Content>
  </Card.Root>
{/if}
