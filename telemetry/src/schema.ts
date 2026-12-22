// the only payload the install telemetry endpoint accepts. install.sh builds it
// and its tests check their output against validate()

export const COMPONENTS = ["gateway", "bulkhead", "logbook", "ay", "aybar"] as const;
export const COMMANDS = ["install", "upgrade", "uninstall", "doctor"] as const;
export const ARCHES = ["aarch64", "amd64", "other"] as const;
export const RESULTS = ["ok", "failed"] as const;
export const DURATIONS = ["0-10s", "10-30s", "30-60s", "1-2m", "2-5m", "5-10m", "10m+"] as const;

// install.sh maps its step names onto these, so no label or path gets through
export const STEPS = [
  "start",
  "preflight",
  ...COMPONENTS.map((c) => `fetch-${c}`),
  ...COMPONENTS.map((c) => `install-${c}`),
  "gateway-config",
  "gateway-service",
  "restart-gateway",
  "health-check",
  "logbook-config",
  "path",
  "start-agent",
  "uninstall",
  "stop-agent",
  "remove-file",
  "remove-leftovers",
  "doctor",
  "done",
  "other",
] as const;

export const KEYS = ["installer", "command", "components", "macos", "arch", "result", "failed_step", "duration"] as const;

export const MAX_BODY = 1024;

const RELEASE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const MACOS = /^\d{1,3}(\.\d{1,3}){0,2}$/;

export type Event = {
  installer: string;
  command: (typeof COMMANDS)[number];
  components: Partial<Record<(typeof COMPONENTS)[number], string>>;
  macos: string;
  arch: (typeof ARCHES)[number];
  result: (typeof RESULTS)[number];
  failed_step: string;
  duration: (typeof DURATIONS)[number];
};

const isStr = (v: unknown): v is string => typeof v === "string";
const oneOf = (list: readonly string[], v: unknown): boolean => isStr(v) && list.includes(v);
const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

// an Event, or the reason it is refused
export function validate(v: unknown): Event | string {
  if (!plain(v)) return "not an object";
  const keys = Object.keys(v);
  for (const k of keys) if (!(KEYS as readonly string[]).includes(k)) return `unknown field ${k.slice(0, 32)}`;
  for (const k of KEYS) if (!(k in v)) return `missing field ${k}`;

  if (!(v.installer === "dev" || (isStr(v.installer) && RELEASE.test(v.installer)))) return "bad installer";
  if (!oneOf(COMMANDS, v.command)) return "bad command";
  if (!plain(v.components)) return "bad components";
  for (const [name, ver] of Object.entries(v.components)) {
    if (!(COMPONENTS as readonly string[]).includes(name)) return "bad component";
    if (!(ver === "other" || (isStr(ver) && RELEASE.test(ver)))) return "bad component version";
  }
  if (!(v.macos === "other" || (isStr(v.macos) && MACOS.test(v.macos)))) return "bad macos";
  if (!oneOf(ARCHES, v.arch)) return "bad arch";
  if (!oneOf(RESULTS, v.result)) return "bad result";
  if (v.result === "ok" ? v.failed_step !== "" : !oneOf(STEPS, v.failed_step)) return "bad failed_step";
  if (!oneOf(DURATIONS, v.duration)) return "bad duration";
  return v as Event;
}
