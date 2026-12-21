<script lang="ts">
  import * as Card from "#shadcn/card";
  import { Button } from "#shadcn/button";
  import { Muted } from "#components/typography";
  import Combobox from "../controls/Combobox.svelte";
  import { getHass, publishMqtt } from "#lib/ha.js";
  import { isUiVisible, leafOf } from "#lib/topics.js";
  import { isOwnerVisible, store } from "#lib/topics.svelte.js";
  import { cn } from "#lib/utils.js";

  interface Props {
    // No card chrome: for embedding inside another card (a <details> body).
    bare?: boolean;
  }

  const { bare = false }: Props = $props();

  let topic = $state("");
  let payload = $state("");
  let status = $state("");

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";

  interface Seed {
    value: string;
    label: string;
  }

  const docs = $derived(
    Object.values(store.owners)
      .filter((o) => isOwnerVisible(o.id))
      .flatMap((o) => o.docs),
  );

  // The gamemaster control plane: winery/bypass/… and winery/control/….
  // Events are things to watch, not to send, so they are left out.
  const PLANES = ["bypass", "control"];
  const planeOf = (topic: string) => topic.split("/")[1] ?? "";

  const controlDocs = $derived(
    docs.filter(
      (d) => PLANES.includes(planeOf(d.topic)) && isUiVisible(d),
    ),
  );

  // One row per advertised command, bypass and control split, so a topic
  // is picked once and then its payloads are offered below.
  const topics = $derived.by(() => {
    const bypass: Seed[] = [];
    const control: Seed[] = [];
    for (const doc of controlDocs) {
      const rows = planeOf(doc.topic) === "bypass" ? bypass : control;
      if (rows.some((r) => r.value === doc.topic)) continue;
      rows.push({
        value: doc.topic,
        label: `${doc.owner} · ${leafOf(doc.topic)}`,
      });
    }
    return { bypass, control };
  });

  const topicOptions = $derived([
    ...topics.bypass.map((r) => ({ ...r, group: "Bypass" })),
    ...topics.control.map((r) => ({ ...r, group: "Control" })),
  ]);

  // The payloads the chosen topic advertises, so the payload is picked
  // from what the module documents — the same two-step as op-publish.
  const payloads = $derived(
    docs.find((d) => d.topic === topic.trim())?.payloads ?? [],
  );

  const payloadOptions = $derived(
    payloads.map((p) => ({
      value: p.value,
      label: p.doc ? `${p.value} — ${p.doc}` : p.value,
    })),
  );

  const publish = async () => {
    const h = getHass();
    const t = topic.trim();
    if (!h) {
      status = "Home Assistant není připojen.";
      return;
    }
    if (!t) {
      status = "Zadej téma.";
      return;
    }
    try {
      await publishMqtt(h, t, payload);
      status = `Odesláno: ${t}`;
    } catch {
      status = "Odeslání selhalo.";
    }
  };
</script>

{#snippet body()}
  <Combobox
    bind:value={topic}
    options={topicOptions}
    placeholder="Vybrat příkaz…"
    ariaLabel="Téma"
    onselect={() => {
      payload = "";
      status = "";
    }}
  />

  <Combobox
    bind:value={payload}
    options={payloadOptions}
    placeholder={payloadOptions.length
      ? "Vybrat zprávu…"
      : "Napsat zprávu…"}
    ariaLabel="Zpráva"
  />

  <Button variant="outline" size="sm" onclick={publish}>
    Publikovat
  </Button>

  {#if status}
    <Muted>{status}</Muted>
  {/if}
{/snippet}

{#if bare}
  <div class="space-y-3">
    {@render body()}
  </div>
{:else}
  <Card.Root class={cn(PAD, "overflow-visible")}>
    <Card.Header>
      <Card.Title>Odesílání příkazů</Card.Title>
      <Card.Description>
        Publikuj příkaz, např. pro otevření dveří.
      </Card.Description>
    </Card.Header>
    <Card.Content class="space-y-3">
      {@render body()}
    </Card.Content>
  </Card.Root>
{/if}
