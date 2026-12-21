// A minimal view of Home Assistant's frontend `hass` object.
// Full typings live in the HA frontend, but the sandbox only needs
// these few shapes.

export interface HassEntity {
  state: string;
  attributes: Record<string, unknown>;
}

export interface Hass {
  states: Record<string, HassEntity>;
  callService: (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>,
    // Suppress HA's error toast and return the service's response data
    // (needed for tapo_ptz, which reports refusals as a response, not a raise).
    notifyOnError?: boolean,
    returnResponse?: boolean,
  ) => Promise<unknown>;
  // Raw WebSocket command channel, for the few things with no service:
  // `frontend/get_user_data` / `frontend/set_user_data` (the voice library).
  callWS?: (message: Record<string, unknown>) => Promise<unknown>;
  // The signed-in frontend user, for actions that record who did them
  // (the result dialog signs with the GM's name).
  user?: {
    name?: string;
    id?: string;
  };
  connection: {
    subscribeMessage: (
      handler: (message: unknown) => void,
      message: Record<string, unknown>,
    ) => Promise<() => void>;
    // The socket carries the same auth object (home-assistant-js-websocket).
    options?: {
      auth?: { data?: { access_token?: string } };
    };
  };
  // The frontend auth object; `data.access_token` is HA's (rotating) JWT.
  auth?: { data?: { access_token?: string } };
}

export interface MqttMessage {
  topic: string;
  payload: string;
  retain: boolean;
}

// When our app is embedded in Home Assistant (an iframe card or a
// `panel_custom`), the frontend exposes the live `hass` object on the
// `<home-assistant>` element of the parent document. That gives us
// authenticated calls with no token of our own.
export const getHass = (): Hass | null => {
  try {
    const parent = window.parent.document.querySelector(
      "home-assistant",
    ) as (HTMLElement & { hass?: Hass }) | null;
    return parent?.hass ?? null;
  } catch {
    // cross-origin parent, or opened outside Home Assistant
    return null;
  }
};

// Home Assistant swaps the `hass` object on every state change, so
// polling for a new identity is enough to react to updates. Returns
// an unsubscribe function.
export const watchHass = (onChange: (hass: Hass) => void) => {
  let last: Hass | null = null;
  const tick = () => {
    const next = getHass();
    if (next && next !== last) {
      last = next;
      onChange(next);
    }
  };
  tick();
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
};

const normalize = (event: unknown): MqttMessage => {
  const e = event as {
    topic?: string;
    payload?: string;
    retain?: boolean;
  };
  return {
    topic: e.topic ?? "",
    payload: e.payload ?? "",
    retain: Boolean(e.retain),
  };
};

// Subscribe to an MQTT topic (wildcards allowed) through Home
// Assistant's WebSocket API. The pattern is the source of truth for
// everything dynamic in this app.
export const subscribeMqtt = (
  hass: Hass,
  pattern: string,
  onMessage: (message: MqttMessage) => void,
) =>
  hass.connection.subscribeMessage(
    (event) => onMessage(normalize(event)),
    { type: "mqtt/subscribe", topic: pattern },
  );

export const publishMqtt = (
  hass: Hass,
  topic: string,
  payload: string,
  retain = false,
) => hass.callService("mqtt", "publish", { topic, payload, retain });
