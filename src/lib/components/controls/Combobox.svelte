<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { ChevronDown } from "@lucide/svelte";
  import { cn } from "#lib/utils.js";

  interface Option {
    value: string;
    label: string;
    group?: string;
  }

  interface Props {
    value: string;
    options: Option[];
    placeholder?: string;
    ariaLabel?: string;
    // fired only when a listed option is picked, not on free typing
    onselect?: (value: string) => void;
    class?: string;
  }

  let {
    value = $bindable(""),
    options,
    placeholder = "",
    ariaLabel,
    onselect,
    class: className,
  }: Props = $props();

  const uid = $props.id();

  let open = $state(false);
  let active = $state(0);
  let wrapper: HTMLDivElement | undefined = $state();

  const hasOptions = $derived(options.length > 0);

  // While the field holds a listed value, reopening shows the whole
  // list; the moment it holds anything else, it filters like fzf.
  const matches = $derived.by(() => {
    const chosen = options.some((o) => o.value === value);
    const q = chosen ? "" : value.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q),
    );
  });

  const groups = $derived.by(() => {
    const out: { label: string; rows: Option[] }[] = [];
    for (const option of matches) {
      const label = option.group ?? "";
      const group = out.find((g) => g.label === label);
      if (group) group.rows.push(option);
      else out.push({ label, rows: [option] });
    }
    return out;
  });

  const indexOf = (v: string) =>
    matches.findIndex((o) => o.value === v);

  const reveal = () => {
    if (!hasOptions) return;
    open = true;
    active = 0;
  };

  const toggle = () => {
    if (!hasOptions) return;
    open = !open;
    active = 0;
  };

  const choose = (option: Option) => {
    value = option.value;
    open = false;
    active = 0;
    onselect?.(option.value);
  };

  const onKeydown = (event: KeyboardEvent) => {
    if (!hasOptions) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (open) active = Math.min(active + 1, matches.length - 1);
      else {
        open = true;
        active = 0;
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (open) active = Math.max(active - 1, 0);
      else {
        open = true;
        active = matches.length - 1;
      }
    } else if (event.key === "Enter" && open && matches[active]) {
      event.preventDefault();
      choose(matches[active]);
    } else if (event.key === "Escape") {
      open = false;
    }
  };

  const closeIfOutside = (event: PointerEvent) => {
    if (wrapper && !wrapper.contains(event.target as Node))
      open = false;
  };

  onMount(() =>
    document.addEventListener("pointerdown", closeIfOutside),
  );
  onDestroy(() =>
    document.removeEventListener("pointerdown", closeIfOutside),
  );

  const FIELD =
    "w-full rounded-md border bg-transparent px-3 py-1.5 font-mono text-xs outline-none";
  const CHEVRON =
    "absolute inset-y-0 right-0 flex w-7 items-center justify-center text-muted-foreground hover:text-foreground";
  const LIST =
    "absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-popover py-1 text-popover-foreground shadow-md";
  const HEADING =
    "px-3 py-1 text-[0.7rem] font-semibold tracking-wide text-muted-foreground uppercase";
</script>

<div class={cn("relative", className)} bind:this={wrapper}>
  <input
    bind:value
    {placeholder}
    role="combobox"
    aria-expanded={open}
    aria-controls={`${uid}-list`}
    aria-autocomplete="list"
    aria-label={ariaLabel}
    aria-activedescendant={open && matches[active]
      ? `${uid}-opt-${active}`
      : undefined}
    class={cn(FIELD, hasOptions && "pr-8")}
    onfocus={reveal}
    oninput={reveal}
    onkeydown={onKeydown}
  />

  {#if hasOptions}
    <button
      type="button"
      tabindex="-1"
      aria-label="Rozbalit nabídku"
      class={CHEVRON}
      onclick={toggle}
    >
      <ChevronDown class="size-3.5" />
    </button>
  {/if}

  {#if open && hasOptions}
    <ul id={`${uid}-list`} role="listbox" class={LIST}>
      {#if matches.length === 0}
        <li class="px-3 py-2 text-xs text-muted-foreground">
          Nic nenalezeno
        </li>
      {:else}
        {#each groups as group (group.label)}
          {#if group.label}
            <li role="presentation" class={HEADING}>
              {group.label}
            </li>
          {/if}
          {#each group.rows as row (row.value)}
            {@const i = indexOf(row.value)}
            <li role="presentation">
              <button
                id={`${uid}-opt-${i}`}
                type="button"
                role="option"
                tabindex="-1"
                aria-selected={i === active}
                class={cn(
                  "block w-full cursor-pointer px-3 py-1.5 text-left text-xs",
                  i === active ? "bg-muted" : "hover:bg-muted/60",
                )}
                onpointerenter={() => (active = i)}
                onclick={() => choose(row)}
              >
                {row.label}
              </button>
            </li>
          {/each}
        {/each}
      {/if}
    </ul>
  {/if}
</div>
