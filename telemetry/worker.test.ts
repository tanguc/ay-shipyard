// the telemetry Worker, run in-process with fake bindings; pure TypeScript, so
// CI runs it on Linux with the cascade tests
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { KEYS, MAX_BODY, STEPS, validate } from "./src/schema";
import worker, { dataPoint, PATH, type Env } from "./src/worker";

type Point = { indexes?: string[]; blobs?: string[]; doubles?: number[] };

function env(opts: { limited?: boolean; noDataset?: boolean } = {}) {
  const points: Point[] = [];
  const keys: string[] = [];
  const e: Env = {
    EVENTS: opts.noDataset ? undefined : { writeDataPoint: (p) => void points.push(p) },
    LIMITER: {
      limit: async ({ key }) => {
        keys.push(key);
        return { success: !opts.limited };
      },
    },
  };
  return { e, points, keys };
}

const good = () => ({
  installer: "0.4.0",
  command: "install",
  components: { gateway: "0.2.1", bulkhead: "0.1.1", aybar: "0.1.0" },
  macos: "15.2",
  arch: "aarch64",
  result: "ok",
  failed_step: "",
  duration: "30-60s",
});

const URL_ = `https://telemetry.example.invalid${PATH}`;

function post(body: unknown, headers: Record<string, string> = {}, url = URL_): Request {
  const text = typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body);
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: text });
}

describe("telemetry worker", () => {
  test("stores one data point for a valid event and answers 204 with no body", async () => {
    const { e, points } = env();
    const r = await worker.fetch(post(good()), e);
    expect(r.status).toBe(204);
    expect(await r.text()).toBe("");
    expect(points).toEqual([
      {
        indexes: ["install"],
        blobs: ["0.4.0", "install", "ok", "", "30-60s", "15.2", "aarch64", "gateway,bulkhead,aybar", "0.2.1", "0.1.1", "", "", "0.1.0"],
        doubles: [1],
      },
    ]);
  });

  test("keeps nothing from the request but the body: no IP, no headers", async () => {
    const { e, points, keys } = env();
    const ip = "203.0.113.77";
    const r = await worker.fetch(
      post(good(), {
        "CF-Connecting-IP": ip,
        "X-Forwarded-For": ip,
        "User-Agent": "curl/8.7.1 planted-agent",
        "CF-IPCountry": "ZZ",
        Cookie: "planted-cookie=1",
      }),
      e,
    );
    expect(r.status).toBe(204);
    const stored = JSON.stringify(points) + JSON.stringify(keys);
    for (const s of [ip, "planted", "ZZ", "curl"]) expect(stored).not.toContain(s);
    expect(keys).toEqual(["install"]);
  });

  test("a failed run carries its step", async () => {
    const { e, points } = env();
    const r = await worker.fetch(post({ ...good(), result: "failed", failed_step: "fetch-gateway", components: {} }), e);
    expect(r.status).toBe(204);
    expect(points[0].blobs!.slice(2, 4)).toEqual(["failed", "fetch-gateway"]);
    expect(points[0].blobs![7]).toBe("");
  });

  test("GET, HEAD and other methods get 405 on the endpoint and 404 elsewhere", async () => {
    const { e, points } = env();
    for (const m of ["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]) {
      const r = await worker.fetch(new Request(URL_, { method: m }), e);
      expect(`${m} ${r.status}`).toBe(`${m} 405`);
      expect(r.headers.get("allow")).toBe("POST");
    }
    for (const p of ["/", "/stats", "/v1/install/", "/v1/installs", "/v2/install"]) {
      expect((await worker.fetch(new Request(`https://telemetry.example.invalid${p}`), e)).status).toBe(404);
      expect((await worker.fetch(post(good(), {}, `https://telemetry.example.invalid${p}`), e)).status).toBe(404);
    }
    expect(points).toEqual([]);
  });

  test("refuses a body that isn't JSON", async () => {
    const { e, points } = env();
    expect((await worker.fetch(post(good(), { "Content-Type": "text/plain" }), e)).status).toBe(415);
    expect((await worker.fetch(post("{not json"), e)).status).toBe(400);
    expect((await worker.fetch(post(""), e)).status).toBe(400);
    expect((await worker.fetch(post(new Uint8Array([0xff, 0xfe, 0x7b])), e)).status).toBe(400);
    expect(points).toEqual([]);
  });

  test("refuses a body over the size cap, declared or not", async () => {
    const { e, points } = env();
    const big = JSON.stringify({ ...good(), pad: "x".repeat(MAX_BODY) });
    expect((await worker.fetch(post(big, { "Content-Length": String(big.length) }), e)).status).toBe(413);
    // a streamed body with no length
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    const r = await worker.fetch(new Request(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: stream }), e);
    expect(r.status).toBe(413);
    expect(points).toEqual([]);
  });

  test("answers 429 when the location's budget is spent", async () => {
    const { e, points } = env({ limited: true });
    expect((await worker.fetch(post(good()), e)).status).toBe(429);
    expect(points).toEqual([]);
  });

  test("answers 503 without a dataset binding", async () => {
    const { e } = env({ noDataset: true });
    expect((await worker.fetch(post(good()), e)).status).toBe(503);
  });

  test("works without a rate limit binding", async () => {
    const points: Point[] = [];
    const r = await worker.fetch(post(good()), { EVENTS: { writeDataPoint: (p) => void points.push(p) } });
    expect(r.status).toBe(204);
    expect(points.length).toBe(1);
  });
});

describe("payload schema", () => {
  const refused = (v: unknown) => typeof validate(v) === "string";

  test("accepts the documented shape", () => {
    expect(validate(good())).toEqual(good() as never);
    expect(refused({ ...good(), installer: "dev", command: "doctor", components: {} })).toBe(false);
    expect(refused({ ...good(), command: "upgrade", macos: "26.0.1", arch: "amd64", duration: "10m+" })).toBe(false);
    expect(refused({ ...good(), components: { ay: "other" }, macos: "other", arch: "other" })).toBe(false);
  });

  test("refuses unknown fields, wherever they are", () => {
    expect(refused({ ...good(), id: "abc" })).toBe(true);
    expect(refused({ ...good(), hostname: "mac" })).toBe(true);
    expect(refused({ ...good(), components: { gateway: "0.2.1", other: "1.0.0" } })).toBe(true);
    expect(refused({ ...good(), components: { gateway: { version: "0.2.1" } } })).toBe(true);
    expect(refused({ ...good(), __proto__: { x: 1 } })).toBe(true);
  });

  test("refuses a missing field", () => {
    for (const k of KEYS) {
      const v: Record<string, unknown> = good();
      delete v[k];
      expect(`${k} ${refused(v)}`).toBe(`${k} true`);
    }
  });

  test("refuses free text in every field", () => {
    const path = "/tmp/home/someone";
    for (const [k, bad] of [
      ["installer", path],
      ["installer", "0.4.0-rc1"],
      ["command", "status"],
      ["components", { gateway: path }],
      ["components", { gateway: "0.2.1-3-gabc1234" }],
      ["components", ["gateway"]],
      ["macos", "15.2 (24C101)"],
      ["arch", "arm64"],
      ["result", "error"],
      ["duration", "42"],
      ["installer", 4],
    ] as const) {
      expect(`${k} ${JSON.stringify(bad)} ${refused({ ...good(), [k]: bad })}`).toBe(`${k} ${JSON.stringify(bad)} true`);
    }
  });

  test("failed_step is empty on ok and a known step on failure", () => {
    expect(refused({ ...good(), failed_step: "preflight" })).toBe(true);
    expect(refused({ ...good(), result: "failed", failed_step: "" })).toBe(true);
    expect(refused({ ...good(), result: "failed", failed_step: "remove /tmp/x" })).toBe(true);
    for (const s of STEPS) expect(refused({ ...good(), result: "failed", failed_step: s })).toBe(false);
  });

  test("refuses non-objects", () => {
    for (const v of [null, [], "x", 1, true]) expect(refused(v)).toBe(true);
  });

  test("dataPoint lists components in a fixed order", () => {
    const p = dataPoint({ ...(good() as never), components: { aybar: "0.1.0", gateway: "0.2.1" } });
    expect(p.blobs[7]).toBe("gateway,aybar");
  });
});

describe("build", () => {
  test("bundles to one ES module with a default fetch handler", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ays-tel-"));
    try {
      const r = await Bun.build({ entrypoints: [resolve(import.meta.dir, "src/worker.ts")], outdir: dir, target: "browser", format: "esm" });
      expect(r.success).toBe(true);
      expect(r.outputs.length).toBe(1);
      const mod = await import(r.outputs[0].path);
      const points: Point[] = [];
      const res = await mod.default.fetch(post(good()), { EVENTS: { writeDataPoint: (p: Point) => points.push(p) } });
      expect(res.status).toBe(204);
      expect(points.length).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
