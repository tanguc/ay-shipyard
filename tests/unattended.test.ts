// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project
// install --unattended, which ay runs to update itself: what it updates and when
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { diffSnapshots, running } from "./helpers";
import { auto, box, DIR, install, installLog, manifest, NEW, OLD, rel, request, setup, versions } from "./unattended";

setDefaultTimeout(120_000);
setup();

describe("what it updates", () => {
  test("everything that is installed and older, with the gateway restarted once", async () => {
    const sb = box();
    install(sb, { ...OLD, aybar: "0.5.0" });
    const key = sb.clientKey();
    running(sb, [process.pid, join(sb.apps, "ay-bar.app/Contents/MacOS/ay-bar")]);
    // quitting the app must not end the test
    writeFileSync(join(sb.state, "ps.out"), "");
    sb.clearCalls();
    const before = Math.floor(Date.now() / 1000);
    const r = auto(sb, { ...NEW, aybar: "0.6.0" }, { env: { FAKE_AY_LINKS: "acme" } });
    expect(r.result).toMatchObject({ status: "updated", updated: "gateway 0.2.0 0.3.0,bulkhead 0.2.0 0.3.0,ay 0.11.0 0.12.0,ay-bar 0.5.0 0.6.0", waiting: "", reason: "" });
    expect(r.code).toBe(0);
    expect(Number(r.result.at)).toBeGreaterThanOrEqual(before);
    expect(versions(sb)).toMatchObject({ ...NEW, aybar: "0.6.0" });
    expect(await sb.modelsOwner(key)).toBe("fake-0.3.0");
    expect(readlinkSync(sb.h(".local/bin/ay-acme"))).toBe("ay");
    expect(sb.callsOf("launchctl").filter((l) => /kickstart|bootstrap|bootout/.test(l)).length).toBe(1);
    // it was not running, so it stays closed
    expect(sb.callsOf("open")).toEqual([]);
    expect(sb.callsOf("sudo")).toEqual([]);
    expect(sb.exists(`${DIR}/auto-undo`)).toBe(false);
    expect(sb.exists(`${DIR}/auto-undo.done`)).toBe(false);
    expect(sb.exists(`${DIR}/auto-skip`)).toBe(false);
    expect(installLog(sb)).toContain("updated ay 0.11.0 0.12.0");
  });

  test("nothing when all is current, and an older manifest changes nothing", () => {
    const sb = box();
    install(sb, NEW);
    for (const v of [NEW, OLD]) {
      const before = sb.snapshot(sb.h(".local/bin"));
      const r = auto(sb, v);
      expect(r.code).toBe(0);
      expect(r.result).toMatchObject({ status: "nothing", updated: "", waiting: "", reason: "" });
      expect(diffSnapshots(before, sb.snapshot(sb.h(".local/bin")))).toEqual([]);
      expect(versions(sb)).toMatchObject(NEW);
    }
  });

  test("never a part that is not installed or was built from a checkout, and no home without an install", () => {
    const empty = box();
    expect(auto(empty, NEW).code).toBe(0);
    expect(empty.exists(".local")).toBe(false);

    const sb = box();
    install(sb, { gateway: "0.2.0", ay: "0.11.0" });
    const state = sb.h(`${DIR}/state`);
    writeFileSync(state, readFileSync(state, "utf8").replace("\nay.source=release", "\nay.source=build"));
    const r = auto(sb, NEW, { args: ["--components", "gateway,bulkhead,ay"] });
    expect(r.result).toMatchObject({ status: "updated", updated: "gateway 0.2.0 0.3.0" });
    expect(versions(sb)).toMatchObject({ gateway: "0.3.0", ay: "0.11.0" });
    expect(versions(sb).bulkhead).toBeUndefined();
  });

  test("refuses what needs a person", () => {
    const sb = box();
    for (const f of ["--use-sudo", "--force", "--adopt", "--replace-old", "--dry-run"]) {
      const r = sb.run(["install", "--unattended", f]);
      expect([f, r.code]).toEqual([f, 2]);
      expect(r.err).toContain("--unattended");
    }
    expect(sb.run(["uninstall", "--unattended", "--purge"]).code).toBe(2);
    expect(sb.exists(".local")).toBe(false);
  });
});

describe("a gateway in use", () => {
  test("a request in the last 10 minutes keeps it, ay updates all the same", () => {
    const sb = box();
    install(sb, { ...OLD, aybar: "0.5.0" });
    request(sb, 5);
    request(sb, 1, 'GET     "/v1/models"');
    const pid = sb.pids()[0];
    let r = auto(sb, { ...NEW, aybar: "0.6.0" });
    expect(r.result).toMatchObject({ status: "updated", updated: "ay 0.11.0 0.12.0", waiting: "gateway,bulkhead,ay-bar", reason: "in-use" });
    expect(r.code).toBe(0);
    expect(sb.pids()).toEqual([pid]);
    r = auto(sb, NEW);
    expect(r.result).toMatchObject({ status: "busy", updated: "", waiting: "gateway,bulkhead", reason: "in-use" });
    expect(r.code).toBe(75);
  });

  test("lists that tools fetch by themselves do not count", () => {
    const sb = box();
    install(sb, OLD);
    request(sb, 11);
    request(sb, 1, 'GET     "/v1/models?limit=1000"');
    request(sb, 1, 'GET     "/v1/claude/usage"');
    request(sb, 1, 'GET     "/v0/management/auth-files"');
    expect(auto(sb, NEW).result).toMatchObject({ status: "updated", waiting: "" });
  });

  test("an ay that needs the newer gateway waits with it", () => {
    const sb = box();
    install(sb, OLD);
    request(sb, 5);
    const r = auto(sb, NEW, { manifest: "\nay.min_gateway=0.3.0\n" });
    expect(r.result).toMatchObject({ status: "busy", waiting: "gateway,bulkhead,ay", reason: "in-use" });
    expect(r.code).toBe(75);
    expect(versions(sb)).toMatchObject(OLD);
  });

  test("an open connection counts only while something moves on it", async () => {
    const sb = box();
    install(sb, OLD);
    const client = `const s = require("net").connect(${sb.port}, "127.0.0.1", () => { s.write("GET /v1/models HTTP/1.1\\r\\nHost: x\\r\\n"); console.log("up"); });
      if (process.argv[1] === "talk") setInterval(() => s.write("X-A: b\\r\\n"), 200); else setInterval(() => {}, 1000);`;
    const open = async (mode: string) => {
      const p = Bun.spawn([process.execPath, "-e", client, mode], { stdout: "pipe" });
      await p.stdout.getReader().read();
      return p;
    };
    const talking = await open("talk");
    let r = auto(sb, NEW);
    talking.kill();
    expect(r.result).toMatchObject({ status: "updated", updated: "ay 0.11.0 0.12.0", reason: "in-use" });
    const quiet = await open("quiet");
    // an answer that takes long and says nothing for a while
    r = auto(sb, NEW, { env: { STUB_LSOF_CALLS_OUT: "1" } });
    expect(r.result).toMatchObject({ status: "busy", waiting: "gateway,bulkhead", reason: "in-use" });
    r = auto(sb, NEW);
    quiet.kill();
    expect(r.result).toMatchObject({ status: "updated", updated: "gateway 0.2.0 0.3.0,bulkhead 0.2.0 0.3.0", waiting: "" });
  });

  test("a connection to a provider does not count when no client is there, as with limits fetched every minute", () => {
    const sb = box();
    install(sb, OLD);
    expect(auto(sb, NEW, { env: { STUB_LSOF_CALLS_OUT: "1" } }).result).toMatchObject({ status: "updated", waiting: "", reason: "" });
  });

  test("one that nobody here can restart is left to ay upgrade", () => {
    const sb = box();
    install(sb, { gateway: "0.2.0" });
    sb.stub("launchctl", ["bootout", `gui/1/${sb.loadedJobs()[0]}`]);
    const r = auto(sb, { gateway: "0.3.0" });
    expect(r.result).toMatchObject({ status: "needs-user", waiting: "gateway", reason: "stopped" });
    expect(r.code).toBe(75);
  });
});

describe("what stands in the way", () => {
  test("an ay-bar in a folder you cannot write to never asks for you", () => {
    const sb = box();
    install(sb, { ay: "0.11.0", aybar: "0.5.0" });
    chmodSync(sb.apps, 0o555);
    let r = auto(sb, { ay: "0.12.0", aybar: "0.6.0" });
    expect(r.result).toMatchObject({ status: "updated", updated: "ay 0.11.0 0.12.0", waiting: "ay-bar", reason: "not-writable" });
    expect(r.code).toBe(0);
    r = auto(sb, { ay: "0.12.0", aybar: "0.6.0" });
    expect(r.result).toMatchObject({ status: "nothing", updated: "", waiting: "ay-bar", reason: "not-writable" });
    expect(r.code).toBe(0);
    expect(sb.exists("Applications")).toBe(false);
    expect(sb.callsOf("sudo")).toEqual([]);
  });

  test("ay-bar waits while its window is open, and opens again behind the others", async () => {
    const sb = box();
    install(sb, { ay: "0.11.0", aybar: "0.5.0" });
    const app = Bun.spawn(["/bin/sleep", "100"]);
    running(sb, [app.pid, join(sb.apps, "ay-bar.app/Contents/MacOS/ay-bar")]);
    let r = auto(sb, { ay: "0.11.0", aybar: "0.6.0" }, { env: { STUB_OSASCRIPT: "open" } });
    expect(r.result).toMatchObject({ status: "busy", waiting: "ay-bar", reason: "window-open" });
    expect(r.code).toBe(75);
    sb.clearCalls();
    r = auto(sb, { ay: "0.11.0", aybar: "0.6.0" }, { env: { STUB_OSASCRIPT: "closed" } });
    expect(r.result).toMatchObject({ status: "updated", updated: "ay-bar 0.5.0 0.6.0" });
    await app.exited;
    expect(sb.callsOf("open")).toEqual([`open\t-g ${join(sb.apps, "ay-bar.app")}`]);
  });

  test("a prefix that needs sudo is for ay upgrade, a file you changed for nobody", () => {
    const sb = box();
    const prefix = join(sb.root, "opt");
    mkdirSync(prefix);
    install(sb, { ay: "0.11.0" }, "--prefix", prefix);
    // without the prefix there is no ay to update, and none is added
    expect(auto(sb, { ay: "0.12.0" }).result.status).toBe("nothing");
    expect(sb.exists(".local/bin")).toBe(false);
    chmodSync(join(prefix, "bin"), 0o555);
    let r = auto(sb, { ay: "0.12.0" }, { args: ["--prefix", prefix] });
    expect(r.result).toMatchObject({ status: "needs-user", waiting: "ay", reason: "not-writable" });
    expect(r.code).toBe(75);
    chmodSync(join(prefix, "bin"), 0o755);
    appendFileSync(join(prefix, "bin/ay"), "x");
    r = auto(sb, { ay: "0.12.0" }, { args: ["--prefix", prefix] });
    expect(r.result).toMatchObject({ status: "nothing", waiting: "ay", reason: "changed-files" });
    expect(r.code).toBe(0);
  });

  test("a download that is cut off is busy, a wrong one failed, and both change nothing", () => {
    const sb = box();
    install(sb, OLD);
    const before = versions(sb);
    let r = auto(sb, NEW, { env: { STUB_CURL_FAIL_MATCH: "bulkhead_0.3.0" } });
    expect(r.result).toMatchObject({ status: "busy", updated: "", reason: "download" });
    expect(r.code).toBe(75);
    const mf = manifest(sb, { ay: "0.12.0" });
    writeFileSync(mf, readFileSync(mf, "utf8").replace(/^(ay\.sha256\.\w+=)./gm, "$1z"));
    r = { ...sb.run(["install", "--unattended", "--manifest", mf, "--release-base-url", rel.url()]), result: {} };
    expect(r.code).toBe(1);
    expect(sb.read(`${DIR}/auto-result`)).toMatch(/status=failed\n(.*\n)*reason=[a-z0-9][a-z0-9_-]{0,39}\n/);
    expect(versions(sb)).toEqual(before);
    expect(existsSync(sb.h(`${DIR}/auto-undo`))).toBe(false);
  });
});
