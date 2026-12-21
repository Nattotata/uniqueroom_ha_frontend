// Camera PTZ is driven by the node's `tapo_ptz` service, not by HA entities:
// the whole HACS integration (a config entry per camera, entities, motion) is
// far more than "log in and nudge the camera". The service takes the camera id
// from cameras.yaml and a degree offset. See notes/uniqueroom_ptz_session.md.
//
// The camera reports nothing back when a move finishes — pytapo's moveMotor
// just returns — so a move is *assumed* to take MOVE_MS and the next one is
// sent only after that. Nudges therefore queue, and the pad shows the depth.
//
// A refusal (out of range: `MOTOR_LOCKED_ROTOR`, -64304) comes back as a
// *response* (`{ok: false, error}`), not a raised error — so it shows in the
// pad instead of as a Home Assistant toast.
import type { Hass } from "#lib/ha.js";

// Time to allow one nudge before sending the next. The *command* lands in
// ~0.4 s (measured), but the motor keeps travelling well past that — observed
// at more than 2 s — so this is dominated by the camera's travel, not our
// code. Tune up if moves overlap, down if the queue drains slower than it
// actually moves.
export const MOVE_MS = 2500;

// How long a refusal stays on screen.
const ERROR_MS = 6000;

export type Direction = "up" | "down" | "left" | "right";

const OPPOSITE: Record<Direction, Direction> = {
  up: "down",
  down: "up",
  left: "right",
  right: "left",
};

const DIR_LABEL: Record<Direction, string> = {
  up: "nahoru",
  down: "dolů",
  left: "vlevo",
  right: "vpravo",
};

// Which direction a nudge pushes. The pad only sends single-axis moves.
const dirOf = (x: number, y: number): Direction | null => {
  if (y > 0) return "up";
  if (y < 0) return "down";
  if (x > 0) return "right";
  if (x < 0) return "left";
  return null;
};

export interface Move {
  x: number;
  y: number;
}

export interface MoveResult {
  ok?: boolean;
  error?: string;
  code?: number | null;
}

// -64304 = MOTOR_LOCKED_ROTOR: a pan (x) or tilt (y) range is reached. The
// camera gives no axis, so we name the direction we pushed.
const CODE_TEXT: Record<number, string> = {
  [-64304]: "Dosažen limit",
};

const refusalText = (result: MoveResult, dir: Direction | null) => {
  const known =
    result.code != null ? CODE_TEXT[result.code] : undefined;
  if (known)
    return dir ? `${known} ${DIR_LABEL[dir]}` : `${known} pohybu`;
  return result.error || "Kamera to odmítla";
};

// Cap the queue: past this, further clicks are disregarded, so a held pad
// cannot pile up an unbounded backlog of commands.
export const MAX_QUEUE = 10;

export interface PtzQueue {
  readonly pending: number;
  readonly busy: boolean;
  readonly error: string | null;
  // Directions whose last move was refused (out of range) — so the pad can
  // show which way the camera is stuck.
  readonly blocked: Record<Direction, boolean>;
  // The commanded orientation, in degrees, accumulated from the moves we have
  // sent (the camera gives no position feedback). yaw = pan (x), pitch = tilt
  // (y, positive = up). The cat follows these so it moves as the camera is
  // told to.
  readonly pan: number;
  readonly tilt: number;
  move: (x: number, y: number) => void;
  calibrate: () => void;
  // Reset the cat's pose only (the display), without touching the camera.
  recenter: () => void;
}

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const NO_BLOCKED: Record<Direction, boolean> = {
  up: false,
  down: false,
  left: false,
  right: false,
};

// A per-camera queue: nudges append, and a single drain loop sends them one at
// a time, spaced by MOVE_MS. `pending` is the depth the UI shows, so input is
// never silently dropped — it is visibly waiting its turn.
export const createPtzQueue = (
  getHass: () => Hass | null,
  getCameraId: () => string,
): PtzQueue => {
  let queue = $state<Move[]>([]);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let errorTimer: ReturnType<typeof setTimeout> | undefined;
  let pan = $state(0);
  let tilt = $state(0);
  let blocked = $state<Record<Direction, boolean>>({ ...NO_BLOCKED });

  const clearError = () => {
    if (errorTimer) clearTimeout(errorTimer);
    errorTimer = undefined;
    error = null;
  };

  const refuse = (message: string) => {
    error = message;
    if (errorTimer) clearTimeout(errorTimer);
    errorTimer = setTimeout(() => (error = null), ERROR_MS);
  };

  // returnResponse + notifyOnError=false: get the service's result without a
  // toast (a refusal is not an exception here).
  const call = async (
    service: string,
    data: Record<string, unknown>,
  ): Promise<MoveResult | undefined> => {
    const raw = (await getHass()?.callService(
      "tapo_ptz",
      service,
      data,
      undefined,
      false,
      true,
    )) as Record<string, unknown> | undefined;
    if (raw == null) return undefined;
    // Home Assistant wraps the result — `{service_response: {...}}` over REST,
    // `{response: {...}}` over the socket. Unwrap it or `ok` is never seen.
    return (raw.service_response ??
      raw.response ??
      raw) as MoveResult;
  };

  const drain = async () => {
    if (busy) return;
    busy = true;
    try {
      while (queue.length) {
        const { x, y } = queue[0];
        const dir = dirOf(x, y);
        let result: MoveResult | undefined;
        try {
          result = await call("move", {
            camera: getCameraId(),
            x,
            y,
          });
        } catch {
          result = { ok: false, error: "Kameru nelze kontaktovat" };
        }
        if (result && result.ok === false) {
          // Out of range (or another refusal): mark that way as stuck, drop
          // the queued steps (they would hit the same wall) and say why.
          if (dir) blocked = { ...blocked, [dir]: true };
          refuse(refusalText(result, dir));
          queue = [];
          break;
        }
        // A move that worked means we are away from that wall — clear this
        // direction and its opposite.
        if (dir) {
          blocked = {
            ...blocked,
            [dir]: false,
            [OPPOSITE[dir]]: false,
          };
        }
        clearError();
        await sleep(MOVE_MS);
        queue = queue.slice(1);
      }
    } finally {
      busy = false;
    }
  };

  return {
    get pending() {
      return queue.length;
    },
    get busy() {
      return busy;
    },
    get error() {
      return error;
    },
    get blocked() {
      return blocked;
    },
    get pan() {
      return pan;
    },
    get tilt() {
      return tilt;
    },
    move(x, y) {
      // Past the cap, disregard: a held pad must not pile up a huge backlog.
      if (queue.length >= MAX_QUEUE) return;
      // The cat follows the *intent*, so it turns on the click, not as the
      // queue drains: click five times and it turns five steps at once. The
      // drain below still spaces the actual commands to the camera.
      pan += x;
      tilt += y;
      queue = [...queue, { x, y }];
      void drain();
    },
    recenter() {
      pan = 0;
      tilt = 0;
    },
    calibrate() {
      void call("calibrate", { camera: getCameraId() }).then(
        (result) => {
          if (result && result.ok === false) {
            refuse(refusalText(result, null));
          } else {
            // Calibration re-homes the camera.
            pan = 0;
            tilt = 0;
            blocked = { ...NO_BLOCKED };
            clearError();
          }
        },
      );
    },
  };
};
