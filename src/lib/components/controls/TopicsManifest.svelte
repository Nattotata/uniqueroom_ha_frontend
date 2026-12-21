<script lang="ts">
  import { StatusBadge } from "#components/dev";
  import { Muted } from "#components/typography";
  import { GAME } from "#lib/game.js";
  import { store, visibleOwners } from "#lib/topics.svelte.js";
  import type { TopicDoc } from "#lib/topics.js";

  // The discovered manifest, for embedding (no Card of its own): every owner
  // and the topics it advertises, with payloads and the report each command
  // drives. Kept behind a <details> so it stays out of the way for GMs.

  const order = (a: string, b: string) =>
    a === "room" ? -1 : b === "room" ? 1 : a.localeCompare(b);
  const owners = $derived([...visibleOwners()].sort(order));

  const leaf = (topic: string) => topic.split("/").pop() ?? topic;

  // The advertised payloads (an enum) or the wire type, one line.
  const describe = (doc: TopicDoc): string => {
    if (doc.payloads.length)
      return doc.payloads.map((p) => p.value).join(" · ");
    const t = doc.type;
    if (!t) return "—";
    switch (t.kind) {
      case "int":
      case "integer":
        return `int ${t.min ?? "?"}..${t.max ?? "?"}`;
      case "float":
      case "number":
        return `number ${t.min ?? "?"}..${t.max ?? "?"}`;
      case "bool":
      case "boolean":
        return "bool";
      case "string":
        return t.pattern ? `string /${t.pattern}/` : "string";
      case "object":
        return t.fields
          ? `object {${Object.keys(t.fields).join(", ")}}`
          : "object";
      case "array":
        return "array";
      default:
        return t.kind;
    }
  };

  const commands = (docs: TopicDoc[]) =>
    docs.filter((d) => d.kind === "command");
  const reports = (docs: TopicDoc[]) =>
    docs.filter((d) => d.kind === "event");

  const BADGE =
    "rounded bg-muted px-1.5 py-0.5 text-[0.65rem] uppercase";
  const ROW =
    "flex flex-wrap items-baseline gap-2 border-b border-border/40 py-1.5 font-mono text-xs last:border-0";
  const HEAD =
    "mb-1 text-xs font-bold tracking-widest text-muted-foreground uppercase";
</script>

<div class="space-y-5">
  <Muted>
    Advertised on <code>{GAME}/available_topics/#</code>
  </Muted>
  {#each owners as id (id)}
    {@const docs = store.owners[id]?.docs ?? []}
    <section class="space-y-2">
      <div class="flex items-center gap-2">
        <span class="font-heading font-bold">{id}</span>
        <StatusBadge
          state={store.owners[id]?.availability ?? "unknown"}
        />
      </div>

      {#if commands(docs).length}
        <p class={HEAD}>Commands</p>
        <ul>
          {#each commands(docs) as doc (doc.topic)}
            <li class={ROW}>
              <span class="font-medium">{leaf(doc.topic)}</span>
              <span class={BADGE}>{doc.category}</span>
              {#if doc.break_setup}<span class={BADGE}>
                  break_setup
                </span>{/if}
              {#if doc.ui === false}<span class={BADGE}>
                  hidden
                </span>{/if}
              <span class="text-muted-foreground">
                {describe(doc)}
              </span>
              {#if doc.drives}
                <span class="text-muted-foreground">→</span>
                <span>{leaf(doc.drives)}</span>
                {#if doc.values}
                  <span class="text-muted-foreground">
                    {Object.entries(doc.values)
                      .map(([action, state]) => `${action}→${state}`)
                      .join(" ")}
                  </span>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      {#if reports(docs).length}
        <p class={HEAD}>Reports</p>
        <ul>
          {#each reports(docs) as doc (doc.topic)}
            <li class={ROW}>
              <span class="font-medium">{leaf(doc.topic)}</span>
              <span class={BADGE}>{doc.category}</span>
              {#if doc.retain}<span class={BADGE}>retain</span>{/if}
              {#if doc.ui === false}<span class={BADGE}>
                  hidden
                </span>{/if}
              <span class="text-muted-foreground">
                {describe(doc)}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/each}
</div>
