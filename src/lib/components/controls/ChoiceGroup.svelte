<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { Feedback } from "#lib/topics.svelte.js";
  import Spinner from "./Spinner.svelte";

  interface Option {
    value: string;
    label?: string;
    doc?: string;
  }

  interface Props {
    options: Option[];
    active?: string | null;
    // a bypass: changing the selection needs a deliberate hold
    hold?: boolean;
    feedbackFor?: (value: string) => Feedback;
    onselect: (value: string) => void;
    class?: string;
  }

  const {
    options,
    active = null,
    hold = false,
    feedbackFor,
    onselect,
    class: className,
  }: Props = $props();

  const HOLD_MS = 400;

  let holding = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    holding = null;
  };

  const down = (value: string) => {
    if (!hold || feedbackFor?.(value) === "pending") return;
    holding = value;
    timer = setTimeout(() => {
      cancel();
      onselect(value);
    }, HOLD_MS);
  };

  const click = (value: string) => {
    if (hold || feedbackFor?.(value) === "pending") return;
    onselect(value);
  };

  const GROUP = "inline-flex rounded-md border p-0.5";
  const OPT =
    "relative overflow-hidden rounded px-3 py-1.5 text-sm font-medium select-none";
  const ON = "bg-primary text-primary-foreground";
  const OFF = "text-muted-foreground hover:bg-muted";
</script>

<div class={cn(GROUP, className)} role="radiogroup">
  {#each options as option (option.value)}
    {@const isActive = option.value === active}
    {@const isPending = feedbackFor?.(option.value) === "pending"}
    <button
      type="button"
      role="radio"
      aria-checked={isActive}
      title={option.doc}
      disabled={isPending}
      aria-busy={isPending}
      onclick={() => click(option.value)}
      onpointerdown={() => down(option.value)}
      onpointerup={cancel}
      onpointerleave={cancel}
      onpointercancel={cancel}
      oncontextmenu={(e) => e.preventDefault()}
      class={cn(OPT, isActive ? ON : OFF)}
    >
      <span
        class="absolute inset-y-0 left-0 bg-destructive/30"
        style:width={holding === option.value ? "100%" : "0%"}
        style:transition-duration={holding === option.value
          ? `${HOLD_MS}ms`
          : "120ms"}
      ></span>
      <span class="relative flex items-center gap-1.5">
        {#if isPending}
          <Spinner />
        {/if}
        {option.label ?? option.value}
      </span>
    </button>
  {/each}
</div>
