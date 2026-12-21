<script lang="ts">
  import { cn } from "#lib/utils.js";

  type Size = "sm" | "lg" | "xl" | "2xl";

  interface Props {
    // which side the knob sits on (the requested side while pending)
    on: boolean;
    // awaiting the node's confirmation
    pending?: boolean;
    disabled?: boolean;
    size?: Size;
    label: string;
    oncommit: (next: boolean) => void;
    class?: string;
  }

  const {
    on,
    pending = false,
    disabled = false,
    size = "sm",
    label,
    oncommit,
    class: className,
  }: Props = $props();

  // How far the knob must travel toward the far side before it commits.
  // Deliberately long, so a short flick or a tap never flips it.
  const COMMIT = 0.8;

  const TRACK: Record<Size, string> = {
    sm: "h-6 w-11",
    lg: "h-8 w-14",
    xl: "h-8 w-20",
    "2xl": "h-8 w-24 sm:w-32",
  };
  const KNOB: Record<Size, string> = {
    sm: "size-4",
    lg: "size-6",
    xl: "size-6",
    "2xl": "size-7",
  };
  const ON: Record<Size, string> = {
    sm: "left-6",
    lg: "left-7",
    xl: "left-13",
    "2xl": "left-16 sm:left-24",
  };

  let node = $state<HTMLButtonElement | null>(null);
  let dragging = $state(false);
  let dx = $state(0);
  let maxShift = 0;
  let startX = 0;

  const clamp = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, v));

  const down = (event: PointerEvent) => {
    if (disabled || pending || !node) return;
    const knob = node.querySelector<HTMLElement>("[data-knob]");
    maxShift =
      node.getBoundingClientRect().width -
      (knob?.offsetWidth ?? 0) -
      8;
    startX = event.clientX;
    dx = 0;
    dragging = true;
    try {
      node.setPointerCapture(event.pointerId);
    } catch {
      // synthetic pointer (tests): capture is not available
    }
  };

  // The knob only ever travels toward the other side, either way.
  const move = (event: PointerEvent) => {
    if (!dragging) return;
    const raw = event.clientX - startX;
    dx = on ? clamp(raw, -maxShift, 0) : clamp(raw, 0, maxShift);
  };

  // Commit on a long drag to the far side; a tap releases at ~0 and does
  // nothing, so both directions behave the same.
  const up = () => {
    if (!dragging) return;
    dragging = false;
    const travelled = maxShift ? Math.abs(dx) / maxShift : 0;
    dx = 0;
    if (travelled >= COMMIT) oncommit(!on);
  };

  // Keyboard is already deliberate, so it flips at once.
  const key = (event: KeyboardEvent) => {
    if (disabled || pending) return;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      oncommit(!on);
    }
  };
</script>

<button
  bind:this={node}
  type="button"
  role="switch"
  aria-checked={on}
  aria-label={label}
  {disabled}
  onkeydown={key}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  class={cn(
    "relative inline-flex shrink-0 touch-none items-center rounded-full border transition-colors select-none",
    TRACK[size],
    on ? "border-primary bg-primary" : "border-border bg-muted",
    pending && "ring-2 ring-ring/50",
    disabled && "opacity-60",
    !disabled && !pending && "cursor-grab active:cursor-grabbing",
    className,
  )}
>
  <span
    data-knob
    class={cn(
      "absolute rounded-full bg-background shadow",
      !dragging && "transition-all",
      KNOB[size],
      on ? ON[size] : "left-1",
      pending && "animate-pulse opacity-70",
    )}
    style:transform={dragging ? `translateX(${dx}px)` : null}
  ></span>
</button>
