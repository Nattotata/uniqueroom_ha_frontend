<script lang="ts">
  import { Button } from "#shadcn/button";
  import * as Dialog from "#shadcn/dialog";
  import { Input } from "#shadcn/input";
  import { Label } from "#shadcn/label";
  import { Caption, Muted } from "#components/typography";
  import ActionButton from "./ActionButton.svelte";
  import { getHassInstance } from "#lib/hass.svelte.js";
  import { fmtShort } from "#lib/timer.js";
  import { toast } from "#lib/toast.svelte.js";
  import type { GameEntities } from "#lib/topics.js";

  interface Props {
    records: NonNullable<GameEntities["records"]>;
    // remaining seconds on the game clock, prefilled into the form
    remaining: number | null;
  }

  const { records, remaining }: Props = $props();

  const hass = $derived(getHassInstance());

  let open = $state(false);
  let minutes = $state<number | undefined>(0);
  let seconds = $state<number | undefined>(0);
  let team = $state("");
  let players = $state(0);
  let status = $state("");
  let failed = $state(false);

  // Same computation as the GM panels: the result is the play time, i.e.
  // the configured maximum minus what is still left on the clock.
  const elapsed = $derived(
    Math.max(
      0,
      records.max_minutes * 60 -
        ((minutes ?? 0) * 60 + (seconds ?? 0)),
    ),
  );

  // Prefill from the clock each time the dialog opens; the GM corrects it
  // only when the clock reading disagrees. No clock means empty fields.
  const onOpenChange = (next: boolean) => {
    if (next) {
      const left =
        remaining == null ? null : Math.max(0, Math.round(remaining));
      minutes = left == null ? undefined : Math.floor(left / 60);
      seconds = left == null ? undefined : left % 60;
      team = "";
      players = 0;
      status = "";
      failed = false;
    }
    open = next;
  };

  const submit = async () => {
    if (!players) {
      status = "Vyber počet hráčů";
      failed = true;
      return;
    }
    status = "Zapisuji…";
    failed = false;
    try {
      const response = await fetch(`${records.api}/api/rekordy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hra: records.game,
          pocet: players,
          minuty: Math.max(0, minutes ?? 0),
          sekundy: Math.min(Math.max(0, seconds ?? 0), 59),
          tym: team.trim(),
          jmeno: hass?.user?.name ?? "HA dashboard",
          kod: records.code ?? "",
        }),
      });
      if (!response.ok) throw new Error(String(response.status));
      open = false;
      toast("Zapsáno");
    } catch {
      status = "Zápis se nepovedl";
      failed = true;
    }
  };
</script>

<Dialog.Root {open} {onOpenChange}>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <Button {...props} variant="secondary" size="lg">
        Zapsat čas
      </Button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Zapsat čas</Dialog.Title>
      <Dialog.Description>
        Odešle zbývající čas do žebříčku. Hru můžeš nechat běžet dál.
      </Dialog.Description>
    </Dialog.Header>

    <div class="grid gap-4">
      <div class="grid gap-2">
        <Caption as="span">Zbývá na hodinách</Caption>
        <div class="flex items-center gap-2">
          <Input
            type="number"
            min="0"
            class="w-20 text-center"
            bind:value={minutes}
            aria-label="Minuty"
          />
          <span class="text-muted-foreground">:</span>
          <Input
            type="number"
            min="0"
            max="59"
            class="w-20 text-center"
            bind:value={seconds}
            aria-label="Sekundy"
          />
        </div>
        <Muted>
          Doba hraní od začátku:
          <span class="font-mono">{fmtShort(elapsed)}</span>
        </Muted>
      </div>

      <div class="grid gap-2">
        <Label for="records-team">Název týmu</Label>
        <Input
          id="records-team"
          maxlength={40}
          autocomplete="off"
          placeholder="např. Novákovi"
          bind:value={team}
        />
      </div>

      <div class="grid gap-2">
        <Label>Počet hráčů</Label>
        <div class="flex flex-wrap gap-2">
          {#each records.players as n (n)}
            <Button
              variant={players === n ? "default" : "outline"}
              class="min-w-12"
              onclick={() => (players = n)}
            >
              {n}
            </Button>
          {/each}
        </div>
      </div>

      {#if status}
        <Muted class={failed ? "text-destructive" : undefined}>
          {status}
        </Muted>
      {/if}
    </div>

    <Dialog.Footer>
      <ActionButton label="Zapsat čas" action={submit} />
      <Dialog.Close>
        {#snippet child({ props })}
          <Button {...props} variant="outline">Zrušit</Button>
        {/snippet}
      </Dialog.Close>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
