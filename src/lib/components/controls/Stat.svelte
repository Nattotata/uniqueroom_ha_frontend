<script lang="ts">
  import { cn } from "#lib/utils.js";
  import { Caption } from "#components/typography";

  interface Props {
    label: string;
    value?: string;
    class?: string;
  }

  const { label, value = "—", class: className }: Props = $props();
</script>

<div
  class={cn("flex items-baseline justify-between gap-4", className)}
>
  <Caption as="dt">{label}</Caption>
  <dd class="truncate">{value}</dd>
</div>
