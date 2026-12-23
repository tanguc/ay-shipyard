import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { diffSnapshots, makeSources, Releases, Sandbox, writeManifest } from "./helpers";

// installs spawn a gateway and wait for its health check
setDefaultTimeout(120_000);

let rel: Releases;
let shas: Record<string, string>;
const boxes: Sandbox[] = [];

beforeAll(() => {
  rel = new Releases();
  shas = rel.make("0.2.0");
});
afterAll(() => rel.cleanup());
afterEach(() => {
  while (boxes.length) boxes.pop()!.cleanup();
});

function box(): Sandbox {
  const sb = new Sandbox();
  boxes.push(sb);
  return sb;
}

function aybar(sb: Sandbox, ...more: string[]): string[] {
  const src = makeSources(join(sb.root, "src"));
  return ["install", "--yes", "--source", "build", "--components", "aybar", "--src-dir", src, ...more];
}

describe("sudo", () => {
  test("ay-bar goes to /Applications when it is writable, without sudo", () => {
    const sb = box();
    const r = sb.run(aybar(sb));
    expect(r.code).toBe(0);
    expect(existsSync(join(sb.apps, "ay-bar.app/Contents/Info.plist"))).toBe(true);
    expect(sb.callsOf("sudo")).toEqual([]);
  });

  test("a /Applications the user cannot write falls back to ~/Applications without sudo", () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const r = sb.run(aybar(sb));
    expect(r.code).toBe(0);
    expect(r.out).toContain("not writable");
    expect(sb.exists("Applications/ay-bar.app/Contents/Info.plist")).toBe(true);
    expect(existsSync(join(sb.apps, "ay-bar.app"))).toBe(false);
    expect(sb.callsOf("sudo")).toEqual([]);
  });

  test("--use-sudo validates once and runs sudo for exactly the one install step", () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const r = sb.run(aybar(sb, "--use-sudo"), { STUB_SUDO_RUN: "1", STUB_SUDO_WRITABLE: sb.apps });
    expect(r.code).toBe(0);
    expect(r.out).toContain(`sudo: installing ${sb.apps}/ay-bar.app`);
    const calls = sb.callsOf("sudo");
    expect(calls.length).toBe(2);
    expect(calls[0]).toBe("sudo\t-v");
    expect(calls[1]).toContain(`${sb.apps}/ay-bar.app`);
    for (const c of calls) expect(c).not.toContain(sb.home);
    expect(existsSync(join(sb.apps, "ay-bar.app/Contents/Info.plist"))).toBe(true);
  });

  test("uninstall of a sudo-installed app needs --use-sudo, and then uses sudo for that one removal", () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const env = { STUB_SUDO_RUN: "1", STUB_SUDO_WRITABLE: sb.apps };
    expect(sb.run(aybar(sb, "--use-sudo"), env).code).toBe(0);
    sb.clearCalls();
    const u = sb.run(["uninstall", "--yes"], env);
    expect(u.code).toBe(1);
    expect(u.out + u.err).toContain("--use-sudo");
    expect(sb.callsOf("sudo")).toEqual([]);
    expect(existsSync(join(sb.apps, "ay-bar.app"))).toBe(true);
    const u2 = sb.run(["uninstall", "--yes", "--use-sudo"], env);
    expect(u2.code).toBe(0);
    const calls = sb.callsOf("sudo");
    expect(calls[0]).toBe("sudo\t-v");
    expect(calls[1]).toContain(`/bin/rm -rf ${sb.apps}/ay-bar.app`);
    expect(existsSync(join(sb.apps, "ay-bar.app"))).toBe(false);
  });

  test("a --prefix outside HOME that is not writable is refused without --use-sudo", () => {
    const sb = box();
    const prefix = join(sb.root, "usrlocal");
    mkdirSync(prefix);
    chmodSync(prefix, 0o555);
    const mf = writeManifest(join(sb.root, "m.txt"), "0.2.0", shas);
    const before = sb.snapshot();
    const r = sb.run(["install", "--yes", "--components", "gateway", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), "--prefix", prefix]);
    expect(r.code).toBe(3);
    expect(r.err).toContain(`${prefix} is not writable by you`);
    expect(r.err).toContain("--use-sudo");
    expect(sb.callsOf("sudo")).toEqual([]);
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
  });

  test("with --use-sudo a system prefix uses sudo only for paths outside HOME", () => {
    const sb = box();
    const prefix = join(sb.root, "usrlocal");
    mkdirSync(prefix);
    chmodSync(prefix, 0o555);
    const mf = writeManifest(join(sb.root, "m.txt"), "0.2.0", shas);
    const r = sb.run(
      ["install", "--yes", "--components", "gateway", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), "--prefix", prefix, "--use-sudo"],
      { STUB_SUDO_RUN: "1", STUB_SUDO_WRITABLE: prefix },
    );
    expect(r.code).toBe(0);
    const calls = sb.callsOf("sudo");
    expect(calls[0]).toBe("sudo\t-v");
    expect(calls.filter((c) => c === "sudo\t-v").length).toBe(1);
    expect(calls.length).toBeGreaterThan(1);
    for (const c of calls) expect(c).not.toContain(sb.home);
    expect(existsSync(join(prefix, "bin/ay-gateway"))).toBe(true);
    expect(sb.read(".config/ay-gateway/config.yaml")).toContain(`${prefix}/share/ay-gateway/plugins`);
  });

  test("a non-writable directory inside HOME is an error, never a sudo step", () => {
    const sb = box();
    mkdirSync(sb.h(".local"), { recursive: true });
    chmodSync(sb.h(".local"), 0o555);
    const mf = writeManifest(join(sb.root, "m.txt"), "0.2.0", shas);
    const r = sb.run(["install", "--yes", "--components", "gateway", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), "--use-sudo"]);
    expect(r.code).toBe(3);
    expect(r.err).toContain("never uses sudo inside HOME");
    expect(sb.callsOf("sudo")).toEqual([]);
  });
});
