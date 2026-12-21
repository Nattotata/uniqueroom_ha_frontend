<script lang="ts">
  import { Button } from "#shadcn/button";
  import { fuzzyScore } from "#lib/fuzzy.js";
  import { isUiVisible, leafOf, type TopicDoc } from "#lib/topics.js";
  import {
    dispatch,
    feedbackFor,
    isOwnerVisible,
    store,
  } from "#lib/topics.svelte.js";
  import { cn } from "#lib/utils.js";

  interface Row {
    owner: string;
    doc: TopicDoc;
    value: string;
    text: string;
  }

  interface Props {
    open?: boolean;
  }

  // Opened from the game card's trigger (and Ctrl/Cmd-K); the host binds `open`.
  let { open = $bindable(false) }: Props = $props();
  let query = $state("");
  let index = $state(0);

  const rows = $derived.by(() => {
    const out: Row[] = [];
    for (const owner of Object.values(store.owners)) {
      if (!isOwnerVisible(owner.id)) continue;
      for (const doc of owner.docs) {
        if (doc.kind !== "command" || !isUiVisible(doc)) continue;
        for (const payload of doc.payloads) {
          out.push({
            owner: owner.id,
            doc,
            value: payload.value,
            text: `${owner.id} ${doc.topic} ${payload.value} ${doc.doc}`,
          });
        }
      }
    }
    return out;
  });

  const results = $derived.by(() => {
    if (!query.trim()) return rows;
    return rows
      .map((row) => ({ row, score: fuzzyScore(query, row.text) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.row);
  });

  const active = $derived(
    results[Math.min(index, results.length - 1)],
  );

  // Focus the field when the palette opens, via an attachment rather
  // than the `autofocus` attribute (which trips an a11y warning).
  const autofocus = (node: HTMLInputElement) => {
    node.focus();
  };

  const run = (row: Row) => {
    dispatch(row.doc, row.value);
    open = false;
  };

  const BACKDROP =
    "fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-6 pt-[12vh]";
  const DIALOG =
    "w-full max-w-xl overflow-hidden rounded-xl border bg-popover shadow-2xl";
  const FIELD =
    "w-full border-b bg-transparent px-4 py-3 text-sm outline-none";
  const TOPIC = "truncate font-mono text-xs text-muted-foreground";
  const EMPTY = "px-3 py-6 text-center text-sm text-muted-foreground";

  const onKey = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "k") {
      event.preventDefault();
      open = !open;
      if (open) {
        query = "";
        index = 0;
      }
      return;
    }
    if (!open) return;
    if (event.key === "Escape") open = false;
    else if (event.key === "ArrowDown") {
      event.preventDefault();
      index = Math.min(index + 1, results.length - 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      index = Math.max(index - 1, 0);
    } else if (event.key === "Enter") {
      const row = active;
      if (row) run(row);
    }
  };
</script>

<svelte:window onkeydown={onKey} />

{#if open}
  <div
    class={BACKDROP}
    onclick={(e) => {
      if (e.target === e.currentTarget) open = false;
    }}
    onkeydown={(e) => e.key === "Escape" && (open = false)}
    role="presentation"
  >
    <div
      class={DIALOG}
      role="dialog"
      tabindex="-1"
      aria-label="Příkazy"
    >
      <input
        {@attach autofocus}
        bind:value={query}
        oninput={() => (index = 0)}
        placeholder="Hledej příkaz…"
        class={FIELD}
      />
      <div class="max-h-[50vh] overflow-y-auto p-2">
        {#each results as row, i (row.doc.topic + row.value)}
          <div
            class={cn(
              "flex items-center justify-between gap-3 rounded-md px-3 py-2",
              i === index && "bg-accent",
            )}
          >
            <div class="min-w-0">
              <div class="truncate text-sm">
                {leafOf(row.doc.topic)}
                <span class="font-mono text-xs">→ {row.value}</span>
              </div>
              <div class={TOPIC}>{row.owner} · {row.doc.topic}</div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onclick={() => run(row)}
            >
              {feedbackFor(row.doc, row.value) === "confirmed"
                ? "✓"
                : "spustit"}
            </Button>
          </div>
        {:else}
          <p class={EMPTY}>Nic nenalezeno.</p>
        {/each}
      </div>
      <div class="border-t px-4 py-2 text-xs text-muted-foreground">
        ↑↓ výběr · Enter spustí · Esc zavřít
      </div>
    </div>
  </div>
{/if}
