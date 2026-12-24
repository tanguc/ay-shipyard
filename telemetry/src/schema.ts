// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project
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

// always present
export const KEYS = [
  "installer",
  "command",
  "components",
  "macos",
  "arch",
  "result",
  "failed_step",
  "duration",
  "selected_components",
  "aybar",
  "sudo_used",
  "source",
  "flags",
] as const;

// present when the installer could read them: the machine profile and the
// install ID when one exists, the gateway counts only on doctor and upgrade
// when the local gateway answers
export const OPTIONAL_KEYS = [
  "install_id",
  "mac_model",
  "cpu",
  "ram_gb",
  "disk_free",
  "locale",
  "timezone",
  "logins",
  "plugins_enabled",
] as const;

export const ALL_KEYS = [...KEYS, ...OPTIONAL_KEYS] as const;

export const SOURCES = ["release", "checkout"] as const;
export const DISK_FREE = ["<20G", "20-50G", "50-100G", "100-250G", "250G+"] as const;

// flag names only, never a value; install.sh drops any other flag
export const FLAGS = [
  "components",
  "source",
  "src-dir",
  "src",
  "release-base-url",
  "manifest",
  "port",
  "prefix",
  "logbook-receiver",
  "yes",
  "modify-rc",
  "no-service",
  "adopt",
  "force",
  "purge",
  "use-sudo",
  "allow-root",
  "unattended",
] as const;

// gateway login types; anything else the gateway reports is counted as other
export const PROVIDERS = ["claude", "codex", "copilot", "gemini", "antigravity", "other"] as const;
// first-party plugin ids; a plugin that is not listed is left out
export const PLUGINS = ["account-scope", "archive"] as const;

export const MAX_BODY = 2048;

const RELEASE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const MACOS = /^\d{1,3}(\.\d{1,3}){0,2}$/;
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAC_MODEL = /^[A-Za-z]{2,16}\d{1,3},\d{1,2}$/;
const CPU = /^[A-Za-z0-9 ().@+-]{1,64}$/;
const LOCALE = /^[a-z]{2,3}(-[A-Za-z]{4})?(_[A-Z]{2})?$/;
const TIMEZONE = /^[A-Za-z][A-Za-z0-9_+-]{0,31}(\/[A-Za-z0-9_+-]{1,32}){0,2}$/;

export type Event = {
  installer: string;
  command: (typeof COMMANDS)[number];
  components: Partial<Record<(typeof COMPONENTS)[number], string>>;
  macos: string;
  arch: (typeof ARCHES)[number];
  result: (typeof RESULTS)[number];
  failed_step: string;
  duration: (typeof DURATIONS)[number];
  selected_components: (typeof COMPONENTS)[number][];
  aybar: boolean;
  sudo_used: boolean;
  source: (typeof SOURCES)[number];
  flags: (typeof FLAGS)[number][];
  install_id?: string;
  mac_model?: string;
  cpu?: string;
  ram_gb?: number;
  disk_free?: (typeof DISK_FREE)[number];
  locale?: string;
  timezone?: string;
  logins?: Partial<Record<(typeof PROVIDERS)[number], number>>;
  plugins_enabled?: (typeof PLUGINS)[number][];
};

const isStr = (v: unknown): v is string => typeof v === "string";
const oneOf = (list: readonly string[], v: unknown): boolean => isStr(v) && list.includes(v);
const matches = (re: RegExp, v: unknown): boolean => isStr(v) && re.test(v);
const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
// a list of distinct names from a fixed list
const nameList = (list: readonly string[], v: unknown): boolean =>
  Array.isArray(v) && v.length <= list.length && v.every((x) => oneOf(list, x)) && new Set(v).size === v.length;

// an Event, or the reason it is refused
export function validate(v: unknown): Event | string {
  if (!plain(v)) return "not an object";
  const keys = Object.keys(v);
  for (const k of keys) if (!(ALL_KEYS as readonly string[]).includes(k)) return `unknown field ${k.slice(0, 32)}`;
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
  if (!nameList(COMPONENTS, v.selected_components)) return "bad selected_components";
  if (typeof v.aybar !== "boolean") return "bad aybar";
  if (typeof v.sudo_used !== "boolean") return "bad sudo_used";
  if (!oneOf(SOURCES, v.source)) return "bad source";
  if (!nameList(FLAGS, v.flags)) return "bad flags";

  if ("install_id" in v && !matches(UUID4, v.install_id)) return "bad install_id";
  if ("mac_model" in v && !matches(MAC_MODEL, v.mac_model)) return "bad mac_model";
  if ("cpu" in v && !matches(CPU, v.cpu)) return "bad cpu";
  if ("ram_gb" in v && !(Number.isInteger(v.ram_gb) && (v.ram_gb as number) >= 1 && (v.ram_gb as number) <= 4096)) return "bad ram_gb";
  if ("disk_free" in v && !oneOf(DISK_FREE, v.disk_free)) return "bad disk_free";
  if ("locale" in v && !matches(LOCALE, v.locale)) return "bad locale";
  if ("timezone" in v && !matches(TIMEZONE, v.timezone)) return "bad timezone";
  if ("logins" in v) {
    if (!plain(v.logins)) return "bad logins";
    for (const [name, n] of Object.entries(v.logins)) {
      if (!(PROVIDERS as readonly string[]).includes(name)) return "bad login type";
      if (!(Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 9999)) return "bad login count";
    }
  }
  if ("plugins_enabled" in v && !nameList(PLUGINS, v.plugins_enabled)) return "bad plugins_enabled";
  return v as Event;
}

// the raw request body: refused when over MAX_BODY bytes or not JSON
export function validateBody(raw: string): Event | string {
  if (new TextEncoder().encode(raw).length > MAX_BODY) return "body too large";
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "not json";
  }
  return validate(v);
}
