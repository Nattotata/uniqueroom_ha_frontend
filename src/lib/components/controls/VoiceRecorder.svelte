<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    CircleStop,
    Mic,
    Pencil,
    Play,
    Save,
    Send,
    Trash2,
  } from "@lucide/svelte";
  import { Button } from "#shadcn/button";
  import * as Dialog from "#shadcn/dialog";
  import { Input } from "#shadcn/input";
  import { Label } from "#shadcn/label";
  import { Caption, Muted } from "#components/typography";
  import fixWebmDuration from "fix-webm-duration";
  import ActionButton from "./ActionButton.svelte";
  import Spinner from "./Spinner.svelte";
  import { getHassInstance } from "#lib/hass.svelte.js";
  import {
    claimAudio,
    onAudioFocus,
    releaseAudio,
  } from "#lib/audio.svelte.js";
  import { GAME } from "#lib/game.js";
  import { toast } from "#lib/toast.svelte.js";
  import type { GameEntities } from "#lib/topics.js";
  import {
    b64ToBlob,
    blobToB64,
    defaultName,
    deliverVoice,
    dropClip,
    extFor,
    fmtSeconds,
    getClip,
    loadLibrary,
    MAX_BYTES,
    MAX_SECONDS,
    mimeFor,
    newClipId,
    pickMime,
    saveLibrary,
    setClip,
    type VoiceItem,
  } from "#lib/voice.js";

  interface Props {
    // the voice entity pair, announced in the room registry
    voice: NonNullable<GameEntities["voice"]>;
  }

  const { voice }: Props = $props();

  const hass = $derived(getHassInstance());

  // One thing plays at a time: recording or previewing a voice message
  // takes the audio focus, which pauses the room microphones, and vice
  // versa.
  const OWNER = "voice";
  let offFocus: (() => void) | undefined;

  const messageOf = (error: unknown) =>
    String((error as Error)?.message ?? error);

  let audio: HTMLAudioElement | undefined = $state();
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let stream: MediaStream | null = null;
  let startedAt = 0;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let armFallback: ReturnType<typeof setTimeout> | undefined;
  // Bumped whenever a start attempt is reset/cancelled, so a late-arriving
  // getUserMedia or worklet callback can tell it is no longer wanted.
  let gen = 0;

  let recording = $state(false);
  let arming = $state(false);
  let asking = $state(false);
  let elapsed = $state(0);
  let blob = $state<Blob | null>(null);
  let ext = $state("webm");
  let duration = $state(0);
  let name = $state("");
  let previewUrl = $state<string | null>(null);
  let busy = $state(false);
  let status = $state("");
  let statusOk = $state(false);
  let library = $state<VoiceItem[]>([]);
  let renameTarget = $state<VoiceItem | null>(null);
  let renameValue = $state("");
  let deleteTarget = $state<VoiceItem | null>(null);

  const say = (text: string, ok = false) => {
    status = text;
    statusOk = ok;
  };

  const clearPreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  };

  // MediaRecorder's WebM carries no duration in its header, so the player
  // reports an Infinity duration: the progress bar sits wrong and
  // scrubbing/replaying misbehaves. Seeking far past the end makes the
  // browser scan to the real end; then reset to the start.
  const primeDuration = () => {
    const el = audio;
    if (!el || el.duration !== Infinity) return;
    const reset = () => {
      el.removeEventListener("timeupdate", reset);
      el.currentTime = 0;
    };
    el.addEventListener("timeupdate", reset);
    el.currentTime = 1e101;
  };

  // Play the bound preview element. Used when the GM explicitly asks to
  // replay a clip — never automatically after recording.
  const playPreview = () =>
    void tick()
      .then(() => {
        primeDuration();
        return audio?.play();
      })
      .catch(() => undefined);

  // The mic's first moments are noisy — its own start-up transient, and on
  // first use the moment the permission is granted — and levels vary take to
  // take. Record through a small graph: a gate holds the opening noise back,
  // then a gentle compressor with makeup gain evens out the rest. The
  // recorder only starts once the gate opens (see `start`), so the opening
  // noise is never captured, not merely clipped.
  const GATE_SKIP_S = 0.5;
  const GATE_FADE_S = 0.15;

  // The gate runs as an AudioWorklet so it counts the samples that actually
  // arrive, not wall-clock: the graph's warm-up (the mic coming live) cannot
  // leak the noise through the way a time-based ramp did. The first N input
  // samples are dropped, then a short fade-in, and it signals when it opens.
  const GATE_WORKLET = `
class StageGate extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.skip = o.skip || 0;
    this.fade = Math.max(1, o.fade || 1);
    this.openAt = this.skip + this.fade;
    this.seen = 0;
    this.opened = false;
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length) return true;
    const len = input[0].length;
    for (let i = 0; i < len; i++) {
      const n = this.seen + i;
      let g = 1;
      if (n < this.skip) g = 0;
      else if (n < this.openAt) g = (n - this.skip) / this.fade;
      for (let c = 0; c < output.length; c++) {
        output[c][i] = (input[c] ? input[c][i] : 0) * g;
      }
    }
    this.seen += len;
    if (!this.opened && this.seen >= this.openAt) {
      this.opened = true;
      // Tell the page the gate is fully open: only now is it recording.
      this.port.postMessage({ type: "open" });
    }
    return true;
  }
}
registerProcessor("stage-gate", StageGate);
`;

  let context: AudioContext | undefined;

  // `onOpen` fires when the gate is fully open, i.e. the take is actually
  // being captured. It reports the truth from the audio thread rather than
  // guessing a wall-clock delay.
  const shape = async (media: MediaStream, onOpen: () => void) => {
    const ctx = new AudioContext();
    context = ctx;
    await ctx.resume().catch(() => undefined);
    const source = ctx.createMediaStreamSource(media);

    let gate: AudioNode;
    try {
      const url = URL.createObjectURL(
        new Blob([GATE_WORKLET], { type: "application/javascript" }),
      );
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(ctx, "stage-gate", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: {
          skip: Math.round(GATE_SKIP_S * ctx.sampleRate),
          fade: Math.round(GATE_FADE_S * ctx.sampleRate),
        },
      });
      node.port.onmessage = (event) => {
        if (event.data?.type === "open") onOpen();
      };
      gate = node;
    } catch {
      // No AudioWorklet: approximate with a time-based ramp.
      const gain = ctx.createGain();
      const arm = GATE_SKIP_S + GATE_FADE_S;
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(1, ctx.currentTime + arm);
      gate = gain;
      window.setTimeout(onOpen, arm * 1000);
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 24;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.25;
    const makeup = ctx.createGain();
    makeup.gain.value = 1.6;
    const destination = ctx.createMediaStreamDestination();
    source
      .connect(gate)
      .connect(compressor)
      .connect(makeup)
      .connect(destination);
    return destination.stream;
  };

  const closeGraph = () => {
    void context?.close().catch(() => undefined);
    context = undefined;
  };

  const stopTracks = () => {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    closeGraph();
  };

  const reset = () => {
    gen++;
    blob = null;
    chunks = [];
    elapsed = 0;
    duration = 0;
    name = "";
    asking = false;
    arming = false;
    clearTimeout(armFallback);
    clearPreview();
    releaseAudio(OWNER);
    say("");
  };

  const setBlob = (recorded: Blob, type: string, seconds: number) => {
    if (recorded.size > MAX_BYTES) {
      say(
        `Nahrávka je moc velká (${Math.round(recorded.size / 1024)} kB, ` +
          `limit ${Math.round(MAX_BYTES / 1024)} kB). Zkrať ji.`,
      );
      return;
    }
    blob = recorded;
    ext = type;
    duration = seconds;
    clearPreview();
    previewUrl = URL.createObjectURL(recorded);
    name = defaultName();
  };

  // MediaRecorder's WebM carries no Duration in its container, so a player
  // reports an unknown length (and won't scrub) until the whole take has
  // been played through once. Patch the duration in up front, so the
  // preview is correct the moment the take is done.
  const finalize = async (raw: Blob, mime: string, ms: number) => {
    let out = raw;
    if (/webm/.test(mime)) {
      try {
        out = await fixWebmDuration(raw, ms, { logger: false });
      } catch {
        out = raw;
      }
    }
    setBlob(out, extFor(mime), Math.round(ms / 1000));
    // Nothing is playing, so hand the focus back: the room sound can come
    // up again.
    releaseAudio(OWNER);
  };

  const stop = () => {
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const start = async () => {
    if (!window.isSecureContext || !navigator.mediaDevices) {
      say(
        "Mikrofon funguje jen přes HTTPS – otevři panel přes https " +
          "adresu (Cloudflare tunel).",
      );
      return;
    }
    reset();
    claimAudio(OWNER);
    const my = gen;
    const stale = () => my !== gen;

    // 1) Ask for the mic. On first use the browser shows a permission
    // prompt and only opens the device once it is allowed, so wait for
    // that and say what is happening.
    asking = true;
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          // The AGC's own warm-up ramp is another audible onset; the
          // compressor downstream levels the take instead.
          autoGainControl: false,
        },
      });
    } catch (error) {
      if (stale()) return;
      asking = false;
      say(
        `Mikrofon není povolený (${messageOf(error)}). Povol ho v prohlížeči.`,
      );
      return;
    }
    if (stale()) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    asking = false;
    stream = media;

    // 2) Warm the device up before capturing. The mic's first moments are
    // noisy — its own start-up transient, and on first use the moment the
    // permission is granted. Run the graph through the gate and only start
    // the recorder once it opens, so that noise is never recorded at all
    // (not merely clipped), which is what the plain gate could not do.
    arming = true;
    let open: () => void = () => undefined;
    const gateOpen = new Promise<void>((resolve) => (open = resolve));
    const arm = () => {
      arming = false;
      clearTimeout(armFallback);
      open();
    };
    armFallback = setTimeout(
      arm,
      (GATE_SKIP_S + GATE_FADE_S) * 1000 + 2000,
    );

    const mime = pickMime();
    let processed: MediaStream;
    try {
      processed = await shape(media, arm);
    } catch {
      if (stale()) return;
      stopTracks();
      arm();
      say("Nahrávání není v tomto prohlížeči podporované.");
      return;
    }
    if (stale()) {
      stopTracks();
      return;
    }
    try {
      recorder = new MediaRecorder(processed, {
        audioBitsPerSecond: 32000,
        ...(mime ? { mimeType: mime } : {}),
      });
    } catch {
      if (stale()) return;
      stopTracks();
      arm();
      say("Nahrávání není v tomto prohlížeči podporované.");
      return;
    }
    chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      const ms = Date.now() - startedAt;
      clearInterval(ticker);
      stopTracks();
      recording = false;
      const type = (recorder?.mimeType || mime || "audio/webm").split(
        ";",
      )[0];
      if (!chunks.length) {
        say("Nahrávka je prázdná.");
        releaseAudio(OWNER);
        return;
      }
      void finalize(new Blob(chunks, { type }), type, ms);
    };

    // 3) The mic has settled: capture from here.
    await gateOpen;
    if (stale()) {
      stopTracks();
      return;
    }
    recorder.start();
    startedAt = Date.now();
    recording = true;
    ticker = setInterval(() => {
      elapsed = Math.floor((Date.now() - startedAt) / 1000);
      if (elapsed >= MAX_SECONDS) stop();
    }, 250);
  };

  const cancel = () => {
    gen++;
    asking = false;
    arming = false;
    clearTimeout(armFallback);
    clearInterval(ticker);
    stopTracks();
    releaseAudio(OWNER);
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };

  const toggleRecord = () => {
    if (busy) return;
    if (recording) stop();
    else if (asking || arming) cancel();
    else void start();
  };

  // --- delivery ------------------------------------------------------

  const send = async () => {
    const h = hass;
    if (!h || !blob || busy) return;
    busy = true;
    try {
      say("Posílám do místnosti…");
      await deliverVoice(h, voice, blob, ext, GAME, (percent) =>
        say(`Posílám do místnosti… ${percent}`),
      );
      reset();
      say("Odesláno – hlasovka se přehrává v místnosti.", true);
      toast("Odesláno do místnosti");
    } catch (error) {
      say(`Odeslání selhalo: ${messageOf(error)}`);
      toast("Odeslání hlasovky selhalo", "error");
    } finally {
      busy = false;
    }
  };

  // --- library (per HA user) -----------------------------------------

  const persist = async (list: VoiceItem[]) => {
    const h = hass;
    if (!h) return;
    const all = await loadLibrary(h);
    all[GAME] = list;
    await saveLibrary(h, all);
    library = list;
  };

  const save = async () => {
    const h = hass;
    if (!h || !blob || busy) return;
    busy = true;
    say("Ukládám do knihovny…");
    try {
      const id = newClipId();
      const label = name.trim().slice(0, 60) || defaultName();
      const b64 = await blobToB64(blob);
      const mime = (blob.type || mimeFor(ext)).split(";")[0];
      await setClip(h, id, { b64, mime, ext });
      await persist([
        {
          id,
          name: label,
          dur: duration,
          size: blob.size,
          ts: Date.now(),
        },
        ...library,
      ]);
      reset();
      say(`Uloženo do knihovny: ${label}`, true);
    } catch (error) {
      say(`Uložení do knihovny selhalo: ${messageOf(error)}`);
    } finally {
      busy = false;
    }
  };

  const playClip = async (item: VoiceItem) => {
    const h = hass;
    if (!h) return;
    try {
      claimAudio(OWNER);
      const clip = await getClip(h, item.id);
      clearPreview();
      let out = b64ToBlob(clip.b64, clip.mime);
      // Old/saved webm clips may carry no duration either; the library
      // knows their length, so patch it in before playing.
      if (item.dur && /webm/.test(clip.mime)) {
        try {
          out = await fixWebmDuration(out, item.dur * 1000, {
            logger: false,
          });
        } catch {
          out = b64ToBlob(clip.b64, clip.mime);
        }
      }
      previewUrl = URL.createObjectURL(out);
      playPreview();
    } catch (error) {
      say(`Chyba: ${messageOf(error)}`);
    }
  };

  const sendClip = async (item: VoiceItem) => {
    const h = hass;
    if (!h || busy) return;
    busy = true;
    try {
      const clip = await getClip(h, item.id);
      say("Posílám do místnosti…");
      await deliverVoice(
        h,
        voice,
        b64ToBlob(clip.b64, clip.mime),
        clip.ext,
        GAME,
        (percent) => say(`Posílám do místnosti… ${percent}`),
      );
      say("Odesláno – hlasovka se přehrává v místnosti.", true);
      toast("Odesláno do místnosti");
    } catch (error) {
      say(`Odeslání selhalo: ${messageOf(error)}`);
      toast("Odeslání hlasovky selhalo", "error");
    } finally {
      busy = false;
    }
  };

  const renameClip = (item: VoiceItem) => {
    renameTarget = item;
    renameValue = item.name;
  };

  const confirmRename = async () => {
    const item = renameTarget;
    const next = renameValue.trim().slice(0, 60);
    renameTarget = null;
    if (!item || !next || next === item.name) return;
    try {
      await persist(
        library.map((entry) =>
          entry.id === item.id ? { ...entry, name: next } : entry,
        ),
      );
      toast("Přejmenováno");
    } catch (error) {
      say(`Přejmenování selhalo: ${messageOf(error)}`);
    }
  };

  const deleteClip = (item: VoiceItem) => {
    deleteTarget = item;
  };

  const confirmDelete = async () => {
    const item = deleteTarget;
    deleteTarget = null;
    if (!item || !hass) return;
    try {
      await persist(library.filter((entry) => entry.id !== item.id));
      await dropClip(hass, item.id);
      toast("Smazáno z knihovny");
    } catch (error) {
      say(`Mazání selhalo: ${messageOf(error)}`);
    }
  };

  // --- status of what is waiting in the room -------------------------

  const ITEM =
    "flex flex-wrap items-center gap-2 rounded-md border px-3 py-2";

  const sync = () => {
    const h = hass;
    if (!h || busy || blob) return;
    const entity = h.states[voice.text];
    if (!entity) {
      if (/^(Připraveno|Chybí)/.test(status)) {
        say(`Chybí entita ${voice.text} – doplň HA konfiguraci.`);
      }
      return;
    }
    const value = entity.state;
    const has =
      Boolean(value) && !["unknown", "unavailable"].includes(value);
    if (has) say(`Připraveno v místnosti: ${value}`, true);
    else if (/^(Připraveno|Chybí)/.test(status)) say("");
  };

  onMount(() => {
    const h = hass;
    if (h) {
      void loadLibrary(h)
        .then((all) => (library = all[GAME] ?? []))
        .catch((error) =>
          say(`Knihovnu se nepodařilo načíst: ${messageOf(error)}`),
        );
    }
    offFocus = onAudioFocus((owner) => {
      if (owner !== null && owner !== OWNER) audio?.pause();
    });
    const id = setInterval(sync, 1000);
    return () => {
      clearInterval(id);
      clearInterval(ticker);
      clearTimeout(armFallback);
      offFocus?.();
      releaseAudio(OWNER);
      stopTracks();
      clearPreview();
      if (recorder && recorder.state !== "inactive") recorder.stop();
    };
  });
</script>

<div class="space-y-4">
  <div class="flex flex-wrap items-center gap-2">
    <Button
      variant={recording ? "destructive" : "outline"}
      class={recording ? "animate-pulse" : undefined}
      disabled={busy}
      onclick={toggleRecord}
    >
      {#if asking || arming}
        <Spinner />
      {:else if recording}
        <CircleStop />
      {:else}
        <Mic />
      {/if}
      {asking
        ? "Čekám na mikrofon…"
        : arming
          ? "Připravuji…"
          : recording
            ? "Zastavit"
            : "Nahrát"}
    </Button>
    <Button disabled={!blob || busy} onclick={() => void send()}>
      <Send />
      Poslat do místnosti
    </Button>
    <Button
      variant="secondary"
      disabled={!blob || busy}
      onclick={() => void save()}
    >
      <Save />
      Uložit do knihovny
    </Button>
    <span
      class="font-mono text-sm tabular-nums"
      class:text-destructive={recording}
    >
      {fmtSeconds(recording ? elapsed : duration)}
    </span>
    {#if recording}
      <Muted as="span">
        zbývá {fmtSeconds(Math.max(0, MAX_SECONDS - elapsed))}
      </Muted>
    {/if}
  </div>

  {#if previewUrl}
    <audio
      bind:this={audio}
      class="w-full"
      src={previewUrl}
      controls
      onloadedmetadata={primeDuration}
      onplay={() => claimAudio(OWNER)}
      onpause={() => releaseAudio(OWNER)}
      onended={() => releaseAudio(OWNER)}
    ></audio>
  {/if}

  {#if blob}
    <Input
      bind:value={name}
      maxlength={60}
      placeholder="Název nahrávky (pro knihovnu)"
      aria-label="Název nahrávky"
    />
  {/if}

  {#if status}
    <Muted class={statusOk ? "text-primary" : undefined}>
      {status}
    </Muted>
  {/if}

  <div class="space-y-2 border-t pt-4">
    <Caption as="span">Moje knihovna hlasovek</Caption>
    {#if !library.length}
      <Muted>
        Zatím nic. Nahraj hlasovku a dej „Uložit do knihovny“ –
        zůstane u tvého účtu.
      </Muted>
    {:else}
      {#each library as item (item.id)}
        <div class={ITEM}>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm">{item.name}</span>
            <Caption>
              {item.dur
                ? `${fmtSeconds(item.dur)} · `
                : ""}{Math.round(item.size / 1024)} kB
            </Caption>
          </span>
          <Button
            variant="ghost"
            size="icon"
            title="Poslechnout u sebe"
            aria-label="Poslechnout u sebe"
            disabled={busy}
            onclick={() => void playClip(item)}
          >
            <Play />
          </Button>
          <ActionButton
            label="Poslat do místnosti"
            disabled={busy}
            action={() => sendClip(item)}
          />
          <Button
            variant="ghost"
            size="icon"
            title="Přejmenovat"
            aria-label="Přejmenovat"
            disabled={busy}
            onclick={() => renameClip(item)}
          >
            <Pencil />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            class="text-destructive"
            title="Smazat z knihovny"
            aria-label="Smazat z knihovny"
            disabled={busy}
            onclick={() => deleteClip(item)}
          >
            <Trash2 />
          </Button>
        </div>
      {/each}
    {/if}
  </div>
</div>

<Dialog.Root
  open={renameTarget !== null}
  onOpenChange={(next) => {
    if (!next) renameTarget = null;
  }}
>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Přejmenovat hlasovku</Dialog.Title>
      <Dialog.Description>
        Nový název uvidíš jen ty ve své knihovně.
      </Dialog.Description>
    </Dialog.Header>
    <div class="grid gap-2">
      <Label for="voice-name">Nový název</Label>
      <Input
        id="voice-name"
        maxlength={60}
        bind:value={renameValue}
        onkeydown={(event) => {
          if (event.key === "Enter") void confirmRename();
        }}
      />
    </div>
    <Dialog.Footer>
      <ActionButton label="Uložit" action={confirmRename} />
      <Button variant="outline" onclick={() => (renameTarget = null)}>
        Zrušit
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root
  open={deleteTarget !== null}
  onOpenChange={(next) => {
    if (!next) deleteTarget = null;
  }}
>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Smazat hlasovku?</Dialog.Title>
      <Dialog.Description>
        „{deleteTarget?.name}“ zmizí z tvé knihovny.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <ActionButton
        label="Smazat"
        tone="destructive"
        action={confirmDelete}
      />
      <Button variant="outline" onclick={() => (deleteTarget = null)}>
        Zrušit
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
