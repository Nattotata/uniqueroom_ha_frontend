<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { Snippet } from "svelte";

  interface Props {
    label: string;
    // one PTZ step; also repeated while the button is held
    onstep: () => void;
    // this direction is at the camera's range limit (last move refused)
    blocked?: boolean;
    // pointer entered/left this button (for the cat's hover tongue)
    onhover?: (hovering: boolean) => void;
    class?: string;
    children: Snippet;
  }

  const {
    label,
    onstep,
    blocked = false,
    onhover,
    class: className,
    children,
  }: Props = $props();

  // A held button repeats at a fixed rate.
  const REPEAT_MS = 400;

  let held = $state(false);
  let flash = $state(false);
  let timer: ReturnType<typeof setInterval> | undefined;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;

  // Every step (click or repeat) gives a quick pulse, so a press is
  // acknowledged even though the move itself is only queued.
  const step = () => {
    onstep();
    flash = true;
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => (flash = false), 130);
  };

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    held = false;
  };

  const start = () => {
    stop();
    held = true;
    step();
    timer = setInterval(step, REPEAT_MS);
  };

  const key = (event: KeyboardEvent) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      step();
    }
  };
</script>

<button
  type="button"
  aria-label={label}
  title={label}
  onpointerdown={(event) => {
    event.preventDefault();
    start();
  }}
  onpointerup={stop}
  onpointerleave={stop}
  onpointercancel={stop}
  onmouseenter={() => onhover?.(true)}
  onmouseleave={() => onhover?.(false)}
  onfocus={() => onhover?.(true)}
  onblur={() => onhover?.(false)}
  oncontextmenu={(event) => event.preventDefault()}
  onkeydown={key}
  class={cn(
    "flex size-9 items-center justify-center rounded-md border",
    "text-muted-foreground transition duration-100",
    "hover:bg-muted hover:text-foreground",
    blocked && "border-destructive text-destructive",
    (held || flash) && "bg-primary text-primary-foreground",
    flash && "scale-90",
    className,
  )}
>
  {@render children()}
</button>
