<script lang="ts">
  import { onMount } from "svelte";
  import { cn } from "#lib/utils.js";
  import { createCatHead } from "./cat-head.js";

  interface Props {
    // The intent accumulated this session, in degrees: pan = yaw (x), tilt =
    // pitch (y, positive = up). Not the camera's position — the camera can't
    // report that — so this is what we have *asked* for.
    pan: number;
    tilt: number;
    // While the queue drains the head keeps moving.
    busy?: boolean;
    // A fish has landed; the cat chomps.
    eating?: boolean;
    // Pointer is over a movement button.
    tongue?: boolean;
    class?: string;
  }

  const {
    pan,
    tilt,
    busy = false,
    eating = false,
    tongue = false,
    class: className,
  }: Props = $props();

  let canvas: HTMLCanvasElement;
  let dispose: (() => void) | undefined;

  onMount(() => {
    let cancelled = false;
    let raf = 0;
    void (async () => {
      const THREE = await import("three");
      const { OutlineEffect } =
        await import("three/examples/jsm/effects/OutlineEffect.js");
      if (cancelled) return;

      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      // A dark line around every form, like the show's ink work.
      const outline = new OutlineEffect(renderer, {
        defaultThickness: 0.006,
        defaultColor: [0.227, 0.176, 0.149],
      });

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      camera.position.set(0, 0.15, 5);
      camera.lookAt(0, 0.02, 0);

      scene.add(new THREE.AmbientLight(0xffffff, 1.5));
      const key = new THREE.DirectionalLight(0xffffff, 2.4);
      key.position.set(2.5, 3.5, 4);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xffd9b0, 1.0);
      rim.position.set(-3, 1, -2);
      scene.add(rim);
      const fill = new THREE.DirectionalLight(0xcfe0ff, 0.6);
      fill.position.set(-2, -1, 3);
      scene.add(fill);

      const cat = createCatHead({ fur: true });
      scene.add(cat.group);

      const parent = canvas.parentElement;
      const resize = () => {
        const w = parent?.clientWidth ?? 0;
        const h = parent?.clientHeight ?? 0;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      const observer = new ResizeObserver(resize);
      if (parent) observer.observe(parent);

      let eatT = 0;
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min((now - last) / 1000, 0.1);
        last = now;

        // The chomp: a few bites across the eating window, so the jaw snaps
        // rather than opening once and staying put.
        eatT = eating ? eatT + dt : 0;
        const chomp = eating
          ? Math.pow(Math.abs(Math.sin(eatT * 13)), 0.6)
          : 0;
        const dip = eating ? -6 : 0;

        cat.setTargets({
          pan,
          tilt: tilt + dip,
          // Tongue = "about to move" (hover) or "working through the queue",
          // but not mid-bite.
          tongue: (tongue || busy) && !eating ? 1 : 0,
          open: chomp,
          busy,
        });
        cat.update(dt);

        outline.render(scene, camera);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      dispose = () => {
        cancelAnimationFrame(raf);
        observer.disconnect();
        cat.dispose();
        renderer.dispose();
      };
    })();

    return () => {
      cancelled = true;
      dispose?.();
    };
  });
</script>

<!-- The code-built cat head: a mascot for the *intent*, not a claim
     about where the camera is. Its rig lives in cat-head.ts. -->
<div class={cn("relative", className)} aria-hidden="true">
  <canvas bind:this={canvas} class="block size-full"></canvas>
</div>
