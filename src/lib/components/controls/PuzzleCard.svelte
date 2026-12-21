<script lang="ts">
  import { StatusBadge } from "#components/dev";
  import * as Card from "#shadcn/card";
  import {
    isModeDoc,
    isSetupDoc,
    isUiVisible,
    leafOf,
    type TopicDoc,
  } from "#lib/topics.js";
  import {
    dispatch,
    feedbackFor,
    store,
    type Feedback,
  } from "#lib/topics.svelte.js";
  import { Caption, Muted } from "#components/typography";
  import CommandControl from "./CommandControl.svelte";
  import Disclosure from "./Disclosure.svelte";
  import ActionButton from "./ActionButton.svelte";
  import LogPanel from "./LogPanel.svelte";
  import ModeControl from "./ModeControl.svelte";
  import Warning from "./Warning.svelte";
  import { GAME } from "#lib/game.js";

  interface Props {
    id: string;
  }

  const { id }: Props = $props();

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";

  const owner = $derived(store.owners[id]);
  // Only the topics the module marks for the GM UI; console/sync_state and
  // other operator topics are discovered but not rendered here.
  const commands = $derived(
    owner?.docs.filter(
      (d) => d.kind === "command" && isUiVisible(d),
    ) ?? [],
  );

  // The puzzle-wide switch leads the card, then its setup, then the rest.
  const mode = $derived(commands.find(isModeDoc));
  const setup = $derived(commands.find(isSetupDoc));
  const rest = $derived(
    commands.filter((d) => d !== mode && d !== setup),
  );

  const setupValue = $derived(setup?.payloads[0]?.value ?? "SETUP");

  // event topics already shown as a command's selected state, or as the
  // puzzle_state badge in the header: whatever a command declares it drives.
  const reported = $derived([
    ...commands.flatMap((d) => (d.drives ? [d.drives] : [])),
    `${GAME}/${id}/puzzle_state`,
  ]);
  // The state reports a GM needs at a glance: the module states not already
  // rendered as a command's selected segment. Diag topics carry `ui: false`,
  // so this stays functional, not a diagnostic footnote.
  const states = $derived(
    owner
      ? owner.docs
          .filter(
            (d) =>
              d.kind === "event" &&
              isUiVisible(d) &&
              !reported.includes(d.topic) &&
              owner.events[d.topic] !== undefined,
          )
          .sort((a, b) => a.topic.localeCompare(b.topic))
      : [],
  );

  // The announced UI name, else a prettified code name (`prototype_board`
  // -> "Prototype board"). `meta` also carries the card's description and
  // one optional warning, straight from the puzzle's manifest.
  const meta = $derived(store.meta[id]);
  const title = $derived(
    meta?.label ??
      id.charAt(0).toUpperCase() + id.slice(1).replaceAll("_", " "),
  );

  const puzzleState = $derived(
    owner?.events[`${GAME}/${id}/puzzle_state`] ?? "",
  );

  // The button's "ready" mirrors the puzzle's own puzzle_state badge: it only
  // reads confirmed while the puzzle reports READY, and drops back to
  // the hold prompt once a change pushes it to IN_PROGRESS again.
  const setupFeedback = $derived.by((): Feedback => {
    const current = setup ? feedbackFor(setup, setupValue) : "idle";
    if (
      current === "pending" ||
      current === "failed" ||
      current === "unconfirmed"
    ) {
      return current;
    }
    return puzzleState === "READY" ? "confirmed" : "idle";
  });

  // Read the active payload from the report a command declares it drives
  // (`drives`), mapping the action token to the state token (`values`) where
  // the two vocabularies differ.
  const activeOf = (doc: TopicDoc) => {
    if (!owner || !doc.drives) return null;
    const current = owner.events[doc.drives];
    if (current === undefined) return null;
    const found = doc.payloads.find(
      (p) => (doc.values?.[p.value] ?? p.value) === current,
    );
    return found?.value ?? null;
  };

  const CHIP =
    "inline-flex items-baseline gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1";
</script>

{#if owner}
  <Card.Root class={PAD}>
    <Card.Header>
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <Card.Title>{title}</Card.Title>
          <StatusBadge state={owner.availability} />
        </div>
        {#if puzzleState}
          <StatusBadge
            variant="lifecycle"
            state={puzzleState}
            title="Stav"
          />
        {/if}
      </div>
    </Card.Header>
    <Card.Content class="space-y-5">
      {#if meta?.description}
        <Muted>{meta.description}</Muted>
      {/if}

      {#if meta?.warning}
        <Warning>{meta.warning}</Warning>
      {/if}

      {#if setup}
        <div class="space-y-2">
          <ActionButton
            class="w-full py-3 text-base"
            label="Nasetupovat"
            hold
            feedback={setupFeedback}
            action={() => dispatch(setup, setupValue)}
          />
        </div>
      {/if}

      <ModeControl doc={mode} active={mode ? activeOf(mode) : null} />

      {#if states.length}
        <div class="flex flex-wrap gap-2">
          {#each states as doc (doc.topic)}
            <span class={CHIP}>
              <Caption>{doc.label ?? leafOf(doc.topic)}</Caption>
              <span
                class="font-mono text-xs font-semibold"
                class:text-destructive={store.invalid[doc.topic]}
              >
                {store.invalid[doc.topic] ? "⚠ " : ""}{owner.events[
                  doc.topic
                ] ?? "—"}
              </span>
            </span>
          {/each}
        </div>
      {/if}

      {#each rest as doc (doc.topic)}
        <CommandControl
          {doc}
          active={activeOf(doc)}
          segmented={Boolean(doc.drives)}
        />
      {/each}

      <Disclosure title="Sledování">
        <LogPanel bare owner={id} />
      </Disclosure>
    </Card.Content>
  </Card.Root>
{/if}
