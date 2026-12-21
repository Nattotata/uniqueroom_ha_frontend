<script lang="ts">
  import type { TopicDoc } from "#lib/topics.js";
  import { dispatch, feedbackFor } from "#lib/topics.svelte.js";
  import { Caption } from "#components/typography";
  import ActionButton from "./ActionButton.svelte";
  import ChoiceGroup from "./ChoiceGroup.svelte";

  interface Props {
    doc: TopicDoc;
    active?: string | null;
    // a state-selecting command (the <leaf>_state convention): rendered as a
    // segmented control over all payloads, exactly one legal at a time.
    segmented?: boolean;
  }

  const { doc, active = null, segmented = false }: Props = $props();

  const segments = $derived(segmented ? doc.payloads : []);
  const actions = $derived(segmented ? [] : doc.payloads);

  const send = (value: string) => dispatch(doc, value);
  // High-consequence commands hold; low-consequence ones click. Either
  // way the node's ack drives the button's pending/confirmed marks.
  const holds = $derived(doc.confirm === "hold");

  // Name the control above it when the module announced one — but not when
  // it would just echo the only button (a single-payload command whose
  // label matches its payload), which reads as a stutter.
  const label = $derived(
    doc.payloads.length === 1 && doc.payloads[0].label === doc.label
      ? undefined
      : doc.label,
  );
</script>

<div class="flex flex-col items-start gap-2">
  {#if label}
    <Caption as="span">{label}</Caption>
  {/if}
  {#if segments.length > 1}
    <ChoiceGroup
      options={segments.map((p) => ({
        value: p.value,
        label: p.label,
        doc: p.doc,
      }))}
      {active}
      hold={holds}
      feedbackFor={(value) => feedbackFor(doc, value)}
      onselect={send}
    />
  {:else if segments.length === 1}
    <ActionButton
      label={segments[0].label ?? segments[0].value}
      hint={segments[0].doc}
      hold={holds}
      feedback={feedbackFor(doc, segments[0].value)}
      action={() => send(segments[0].value)}
    />
  {/if}

  {#each actions as payload (payload.value)}
    <ActionButton
      label={payload.label ?? payload.value}
      hint={payload.doc}
      hold={holds}
      feedback={feedbackFor(doc, payload.value)}
      action={() => send(payload.value)}
    />
  {/each}
</div>
