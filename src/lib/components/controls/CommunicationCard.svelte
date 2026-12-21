<script lang="ts">
  import * as Card from "#shadcn/card";
  import { Muted } from "#components/typography";
  import type { AudioSource } from "#lib/mock/audio.js";
  import type { Camera } from "#lib/mock/cameras.js";
  import type { GameEntities } from "#lib/topics.js";
  import AudioPlayer from "./AudioPlayer.svelte";
  import CameraView from "./CameraView.svelte";
  import CardSection from "./CardSection.svelte";
  import VoiceRecorder from "./VoiceRecorder.svelte";

  interface Props {
    sources: AudioSource[];
    cameras?: Camera[];
    // the room's voice entity pair; the section hides without it
    voice?: GameEntities["voice"];
  }

  const { sources, cameras, voice }: Props = $props();

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";
</script>

<Card.Root class={PAD}>
  <Card.Header>
    <Card.Title>Komunikace</Card.Title>
    <Card.Description>
      Zvuk z místnosti a kamery. Obraz se nepřenáší, dokud kameru
      neotevřeš; zvuk jde i bez otevření obrazu.
    </Card.Description>
  </Card.Header>
  <Card.Content class="space-y-5">
    <CardSection title="Mikrofon">
      <Muted>Poslouchej zvuk z kamer a mikrofonů v místnosti.</Muted>
      <AudioPlayer bare {sources} />
    </CardSection>
    {#if voice}
      <CardSection title="Hlasovka">
        <Muted>
          Nahraj vzkaz a přehraj ho hráčům v místnosti. Knihovna je u
          tvého účtu, takže ji uvidíš i odjinud.
        </Muted>
        <VoiceRecorder {voice} />
      </CardSection>
    {/if}
    <CardSection title="Kamery">
      <Muted>
        Rozbal kameru pro živý obraz; otevřených může být víc naráz.
      </Muted>
      <CameraView bare {cameras} />
    </CardSection>
  </Card.Content>
</Card.Root>
