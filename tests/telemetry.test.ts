// install telemetry from the installer side. The curl stub keeps every posted
// body and then refuses the https URL, so no request leaves the machine and
// every run here also shows that a failed send leaves the exit code alone
import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DURATIONS, KEYS, STEPS, validate } from "../telemetry/src/schema";
import { INSTALL, Releases, Sandbox, type Shas, writeStackManifest } from "./helpers";

setDefaultTimeout(120_000);

const URL_ = "https://telemetry.invalid/v1/install";
const PLANTED = { USER: "planted-user-4f1c", LOGNAME: "planted-user-4f1c", HOSTNAME: "planted-host-4f1c" };
const PLATFORM = { STUB_ARCH: "arm64", STUB_MACOS: "15.2" };

let rel: Releases;
let gw: Shas;
let bh: Shas;
const boxes: Sandbox[] = [];

beforeAll(() => {
  rel = new Releases();
  gw = rel.make("0.2.0");
  bh = rel.component("bulkhead", "0.1.0", { gateway: "0.2.0" });
});
afterAll(() => rel.cleanup());
afterEach(() => {
  while (boxes.length) boxes.pop()!.cleanup();
});

function box(): Sandbox {
  const sb = new Sandbox();
  Object.assign(sb.env, PLANTED, PLATFORM);
  boxes.push(sb);
  return sb;
}

function manifest(sb: Sandbox, url = URL_, opts: { badGateway?: boolean } = {}): string {
  const shas = opts.badGateway ? { aarch64: "0".repeat(64), amd64: "0".repeat(64) } : gw;
  return writeStackManifest(
    join(sb.root, "m.txt"),
    { gateway: { version: "0.2.0", shas }, bulkhead: { version: "0.1.0", shas: bh, gateway: "0.2.0" } },
    `telemetry.url=${url}\n`,
  );
}

function install(sb: Sandbox, mf: string, ...more: string[]): string[] {
  return ["install", "--yes", "--no-service", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), ...more];
}

// the bodies the stub received; the send runs in the background, so wait for it
async function posts(sb: Sandbox, want = 1): Promise<string[]> {
  const read = () =>
    readdirSync(sb.state)
      .filter((f) => /^post\.\d+$/.test(f))
      .sort()
      .map((f) => readFileSync(join(sb.state, f), "utf8"));
  for (let i = 0; i < 100 && read().length < want; i++) await Bun.sleep(50);
  return read();
}

// long enough for a background send that should not happen to show up
async function nothingSent(sb: Sandbox) {
  await Bun.sleep(1500);
  expect(readdirSync(sb.state).filter((f) => f.startsWith("post."))).toEqual([]);
  expect(sb.callsOf("curl").filter((l) => l.includes("telemetry.invalid"))).toEqual([]);
}

function parse(body: string): Record<string, unknown> {
  const v = JSON.parse(body);
  expect(Object.keys(v)).toEqual([...KEYS]);
  expect(typeof validate(v)).toBe("object");
  return v;
}

function noLeak(sb: Sandbox, body: string) {
  expect(body).not.toContain("/");
  for (const s of [sb.root, sb.home, PLANTED.USER, PLANTED.HOSTNAME, "planted", String(sb.port), process.env.USER ?? "tester"]) {
    expect(body).not.toContain(s);
  }
}

describe("telemetry payload", () => {
  test("an install sends exactly the documented fields and nothing about the machine or user", async () => {
    const sb = box();
    const r = sb.run(install(sb, manifest(sb)));
    expect(r.code).toBe(0);
    const [body, ...more] = await posts(sb);
    expect(more).toEqual([]);
    noLeak(sb, body);
    const { duration, ...rest } = parse(body);
    expect(rest).toEqual({
      installer: "dev",
      command: "install",
      components: { gateway: "0.2.0", bulkhead: "0.1.0" },
      macos: "15.2",
      arch: "aarch64",
      result: "ok",
      failed_step: "",
    });
    expect(DURATIONS as readonly unknown[]).toContain(duration);
    const call = sb.callsOf("curl").find((l) => l.includes(URL_))!;
    expect(call).toContain("--max-time 3");
    expect(call).toContain("--data-binary @-");
    expect(call.startsWith("curl\t-q ")).toBe(true);
  });

  test("a second install is an upgrade", async () => {
    const sb = box();
    const mf = manifest(sb);
    expect(sb.run(install(sb, mf)).code).toBe(0);
    expect(sb.run(install(sb, mf)).code).toBe(0);
    const [, second] = await posts(sb, 2);
    expect(parse(second)).toMatchObject({ command: "upgrade", result: "ok", components: { gateway: "0.2.0", bulkhead: "0.1.0" } });
  });

  test("uninstall and doctor report the components installed before the run", async () => {
    const sb = box();
    expect(sb.run(install(sb, manifest(sb), "--components", "gateway")).code).toBe(0);
    const mf = manifest(sb);
    // --no-service: nothing answers on the port, so doctor fails, and the event says so
    expect(sb.run(["doctor", "--manifest", mf]).code).toBe(1);
    expect(sb.run(["uninstall", "--yes", "--manifest", mf]).code).toBe(0);
    const [, d, u] = await posts(sb, 3);
    noLeak(sb, d);
    noLeak(sb, u);
    expect(parse(d)).toMatchObject({ command: "doctor", components: { gateway: "0.2.0" }, result: "failed", failed_step: "doctor" });
    expect(parse(u)).toMatchObject({ command: "uninstall", components: { gateway: "0.2.0" }, result: "ok", failed_step: "" });
  });

  test("a failed install names the step and keeps its exit code", async () => {
    const sb = box();
    const off = sb.run(install(sb, manifest(sb, URL_, { badGateway: true })), { AY_TELEMETRY: "0" });
    const on = sb.run(install(sb, manifest(sb, URL_, { badGateway: true })));
    expect(on.code).toBe(off.code);
    expect(on.code).not.toBe(0);
    const [body] = await posts(sb);
    noLeak(sb, body);
    expect(parse(body)).toMatchObject({ command: "install", result: "failed", failed_step: "fetch-gateway" });
  });

  test("a preflight refusal is reported as failed at preflight", async () => {
    const sb = box();
    const r = sb.run(install(sb, manifest(sb)), { STUB_MACOS: "11.0" });
    expect(r.code).toBe(3);
    expect(parse((await posts(sb))[0])).toMatchObject({ result: "failed", failed_step: "preflight", macos: "11.0" });
  });

  test("an odd macOS version or CPU becomes other", async () => {
    const sb = box();
    const r = sb.run(install(sb, manifest(sb)), { STUB_MACOS: "15.2 planted-build" });
    expect(r.code).toBe(0);
    const [body] = await posts(sb);
    noLeak(sb, body);
    expect(parse(body)).toMatchObject({ macos: "other" });
  });
});

describe("telemetry opt-out", () => {
  const cases: [string, string[], Record<string, string>][] = [
    ["--no-telemetry", ["--no-telemetry"], {}],
    ["AY_TELEMETRY=0", [], { AY_TELEMETRY: "0" }],
    ["AY_TELEMETRY=false", [], { AY_TELEMETRY: "false" }],
    ["DO_NOT_TRACK=1", [], { DO_NOT_TRACK: "1" }],
    ["DO_NOT_TRACK=true", [], { DO_NOT_TRACK: "true" }],
    ["--dry-run", ["--dry-run"], {}],
  ];
  for (const [name, args, env] of cases) {
    test(`${name} sends nothing and prints no notice`, async () => {
      const sb = box();
      const r = sb.run(install(sb, manifest(sb), ...args), env);
      expect(r.code).toBe(0);
      expect(r.all).not.toContain("anonymous install stats");
      await nothingSent(sb);
    });
  }

  test("an empty telemetry.url, as shipped until the endpoint exists, sends nothing", async () => {
    const sb = box();
    const r = sb.run(install(sb, manifest(sb, "")));
    expect(r.code).toBe(0);
    expect(r.all).not.toContain("anonymous install stats");
    await nothingSent(sb);
  });

  test("a URL that isn't https sends nothing", async () => {
    const sb = box();
    expect(sb.run(install(sb, manifest(sb, "http://telemetry.invalid/v1/install"))).code).toBe(0);
    await nothingSent(sb);
  });

  test("status sends nothing", async () => {
    const sb = box();
    expect(sb.run(["status", "--manifest", manifest(sb)]).code).toBe(0);
    await nothingSent(sb);
  });

  test("a usage error sends nothing", async () => {
    const sb = box();
    expect(sb.run(install(sb, manifest(sb), "--components", "nope")).code).toBe(2);
    await nothingSent(sb);
  });
});

describe("telemetry notice and send", () => {
  test("the notice comes first and says how to turn it off", () => {
    const sb = box();
    const r = sb.run(install(sb, manifest(sb)));
    expect(r.code).toBe(0);
    const lines = r.err.split("\n");
    expect(lines[0]).toContain("anonymous install stats");
    expect(lines[1]).toContain("--no-telemetry");
    expect(lines[1]).toContain("AY_TELEMETRY=0");
  });

  test("a request that hangs neither delays the run nor changes its exit code", async () => {
    const sb = box();
    const t0 = Date.now();
    const r = sb.run(install(sb, manifest(sb)), { STUB_CURL_SLEEP: "8" });
    const took = Date.now() - t0;
    expect(r.code).toBe(0);
    expect(took).toBeLessThan(7000);
    expect((await posts(sb)).length).toBe(1);
  });

  test("every step name in install.sh maps to a step the Worker accepts", () => {
    const script = readFileSync(INSTALL, "utf8");
    const fn = (name: string) => script.match(new RegExp(`\\n${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`))![0];
    const names = new Set<string>();
    for (const m of script.matchAll(/^\s*step "([^"]+)"/gm)) names.add(m[1]);
    for (const m of script.matchAll(/\bSTEP="([^"]+)"/g)) names.add(m[1]);
    names.add("start");
    // stand-ins for the label and path some step names carry
    const concrete = [...names].map((n) => n.replace("$label", "com.example.ay-gateway").replace("$path", "/tmp/planted path/x"));
    const out = Bun.spawnSync([
      "/bin/bash",
      "-c",
      `ALL_COMPONENTS=gateway,bulkhead,logbook,aybar,ay\n${fn("contains_word")}${fn("telemetry_step")}for STEP in "$@"; do telemetry_step; done`,
      "x",
      ...concrete,
    ]);
    const mapped = out.stdout.toString().trim().split("\n");
    expect(mapped.length).toBe(concrete.length);
    for (const [i, m] of mapped.entries()) expect(`${concrete[i]} -> ${(STEPS as readonly string[]).includes(m)}`).toBe(`${concrete[i]} -> true`);
    expect(mapped).not.toContain("other");
  });
});

describe("telemetry docs", () => {
  const readme = readFileSync(join(INSTALL, "../README.md"), "utf8");
  const section = readme.slice(readme.indexOf("## Telemetry"), readme.indexOf("## Side effects"));

  test("the README lists every field, and only those", () => {
    const rows = [...section.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1]);
    expect(rows).toEqual([...KEYS]);
  });

  test("the README example is a payload the Worker accepts", () => {
    const ex = section.match(/```json\n(.*)\n```/)![1];
    expect(typeof validate(JSON.parse(ex))).toBe("object");
  });
});
