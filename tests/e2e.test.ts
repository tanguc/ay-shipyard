// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project
// opt-in: AY_SHIPYARD_E2E=1 bun test tests/e2e.test.ts
// builds the real ay-gateway, ay-bulkhead and ay from local checkouts into a temp
// HOME, runs the real gateway without launchd, then uninstalls
import { afterAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { alive, diffSnapshots, Sandbox, sh, STUBS } from "./helpers";

setDefaultTimeout(900_000);

const on = process.env.AY_SHIPYARD_E2E === "1";
// checkouts next to this repo unless told otherwise
const parent = resolve(process.env.AY_SHIPYARD_SRC_DIR ?? join(import.meta.dir, "../.."));
const boxes: Sandbox[] = [];

afterAll(() => {
  while (boxes.length) boxes.pop()!.cleanup();
});

function goEnv(): Record<string, string> {
  const go = Bun.which("go") ?? "/opt/homebrew/bin/go";
  const out: Record<string, string> = {};
  for (const k of ["GOCACHE", "GOMODCACHE", "GOPATH"]) out[k] = sh([go, "env", k]).trim();
  // offline: everything must come from the module cache
  return { ...out, GOPROXY: "off", GOTOOLCHAIN: "local", GONOSUMDB: "*", GOSUMDB: "off" };
}

describe.if(on)("end to end with real builds", () => {
  test("build, run the real gateway, check /v1/models, stop, uninstall", async () => {
    const sb = new Sandbox();
    boxes.push(sb);
    for (const d of ["ay-gateway", "ay-bulkhead", "ay"]) expect(existsSync(join(parent, d, "go.mod"))).toBe(true);

    // the stub go is replaced by the real toolchain; every other stub stays
    const bin = join(sb.root, "realgo");
    mkdirSync(bin);
    symlinkSync(Bun.which("go") ?? "/opt/homebrew/bin/go", join(bin, "go"));
    const path = sb.pathWithout("go").replace(/^([^:]+):/, `$1:${bin}:`);
    const env = { PATH: path, ...goEnv() };
    const before = sb.snapshot();

    const r = sb.run(
      ["install", "--yes", "--no-service", "--source", "build", "--src-dir", parent, "--components", "gateway,bulkhead,ay", "--port", String(sb.port)],
      env,
    );
    if (r.code !== 0) console.error(r.all);
    expect(r.code).toBe(0);
    expect(sb.callsOf("launchctl").filter((l) => /bootstrap|kickstart/.test(l))).toEqual([]);
    const key = sb.clientKey();
    const gw = sb.h(".local/bin/ay-gateway");
    expect(Bun.spawnSync(["/usr/bin/codesign", "-v", gw]).exitCode).toBe(0);
    expect(Bun.spawnSync(["/usr/bin/codesign", "-v", sb.h(".local/share/ay-gateway/plugins/darwin/arm64/account-scope.dylib")]).exitCode).toBe(0);

    // no outbound traffic except to localhost while the real gateway runs
    const profile = '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))(allow network-outbound (remote unix-socket))';
    const proc = Bun.spawn(["/usr/bin/sandbox-exec", "-p", profile, gw, "-config", sb.h(".config/ay-gateway/config.yaml"), "-local-model"], {
      cwd: sb.h("Library/Logs/ay-gateway"),
      env: { HOME: sb.home, PATH: "/usr/bin:/bin" },
      stdout: "ignore",
      stderr: "ignore",
    });
    try {
      let code = 0;
      for (let i = 0; i < 120 && code !== 200; i++) {
        await Bun.sleep(250);
        code = await sb.models(key);
      }
      expect(code).toBe(200);
      expect(await sb.models(null)).toBe(401);
      // the real ay accepts the starter config and reads the key from the gateway config
      const ay = Bun.spawnSync([sb.h(".local/bin/ay"), "list"], { env: { HOME: sb.home, PATH: "/usr/bin:/bin" } });
      expect(ay.stdout.toString()).toMatch(/^claude\b/m);
    } finally {
      proc.kill("SIGTERM");
      await proc.exited;
    }
    expect(alive(proc.pid)).toBe(false);
    expect(Bun.spawnSync(["/usr/bin/pgrep", "-f", gw]).exitCode).toBe(1);

    // the gateway did not rewrite the config it was given
    const d = sb.run(["doctor"]);
    expect(d.out).not.toContain(`changed since install: ${sb.h(".config/ay-gateway/config.yaml")}`);

    const u = sb.run(["uninstall", "--yes", "--purge"], env);
    expect(u.code).toBe(0);
    // go itself keeps local telemetry counters under the build user's HOME
    const goOwn = ["Library", "Library/Application Support", "Library/Application Support/go"];
    const left = diffSnapshots(before, sb.snapshot()).filter((d) => {
      const p = d.split(": ")[0];
      return !goOwn.includes(p) && !p.startsWith("Library/Application Support/go/telemetry");
    });
    expect(left).toEqual([]);
    expect(Bun.spawnSync(["/usr/bin/find", sb.home, "-name", "*ay*"]).stdout.toString()).toBe("");
  });
});

test.if(!on)("end to end skipped (set AY_SHIPYARD_E2E=1)", () => {});
