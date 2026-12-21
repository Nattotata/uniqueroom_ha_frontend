<script lang="ts">
  // A dev-only contact sheet for the code-built cat head
  // (`cat-head.ts`). It renders the head in every pose it can take, once, to
  // still canvases — so the rig can be checked without a camera, a broker or
  // a running queue. Open /cat-preview, or shoot it headless (see
  // tools/cat-shot.sh). Not linked from the app.
  import { onMount } from "svelte";
  import CameraPtz from "#lib/components/controls/CameraPtz.svelte";
  import { mockCameras } from "#lib/mock/cameras.js";
  import {
    createCatHead,
    type CatPose,
  } from "#lib/components/controls/cat-head.js";

  interface Cell {
    label: string;
    pose: CatPose;
    // step on to a chosen phase for the looping animations (busy bob)
    seconds?: number;
  }

  const cells: Cell[] = [
    {
      label: "rest",
      pose: { pan: 0, tilt: 0, tongue: 0, open: 0, busy: false },
    },
    {
      label: "pan −40° (left)",
      pose: { pan: -40, tilt: 0, tongue: 0, open: 0, busy: false },
    },
    {
      label: "pan +40° (right)",
      pose: { pan: 40, tilt: 0, tongue: 0, open: 0, busy: false },
    },
    {
      label: "tilt +35° (up)",
      pose: { pan: 0, tilt: 35, tongue: 0, open: 0, busy: false },
    },
    {
      label: "tilt −35° (down)",
      pose: { pan: 0, tilt: -35, tongue: 0, open: 0, busy: false },
    },
    {
      label: "tongue (hover / queued)",
      pose: {
        pan: 0,
        tilt: 0,
        tongue: 0.95,
        open: 0.15,
        busy: false,
      },
    },
    {
      label: "busy (queue draining)",
      pose: { pan: 0, tilt: 0, tongue: 0.9, open: 0, busy: true },
      seconds: 6.2,
    },
    {
      label: "eat — open",
      pose: { pan: 0, tilt: -10, tongue: 0, open: 0.9, busy: false },
    },
    {
      label: "eat — chew",
      pose: {
        pan: 0,
        tilt: -6,
        tongue: 0.2,
        open: 0.35,
        busy: false,
      },
    },
  ];

  let els: HTMLCanvasElement[] = $state([]);
  let heroEl: HTMLCanvasElement;
  let furEl: HTMLCanvasElement;

  const camera = mockCameras[0];

  const BG = 0xdde3ea;

  onMount(() => {
    let disposed = false;
    const disposers: (() => void)[] = [];
    void (async () => {
      const THREE = await import("three");
      const { OutlineEffect } =
        await import("three/examples/jsm/effects/OutlineEffect.js");
      if (disposed) return;

      // One renderer per canvas; the hero is the same rig, just larger, so the
      // muzzle and mouth can be judged up close.
      const shoot = (
        canvas: HTMLCanvasElement,
        pose: CatPose,
        size: number,
        seconds = 1.5,
        fur = true,
      ) => {
        const renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: true,
          preserveDrawingBuffer: true,
        });
        renderer.setPixelRatio(2);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        const outline = new OutlineEffect(renderer, {
          defaultThickness: 0.008,
          defaultColor: [0.227, 0.176, 0.149],
        });

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(BG);
        const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
        camera.position.set(0, 0.35, 5.4);
        camera.lookAt(0, 0.05, 0);

        scene.add(new THREE.AmbientLight(0xffffff, 1.5));
        const key = new THREE.DirectionalLight(0xffffff, 2.4);
        key.position.set(2.5, 3.5, 4);
        scene.add(key);
        const rim = new THREE.DirectionalLight(0xffd9b0, 1.1);
        rim.position.set(-3, 1, -2);
        scene.add(rim);
        const fill = new THREE.DirectionalLight(0xcfe0ff, 0.7);
        fill.position.set(-2, -1, 3);
        scene.add(fill);

        const cat = createCatHead({ fur });
        scene.add(cat.group);
        cat.setTargets(pose);
        // Settle the pose, then stop at the requested phase for looping bits.
        const steps = Math.round(seconds / 0.05);
        for (let s = 0; s < steps; s++) cat.update(0.05);

        renderer.setSize(size, size, false);
        camera.aspect = 1;
        camera.updateProjectionMatrix();
        outline.render(scene, camera);

        disposers.push(() => {
          cat.dispose();
          renderer.dispose();
        });
      };

      if (heroEl) {
        shoot(
          heroEl,
          { pan: 0, tilt: 0, tongue: 0, open: 0, busy: false },
          360,
        );
      }
      if (furEl) {
        shoot(
          furEl,
          { pan: 0, tilt: 0, tongue: 0, open: 0, busy: false },
          360,
          1.5,
          false,
        );
      }
      for (let i = 0; i < cells.length; i++) {
        const canvas = els[i];
        if (canvas)
          shoot(canvas, cells[i].pose, 210, cells[i].seconds);
      }
    })();

    return () => {
      disposed = true;
      disposers.forEach((d) => d());
    };
  });
</script>

<div class="min-h-svh bg-background p-6">
  <h1 class="mb-1 text-lg font-semibold">Cat head — pose sheet</h1>
  <p class="mb-5 text-sm text-muted-foreground">
    Code-built rig for the PTZ mascot. Dev-only; not linked from the
    app.
  </p>
  <div class="mb-6 flex flex-wrap items-start gap-6">
    <figure class="flex flex-col items-center gap-2">
      <canvas
        bind:this={heroEl}
        width="360"
        height="360"
        class="rounded-lg border"
        style="width:360px;height:360px"
      ></canvas>
      <figcaption class="text-xs text-muted-foreground">
        rest — fur (default)
      </figcaption>
    </figure>
    <figure class="flex flex-col items-center gap-2">
      <canvas
        bind:this={furEl}
        width="360"
        height="360"
        class="rounded-lg border"
        style="width:360px;height:360px"
      ></canvas>
      <figcaption class="text-xs text-muted-foreground">
        painted (old)
      </figcaption>
    </figure>
    <div class="grid w-fit grid-cols-3 gap-5">
      {#each cells as cell, i (cell.label)}
        <figure class="flex flex-col items-center gap-2">
          <canvas
            bind:this={els[i]}
            width="210"
            height="210"
            class="rounded-lg border"
            style="width:210px;height:210px"
          ></canvas>
          <figcaption class="text-xs text-muted-foreground">
            {cell.label}
          </figcaption>
        </figure>
      {/each}
    </div>
  </div>

  <h2 class="mt-10 mb-1 text-lg font-semibold">In the pad</h2>
  <p class="mb-5 text-sm text-muted-foreground">
    The same rig inside the real PTZ control, wired to a mock camera.
    Hover an arrow for the tongue; the fish button recentres and
    feeds.
  </p>
  <div class="w-fit rounded-lg border p-4">
    <CameraPtz {camera} />
  </div>
</div>
