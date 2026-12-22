// ay-shipyard install telemetry: takes one anonymous event per installer run
// and writes it to Workers Analytics Engine. Nothing from the request other
// than the JSON body is read or kept: no IP, no headers, no cf object.
import { COMPONENTS, MAX_BODY, validate, type Event } from "./schema";

export const PATH = "/v1/install";

// the parts of the Workers runtime this uses, so no type package is needed
export interface AnalyticsEngineDataset {
  writeDataPoint(p: { indexes?: string[]; blobs?: string[]; doubles?: number[] }): void;
}
export interface RateLimit {
  limit(o: { key: string }): Promise<{ success: boolean }>;
}
export type Env = { EVENTS?: AnalyticsEngineDataset; LIMITER?: RateLimit };

const empty = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers });

// at most max bytes of the body, or null when it is longer
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

// blob order is the query contract: blob1 installer, blob2 command, blob3 result,
// blob4 failed_step, blob5 duration, blob6 macos, blob7 arch, blob8 component
// list, blob9-13 versions of gateway, bulkhead, logbook, ay, aybar ("" when absent)
export function dataPoint(e: Event) {
  const names = COMPONENTS.filter((c) => c in e.components);
  return {
    indexes: [e.command],
    blobs: [
      e.installer,
      e.command,
      e.result,
      e.failed_step,
      e.duration,
      e.macos,
      e.arch,
      names.join(","),
      ...COMPONENTS.map((c) => e.components[c] ?? ""),
    ],
    doubles: [1],
  };
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (url.pathname !== PATH) return empty(404);
  if (req.method !== "POST") return empty(405, { Allow: "POST" });

  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return empty(415);
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY) return empty(413);

  // a constant key: one budget per Cloudflare location, no client address involved
  if (env.LIMITER && !(await env.LIMITER.limit({ key: "install" })).success) return empty(429);

  const body = await readCapped(req, MAX_BODY);
  if (body === null) return empty(413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return empty(400);
  }
  const e = validate(parsed);
  if (typeof e === "string") return empty(400);

  if (!env.EVENTS) return empty(503);
  env.EVENTS.writeDataPoint(dataPoint(e));
  return empty(204);
}

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env).catch(() => empty(500));
  },
};
