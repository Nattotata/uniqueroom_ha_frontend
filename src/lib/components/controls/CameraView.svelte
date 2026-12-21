<script lang="ts">
  import * as Card from "#shadcn/card";
  import { Muted } from "#components/typography";
  import { mockCameras, type Camera } from "#lib/mock/cameras.js";
  import CameraTile from "./CameraTile.svelte";

  interface Props {
    cameras?: Camera[];
    // No card chrome: for embedding inside another card (CommunicationCard).
    bare?: boolean;
  }

  const { cameras = mockCameras, bare = false }: Props = $props();

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";
</script>

{#snippet tiles()}
  {#if cameras.length}
    <!-- One camera per row, even on wide screens: a PTZ
         pad under a half-width tile is cramped, and the
         tile reads better full width. -->
    <div class="grid gap-3">
      {#each cameras as camera (camera.id)}
        <CameraTile {camera} />
      {/each}
    </div>
  {:else}
    <Muted>Žádné kamery.</Muted>
  {/if}
{/snippet}

{#if bare}
  {@render tiles()}
{:else}
  <Card.Root class={PAD}>
    <Card.Header>
      <Card.Title>Kamery</Card.Title>
      <Card.Description>
        Rozbal kameru pro živý obraz; otevřených může být víc naráz.
        Nic se nepřenáší, dokud kameru neotevřeš. Zvuk je v přehrávači
        níž; vzdálení diváci se napojují přes relay, aby se upload z
        místa nezahlcoval.
      </Card.Description>
    </Card.Header>
    <Card.Content>
      {@render tiles()}
    </Card.Content>
  </Card.Root>
{/if}
