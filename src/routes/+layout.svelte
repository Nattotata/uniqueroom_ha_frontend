<script lang="ts">
  import "./layout.css";
  import { ModeWatcher } from "mode-watcher";
  import { Toaster } from "#components/controls";
  import type { LayoutProps } from "./$types";

  const { children }: LayoutProps = $props();
</script>

<svelte:head>
  <title>UI sandbox · unIQue room</title>
</svelte:head>

<ModeWatcher themeColors={{ light: "#f8f9fb", dark: "#1c1e24" }} />

<div class="flex min-h-svh flex-col">
  {@render children()}
</div>

<Toaster />
