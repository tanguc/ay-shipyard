// the only payload POST /v1/errors accepts, sent by `ay` and by a failed
// install.sh run. No imports, so the receiver can vendor this file as it is.
// The senders clean their messages first; clean() does it again before a
// message is stored

export const ERRORS_PATH = "/v1/errors";
export const MAX_ERRORS_BODY = 16_384;
export const MAX_EVENTS = 20;
export const MAX_MESSAGE = 300;
export const MAX_COUNT = 100_000;

export const ERROR_SOURCES = ["ay", "installer"] as const;
export const ERROR_COMPONENTS = ["ay", "gateway", "bulkhead", "installer", "claude-code"] as const;
export const ERROR_ARCHES = ["arm64", "amd64"] as const;
export const VERSION_KEYS = ["ay", "gateway", "bulkhead", "ay-bar", "claude", "installer"] as const;

export const REPORT_KEYS = ["schema", "install_id", "source", "versions", "macos", "arch", "events"] as const;
export const EVENT_KEYS = ["component", "code", "message", "count", "first", "last"] as const;

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const MACOS = /^\d{1,3}(\.\d{1,3}){0,2}$/;
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CODE = /^[a-z0-9_]{1,40}$/;
const UTC = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{1,9})?Z$/;

export type ErrorEvent = {
  component: (typeof ERROR_COMPONENTS)[number];
  code: string;
  message: string;
  count: number;
  first: string;
  last: string;
};

export type ErrorReport = {
  schema: 1;
  install_id?: string;
  source: (typeof ERROR_SOURCES)[number];
  versions: Partial<Record<(typeof VERSION_KEYS)[number], string>>;
  macos: string;
  arch: (typeof ERROR_ARCHES)[number];
  events: ErrorEvent[];
};

const has = (list: readonly string[], v: unknown): boolean => typeof v === "string" && list.includes(v);
const matches = (re: RegExp, v: unknown): boolean => typeof v === "string" && re.test(v);
const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

// Date.parse rolls February 30 over to March, so compare what comes back
function utc(v: unknown): boolean {
  const m = typeof v === "string" ? UTC.exec(v) : null;
  if (!m) return false;
  const t = Date.parse(`${m[1]}Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 19) === m[1];
}

function badEvent(v: unknown): string | null {
  if (!plain(v)) return "bad event";
  if (Object.keys(v).some((k) => !has(EVENT_KEYS, k))) return "unknown event field";
  if (!has(ERROR_COMPONENTS, v.component)) return "bad component";
  if (!matches(CODE, v.code)) return "bad code";
  // characters, not UTF-16 units
  if (typeof v.message !== "string" || [...v.message].length > MAX_MESSAGE) return "bad message";
  if (!Number.isInteger(v.count) || (v.count as number) < 1 || (v.count as number) > MAX_COUNT) return "bad count";
  if (!utc(v.first)) return "bad first";
  if (!utc(v.last)) return "bad last";
  return null;
}

// a report with its messages cleaned, or the reason it is refused. The reason
// never repeats anything from the input
export function validateErrors(v: unknown): ErrorReport | string {
  if (!plain(v)) return "not an object";
  if (Object.keys(v).some((k) => !has(REPORT_KEYS, k))) return "unknown field";
  if (v.schema !== 1) return "bad schema";
  if ("install_id" in v && !matches(UUID4, v.install_id)) return "bad install_id";
  if (!has(ERROR_SOURCES, v.source)) return "bad source";
  if (!plain(v.versions)) return "bad versions";
  for (const [name, ver] of Object.entries(v.versions)) {
    if (!has(VERSION_KEYS, name)) return "unknown version";
    if (!matches(VERSION, ver)) return "bad version";
  }
  if (!matches(MACOS, v.macos)) return "bad macos";
  if (!has(ERROR_ARCHES, v.arch)) return "bad arch";
  if (!Array.isArray(v.events) || v.events.length < 1 || v.events.length > MAX_EVENTS) return "bad events";
  for (const e of v.events) {
    const bad = badEvent(e);
    if (bad) return bad;
  }
  const report = v as ErrorReport;
  return { ...report, events: report.events.map((e) => ({ ...e, message: clean(e.message) })) };
}

// the raw request body: refused when over MAX_ERRORS_BODY bytes or not JSON
export function validateErrorsBody(raw: string): ErrorReport | string {
  if (new TextEncoder().encode(raw).length > MAX_ERRORS_BODY) return "body too large";
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "not json";
  }
  return validateErrors(v);
}

// a path in a home, temp or volume folder, to its end. Unquoted paths can hold
// spaces, so words that still look like a part of the path (a slash or a file
// extension in them) go too: rather too much than a file name
const PRIVATE_PATH =
  /(?:file:\/\/)?(?:(?:\/private)?\/(?:Users|home|Volumes|tmp|var\/(?:folders|root|tmp))(?=\/|\s|$)|(?<![\w~])~(?=\/)|\$\{?HOME\}?)(?:\/(?:\\.|[^\s"'`<>:;,()[\]{}])*)*(?:\s+(?:[^\s"'`<>:;,()[\]{}/]+\s+){0,5}?(?:[^\s"'`<>:;,()[\]{}]*\/[^\s"'`<>:;,()[\]{}]*|[^\s"'`<>:;,()[\]{}]+\.[A-Za-z][A-Za-z0-9]{0,7})(?=[\s"'`<>:;,()[\]{}]|$))*/gi;
// inside quotes the closing quote ends the path
const QUOTED_PATH = /(["'`])(?:file:\/\/)?(?:(?:\/private)?\/(?:Users|home|Volumes|tmp|var\/(?:folders|root|tmp))|~|\$\{?HOME\}?)\/.*?(?:\1|$)/gi;

const SECRET_NAME = "[\\w-]*(?:api[_-]?key|token|secret|passw(?:or)?d|authorization|cookie|credential|session)[\\w-]*";

function longSecret(run: string): string {
  const digit = /\d/.test(run);
  const lower = /[a-z]/.test(run);
  const upper = /[A-Z]/.test(run);
  return digit || (run.length >= 32 && lower && upper) ? "<secret>" : run;
}

function ipv6(run: string): string {
  if (!/[0-9a-f]/i.test(run) || run === "::1") return run;
  const groups = run.split(":");
  // a time of day has two colons and no empty group
  return run.includes("::") || groups.length >= 6 ? "<ip>" : run;
}

// takes out what must not be stored: emails, tokens and long secrets, private
// paths, IP addresses, GitHub Enterprise tenants and Mac names. Loopback
// addresses stay, they point at nobody
export function clean(message: string): string {
  const out = message
    // control and invisible characters could split a secret in two
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g, "")
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .replace(/(\w:\/\/)[^\s/@]+@/g, "$1<secret>@")
    .replace(/(\w:\/\/[^\s?#"']+)[?#][^\s"']+/g, "$1?<query>")
    .replace(QUOTED_PATH, "$1<path>$1")
    .replace(PRIVATE_PATH, "<path>")
    .replace(/[\p{L}\p{N}._%+-]+(?:@|%40)[\p{L}\p{N}][\p{L}\p{N}.-]*/gu, "<email>")
    .replace(/[\w-]+(?:\.[\w-]+)*\.ghe\.com/gi, "<tenant>.ghe.com")
    .replace(/\beyJ[\w-]+(?:\.[\w-]*)*/g, "<secret>")
    .replace(/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, "$1 <secret>")
    .replace(/\b(?:(?:sk|pk|rk)[-_]|gh[opusr]_|github_pat_|glpat-|xox[a-z]-|AIza|ya29\.|AKIA|ASIA|GOCSPX-|hv[sb]\.|npm_)[\w.-]{6,}/g, "<secret>")
    // name=value and "name":"value" always, name: value when the value looks like one
    .replace(new RegExp(`(${SECRET_NAME}["']?\\s*=\\s*["']?|${SECRET_NAME}["']\\s*:\\s*["']?)[^\\s"',;&<]+`, "gi"), "$1<secret>")
    .replace(new RegExp(`(${SECRET_NAME}:\\s*)(?=[^\\s"',;&]*\\d)[^\\s"',;&<]{6,}`, "gi"), "$1<secret>")
    .replace(/(passw(?:or)?d:\s*)[^\s"',;&<]+/gi, "$1<secret>")
    .replace(/[A-Za-z0-9_+=-]{20,}/g, longSecret)
    // base64 with slashes: only when it mixes cases and digits, a route does not
    .replace(/[A-Za-z0-9+/=_-]{32,}/g, (s) => (/\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s) ? "<secret>" : s))
    .replace(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.]*\d)/g, (ip) => (/^127\.|^0\.0\.0\.0$/.test(ip) ? ip : "<ip>"))
    .replace(/(?<![\w:])[0-9a-f:]*:[0-9a-f]*:[0-9a-f:]*(?:%\w+)?(?![\w:])/gi, ipv6)
    .replace(/\b[\w-]+\.local\b(?!\/)/gi, "<host>");
  return [...out].slice(0, MAX_MESSAGE).join("").trim();
}
