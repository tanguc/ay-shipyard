import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASH, diffSnapshots, fileMode, INSTALL, Releases, Sandbox, type Shas, type StackSpec, writeStackManifest } from "./helpers";

// installs spawn a gateway and wait for its health check
setDefaultTimeout(120_000);

let rel: Releases;
const s: Record<string, Shas> = {};
const boxes: Sandbox[] = [];

beforeAll(() => {
  rel = new Releases();
  s.gw = rel.make("0.2.0");
  s.gw3 = rel.make("0.3.0");
  s.bh = rel.component("bulkhead", "0.1.0", { gateway: "0.2.0" });
  s.lb = rel.component("logbook", "0.1.0", { gateway: "0.2.0" });
  s.ay = rel.component("ay", "0.1.0");
  s.bar = rel.component("aybar", "0.1.0");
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

function fullSpec(): StackSpec {
  return {
    gateway: { version: "0.2.0", shas: s.gw },
    bulkhead: { version: "0.1.0", shas: s.bh, gateway: "0.2.0" },
    logbook: { version: "0.1.0", shas: s.lb, gateway: "0.2.0" },
    ay: { version: "0.1.0", shas: s.ay },
    aybar: { version: "0.1.0", shas: s.bar },
  };
}

function manifest(sb: Sandbox, spec: StackSpec = fullSpec(), name = "m.txt"): string {
  return writeStackManifest(join(sb.root, name), spec);
}

function inst(sb: Sandbox, mf: string, ...more: string[]): string[] {
  return ["install", "--yes", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), ...more];
}

const ARCH = ".local/share/ay-gateway/plugins/darwin/arm64";

// runs the installer on a pseudo terminal (expect, which ships with macOS) and
// types answer once prompt shows; exit 98 means the prompt never came
const EXPECT = `set timeout 60
log_user 1
spawn {*}$argv
expect {
  -exact $env(TTY_PROMPT) { send -- "$env(TTY_ANSWER)\\r" }
  timeout { exit 98 }
  eof { catch wait r; exit 98 }
}
expect {
  eof {}
  timeout { exit 97 }
}
catch wait r
exit [lindex $r 3]
`;

function onTty(sb: Sandbox, args: string[], prompt: string, answer: string, extra: Record<string, string> = {}) {
  const script = join(sb.root, "tty.exp");
  writeFileSync(script, EXPECT);
  const r = Bun.spawnSync(["/usr/bin/expect", script, BASH, INSTALL, ...args], {
    cwd: sb.home,
    // ~/.local/bin on PATH, so the installer doesn't go on to ask about the rc file
    env: { ...sb.env, PATH: `${sb.env.PATH}:${sb.h(".local/bin")}`, ...extra, TTY_PROMPT: prompt, TTY_ANSWER: answer },
    stdout: "pipe",
    stderr: "pipe",
  });
  const code = r.exitCode ?? -1;
  return { code, out: r.stdout.toString() + r.stderr.toString(), answered: code !== 98 };
}

describe("release mode, whole stack", () => {
  test("the default set is every component with a release but logbook, under com.tanguc labels", async () => {
    const sb = box();
    const r = sb.run(inst(sb, manifest(sb)));
    expect(r.code).toBe(0);
    for (const b of ["ay-gateway", "ay"]) {
      expect(fileMode(sb.h(`.local/bin/${b}`))).toBe("755");
    }
    expect(fileMode(sb.h(`${ARCH}/account-scope.dylib`))).toBe("644");
    expect(sb.exists(`${ARCH}/archive.dylib`)).toBe(false);
    expect(sb.exists(".local/bin/archive-write")).toBe(false);
    expect(existsSync(join(sb.apps, "AyBar.app/Contents/Info.plist"))).toBe(true);
    expect(sb.run(["status"]).out).toMatch(/components: gateway,bulkhead,ay,aybar\s*$/m);
    expect(sb.loadedJobs()).toEqual(["com.tanguc.ay-gateway"]);
    expect(sb.exists("Library/LaunchAgents/com.tanguc.ay-gateway.plist")).toBe(true);
    const cfg = sb.read(".config/ay-gateway/config.yaml");
    expect(cfg).toContain("account-scope:\n      enabled: false");
    expect(await sb.models(sb.clientKey())).toBe(200);
    expect(r.out).toContain('"Open Anyway"');
    // short: the sign-in command is the last thing it says
    expect(r.out.split("\n").length).toBeLessThan(35);
    expect(r.out.trimEnd().split("\n").pop()).toBe(`After sign-in, run: ${sb.h(".local/bin/ay")}`);
    expect(sb.callsOf("xattr").some((l) => /[\t ]-\w*d/.test(l))).toBe(false);
    expect(sb.callsOf("sudo")).toEqual([]);
    expect(sb.callsOf("gh")).toEqual([]);
    const curl = sb.callsOf("curl").join("\n");
    for (const a of ["ay-bulkhead_0.1.0_darwin_aarch64.tar.gz", "ay_0.1.0_darwin_aarch64.tar.gz", "AyBar_0.1.0_darwin_universal.zip", "ay-bulkhead/v0.1.0/compat.txt"]) {
      expect(curl).toContain(a);
    }
    const state = sb.read(".local/share/ay-shipyard/state");
    expect(state).toContain("bulkhead.version=0.1.0");
    expect(state).toContain("bulkhead.source=release");
    expect(state).toContain("bulkhead.gateway=0.2.0");
    expect(state).toContain("aybar.version=0.1.0");
  });

  test("a second run downloads nothing and changes nothing", () => {
    const sb = box();
    const mf = manifest(sb);
    expect(sb.run(inst(sb, mf)).code).toBe(0);
    const before = sb.snapshot();
    const logKey = "Library/Logs/ay-shipyard/install.log";
    sb.clearCalls();
    const r = sb.run(inst(sb, mf));
    expect(r.code).toBe(0);
    expect(r.out).toContain("nothing to do");
    const after = sb.snapshot();
    delete before[logKey];
    delete after[logKey];
    expect(diffSnapshots(before, after)).toEqual([]);
    expect(sb.callsOf("curl").filter((l) => l.includes("file://"))).toEqual([]);
    expect(r.out).not.toContain("Open Anyway");
  });

  test("uninstall removes the whole release install", () => {
    const sb = box();
    const before = sb.snapshot();
    expect(sb.run(inst(sb, manifest(sb))).code).toBe(0);
    expect(sb.run(["uninstall", "--yes", "--purge"]).code).toBe(0);
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
    expect(existsSync(join(sb.apps, "AyBar.app"))).toBe(false);
    expect(sb.loadedJobs()).toEqual([]);
  });

  test("--logbook-receiver adds the logbook to the default set", () => {
    const sb = box();
    expect(sb.run(inst(sb, manifest(sb), "--logbook-receiver", "archive@192.0.2.10")).code).toBe(0);
    expect(sb.run(["status"]).out).toMatch(/components: gateway,bulkhead,logbook,ay,aybar\s*$/m);
    expect(sb.loadedJobs()).toContain("com.tanguc.ay-logbook-sender");
  });

  test("an install that has the logbook keeps it and upgrades it without naming it", () => {
    const sb = box();
    expect(sb.run(inst(sb, manifest(sb), "--components", "gateway,logbook")).code).toBe(0);
    const next = rel.component("logbook", "0.1.9", { gateway: "0.2.0" });
    const spec = { ...fullSpec(), logbook: { version: "0.1.9", shas: next, gateway: "0.2.0" } };
    expect(sb.run(inst(sb, manifest(sb, spec, "m2.txt"))).code).toBe(0);
    expect(sb.exists(`${ARCH}/archive.dylib`)).toBe(true);
    expect(sb.read(".local/share/ay-shipyard/state")).toContain("logbook.version=0.1.9");
  });

  test("uninstall quits the AyBar it installed, and purge takes AyBar's own files", async () => {
    const sb = box();
    const before = sb.snapshot();
    expect(sb.run(inst(sb, manifest(sb))).code).toBe(0);
    mkdirSync(sb.h("Library/Logs/AyBar"), { recursive: true });
    writeFileSync(sb.h("Library/Logs/AyBar/AyBar.log"), "x\n");
    for (const f of ["settings.json", "status.json"]) writeFileSync(sb.h(`.aybar/${f}`), "{}\n");
    const mine = Bun.spawn(["/bin/sleep", "60"]);
    const theirs = Bun.spawn(["/bin/sleep", "60"]);
    // what ps shows: the installed app, and an AyBar of another folder (paths may hold spaces)
    const exe = "AyBar.app/Contents/MacOS/AyBar";
    writeFileSync(join(sb.state, "ps.out"), `${mine.pid} ${join(sb.apps, exe)}\n  ${theirs.pid} /Volumes/some disk/${exe}\n`);
    const u = sb.run(["uninstall", "--yes", "--purge"]);
    expect(u.code).toBe(0);
    expect(u.out).toContain("quit AyBar");
    await mine.exited;
    expect(mine.signalCode).toBe("SIGTERM");
    expect(theirs.exitCode).toBe(null);
    theirs.kill();
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
  });

  test("purge leaves AyBar's files when ~/.aybar was there before", () => {
    const sb = box();
    mkdirSync(sb.h(".aybar"), { mode: 0o700 });
    writeFileSync(sb.h(".aybar/settings.json"), "{}\n");
    expect(sb.run(inst(sb, manifest(sb), "--components", "gateway,ay,aybar")).code).toBe(0);
    mkdirSync(sb.h("Library/Logs/AyBar"), { recursive: true });
    writeFileSync(sb.h("Library/Logs/AyBar/AyBar.log"), "x\n");
    expect(sb.run(["uninstall", "--yes", "--purge"]).code).toBe(0);
    expect(sb.exists(".aybar/settings.json")).toBe(true);
    expect(sb.exists("Library/Logs/AyBar/AyBar.log")).toBe(true);
  });

  test("a dry run does not say a gateway answers", () => {
    const sb = box();
    const r = sb.run(inst(sb, manifest(sb), "--dry-run"));
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("gateway answers");
  });

  test("with a receiver the logbook agents start and the Local Network prompt is explained", () => {
    const sb = box();
    const r = sb.run(inst(sb, manifest(sb), "--components", "gateway,logbook", "--logbook-receiver", "archive@192.0.2.10"));
    expect(r.code).toBe(0);
    expect(sb.loadedJobs().sort()).toEqual(["com.tanguc.ay-gateway", "com.tanguc.ay-logbook-sender", "com.tanguc.ay-logbook-writer"]);
    expect(r.out).toContain("may use your local network");
    expect(sb.read(".config/ay-gateway/config.yaml")).toContain("archive:\n      enabled: true");
  });

  test("a dry run downloads nothing and lists every default component", () => {
    const sb = box();
    const before = sb.snapshot();
    const r = sb.run(inst(sb, manifest(sb), "--dry-run"));
    expect(r.code).toBe(0);
    for (const c of ["gateway 0.2.0", "bulkhead 0.1.0", "ay 0.1.0", "aybar 0.1.0"]) expect(r.out).toContain(`download ${c}`);
    expect(r.out).not.toContain("logbook");
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
    expect(sb.callsOf("curl")).toEqual([]);
  });
});

describe("release checks", () => {
  test("a plugin archive that doesn't match checksums.txt stops before any file lands", () => {
    const sb = box();
    const bad = rel.component("bulkhead", "0.1.1", { gateway: "0.2.0", badChecksum: true });
    const before = sb.snapshot();
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), bulkhead: { version: "0.1.1", shas: bad, gateway: "0.2.0" } }), "--components", "gateway,bulkhead"));
    expect(r.code).toBe(1);
    expect(r.err).toContain("checksum mismatch for ay-bulkhead_0.1.1_darwin_aarch64.tar.gz");
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
    expect(readdirSync(sb.tmp)).toEqual([]);
  });

  test("a plugin archive that doesn't match the manifest pin is refused", () => {
    const sb = box();
    const zero = { aarch64: "0".repeat(64), amd64: "0".repeat(64) };
    const before = sb.snapshot();
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), logbook: { version: "0.1.0", shas: zero, gateway: "0.2.0" } }), "--components", "gateway,logbook"));
    expect(r.code).toBe(1);
    expect(r.err).toContain("pinned in the manifest");
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
  });

  test("compat.txt naming another gateway is refused before any change", () => {
    const sb = box();
    const odd = rel.component("bulkhead", "0.1.2", { gateway: "0.1.9" });
    const before = sb.snapshot();
    // the manifest says nothing, so only compat.txt can catch it
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), bulkhead: { version: "0.1.2", shas: odd } }), "--components", "gateway,bulkhead"));
    expect(r.code).toBe(3);
    expect(r.err).toContain("built against ay-gateway 0.1.9 (its compat.txt) but the gateway is 0.2.0");
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
    expect(sb.callsOf("launchctl").filter((l) => /bootstrap/.test(l))).toEqual([]);
  });

  test("compat.txt with a v prefix matches", () => {
    const sb = box();
    const v = rel.component("bulkhead", "0.1.4", { compat: "gateway=v0.2.0\ngo=go1.26.10\n" });
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), bulkhead: { version: "0.1.4", shas: v } }), "--components", "gateway,bulkhead", "--no-service"));
    expect(r.code).toBe(0);
  });

  test("a plugin release without compat.txt is refused", () => {
    const sb = box();
    const none = rel.component("logbook", "0.1.5", { compat: null });
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), logbook: { version: "0.1.5", shas: none } }), "--components", "gateway,logbook"));
    expect(r.code).toBe(1);
    expect(r.err).toContain("compat.txt");
    expect(sb.exists(".local/bin")).toBe(false);
  });

  test("the manifest's plugin gateway is checked in preflight, even in a dry run", () => {
    const sb = box();
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), bulkhead: { version: "0.1.0", shas: s.bh, gateway: "0.1.0" } }), "--dry-run"));
    expect(r.code).toBe(3);
    expect(r.err).toContain("bulkhead 0.1.0 is built for ay-gateway 0.1.0 but the gateway is 0.2.0");
    expect(sb.callsOf("curl")).toEqual([]);
  });

  test("a plugin built for another gateway than the installed one is refused", () => {
    const sb = box();
    expect(sb.run(inst(sb, manifest(sb), "--components", "gateway")).code).toBe(0);
    const newer = rel.component("bulkhead", "0.1.3", { gateway: "0.3.0" });
    const before = sb.snapshot();
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), bulkhead: { version: "0.1.3", shas: newer } }, "m2.txt"), "--components", "bulkhead"));
    expect(r.code).toBe(3);
    expect(r.err).toContain("the gateway is 0.2.0");
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
  });

  test("a gateway upgrade alone does not strand an installed plugin built for the old one", () => {
    const sb = box();
    const mf = manifest(sb);
    expect(sb.run(inst(sb, mf, "--components", "gateway,bulkhead")).code).toBe(0);
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), gateway: { version: "0.3.0", shas: s.gw3 } }, "m3.txt"), "--components", "gateway"));
    expect(r.code).toBe(3);
    expect(r.err).toContain("installed bulkhead is built for ay-gateway 0.2.0");
    expect(r.err).toContain("add bulkhead to --components");
  });

  test("a component the manifest has no release for is left out of the default and refused by name", () => {
    const sb = box();
    const spec = fullSpec();
    delete spec.logbook;
    const mf = manifest(sb, spec);
    const r = sb.run(inst(sb, mf, "--components", "gateway,logbook"));
    expect(r.code).toBe(3);
    expect(r.err).toContain("logbook has no release assets and no source checkout");
    const d = sb.run(inst(sb, mf, "--no-service"));
    expect(d.code).toBe(0);
    expect(sb.run(["status"]).out).toMatch(/components: gateway,bulkhead,ay,aybar\s*$/m);
  });

  test("--src NAME=PATH builds that one component even though it has a release", () => {
    const sb = box();
    const src = join(sb.root, "ay-src");
    mkdirSync(join(src, "cmd/ay"), { recursive: true });
    writeFileSync(join(src, "go.mod"), "module github.com/tanguc/ay\n\ngo 1.26\n");
    writeFileSync(join(src, "cmd/ay/main.go"), "package main\n");
    const r = sb.run(inst(sb, manifest(sb), "--components", "gateway,ay", "--src", `ay=${src}`, "--no-service"));
    expect(r.code).toBe(0);
    expect(sb.callsOf("go").some((l) => l.includes("./cmd/ay"))).toBe(true);
    expect(sb.callsOf("curl").some((l) => l.includes("ay_0.1.0_darwin"))).toBe(false);
    expect(sb.read(".local/share/ay-shipyard/state")).toContain("ay.source=build");
  });
});

describe("private ay", () => {
  // no mirror: every component comes from its own release_base, ay through the API
  function privateSpec(): StackSpec {
    const spec = fullSpec();
    for (const [c, repo] of Object.entries({ gateway: "ay-gateway", bulkhead: "ay-bulkhead", logbook: "ay-logbook", ay: "ay", aybar: "ay-bar" })) {
      spec[c].base = `${rel.url()}/${repo}`;
    }
    spec.ay.api = rel.api("ay", "0.1.0");
    return spec;
  }

  function args(sb: Sandbox, mf: string, ...more: string[]): string[] {
    return ["install", "--yes", "--no-service", "--port", String(sb.port), "--manifest", mf, ...more];
  }

  test("with GH_TOKEN it comes through the API, and the token never reaches the command line", () => {
    const sb = box();
    const token = "fixture-token-0123456789";
    const r = sb.run(args(sb, manifest(sb, privateSpec()), "--components", "gateway,ay"), { GH_TOKEN: token });
    expect(r.code).toBe(0);
    expect(sb.exists(".local/bin/ay")).toBe(true);
    expect(sb.calls().join("\n")).not.toContain(token);
    expect(sb.callsOf("curl").some((l) => l.includes("/releases/tags/v0.1.0"))).toBe(true);
    expect(sb.callsOf("curl").some((l) => /\/releases\/assets\/\d+/.test(l))).toBe(true);
    const cfgs = readdirSync(sb.state)
      .filter((f) => f.startsWith("curl-config."))
      .map((f) => readFileSync(join(sb.state, f), "utf8"));
    const asset = cfgs.filter((c) => c.includes("Accept: application/octet-stream"));
    expect(asset.length).toBeGreaterThanOrEqual(2);
    for (const c of asset) expect(c).toContain(`Authorization: Bearer ${token}`);
    expect(sb.callsOf("gh")).toEqual([]);
    expect(sb.read("Library/Logs/ay-shipyard/install.log")).not.toContain(token);
  });

  test("GITHUB_TOKEN works as well", () => {
    const sb = box();
    const r = sb.run(args(sb, manifest(sb, privateSpec()), "--components", "gateway,ay"), { GITHUB_TOKEN: "t2" });
    expect(r.code).toBe(0);
    expect(sb.exists(".local/bin/ay")).toBe(true);
  });

  test("without a token a signed-in gh downloads it", () => {
    const sb = box();
    const r = sb.run(args(sb, manifest(sb, privateSpec()), "--components", "gateway,ay"), { STUB_GH_AUTH: "1", STUB_GH_RELEASES: rel.dir });
    expect(r.code).toBe(0);
    expect(sb.exists(".local/bin/ay")).toBe(true);
    const gh = sb.callsOf("gh");
    expect(gh[0]).toContain("auth status");
    expect(gh.some((l) => l.includes("release download v0.1.0 -R tanguc/ay -p ay_0.1.0_darwin_aarch64.tar.gz"))).toBe(true);
    expect(gh.some((l) => l.includes("-p checksums.txt"))).toBe(true);
  });

  test("without token or gh, ay named explicitly is refused with what to do", () => {
    const sb = box();
    const before = sb.snapshot();
    const r = sb.run(args(sb, manifest(sb, privateSpec()), "--components", "gateway,ay"));
    expect(r.code).toBe(3);
    expect(r.err).toContain("ay is in the private repository tanguc/ay");
    expect(r.err).toContain("GH_TOKEN");
    expect(r.err).toContain("gh auth login");
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
  });

  test("without token or gh, the default install skips ay and installs the rest", () => {
    const sb = box();
    const r = sb.run(args(sb, manifest(sb, privateSpec())));
    expect(r.code).toBe(0);
    expect(r.out).toContain("skipping ay, it is in the private repository");
    expect(sb.exists(".local/bin/ay")).toBe(false);
    expect(sb.exists(".local/bin/ay-gateway")).toBe(true);
    expect(sb.run(["status"]).out).toMatch(/components: gateway,bulkhead,aybar\s*$/m);
  });

  test("a token that can't read the release fails before any change", () => {
    const sb = box();
    const spec = privateSpec();
    spec.ay.api = `${rel.url()}/api/nowhere`;
    const before = sb.snapshot();
    const r = sb.run(args(sb, manifest(sb, spec), "--components", "gateway,ay"), { GH_TOKEN: "x" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("check that the token can read that repository");
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
  });
});

describe("AyBar from a release", () => {
  function bar(sb: Sandbox, ...more: string[]): string[] {
    return inst(sb, manifest(sb), "--components", "aybar", ...more);
  }

  test("ay-bar, the repository name, also selects it", () => {
    const sb = box();
    const r = sb.run(inst(sb, manifest(sb), "--components", "ay-bar"));
    expect(r.code).toBe(0);
    expect(existsSync(join(sb.apps, "AyBar.app/Contents/Info.plist"))).toBe(true);
    expect(sb.run(["status"]).out).toMatch(/components: aybar\s*$/m);
  });

  test("with --yes and an /Applications it can't write it goes to ~/Applications without sudo", () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const r = sb.run(bar(sb));
    expect(r.code).toBe(0);
    expect(r.out).toContain("not writable");
    expect(sb.exists("Applications/AyBar.app/Contents/Info.plist")).toBe(true);
    expect(sb.callsOf("sudo")).toEqual([]);
    expect(r.out).toContain(`open "${sb.h("Applications/AyBar.app")}"`);
  });

  test("--use-sudo copies it into /Applications with one sudo -v", () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const r = sb.run(bar(sb, "--use-sudo"), { STUB_SUDO_RUN: "1", STUB_SUDO_WRITABLE: sb.apps });
    expect(r.code).toBe(0);
    const calls = sb.callsOf("sudo");
    expect(calls[0]).toBe("sudo\t-v");
    expect(calls.length).toBe(2);
    expect(existsSync(join(sb.apps, "AyBar.app/Contents/Info.plist"))).toBe(true);
  });

  test("on a terminal, answering y lets sudo copy it into /Applications", async () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const mf = manifest(sb);
    const args = ["install", "--components", "aybar", "--manifest", mf, "--release-base-url", rel.url()];
    const r = onTty(sb, args, "with sudo?", "y", { STUB_SUDO_RUN: "1", STUB_SUDO_WRITABLE: sb.apps });
    expect(r.answered).toBe(true);
    expect(r.code).toBe(0);
    expect(sb.callsOf("sudo").filter((c) => c === "sudo\t-v").length).toBe(1);
    expect(existsSync(join(sb.apps, "AyBar.app/Contents/Info.plist"))).toBe(true);
    expect(sb.exists("Applications/AyBar.app")).toBe(false);
  });

  test("on a terminal, answering n puts it in ~/Applications and never runs sudo", async () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const mf = manifest(sb);
    const args = ["install", "--components", "aybar", "--manifest", mf, "--release-base-url", rel.url()];
    const r = onTty(sb, args, "with sudo?", "n");
    expect(r.answered).toBe(true);
    expect(r.code).toBe(0);
    expect(sb.callsOf("sudo")).toEqual([]);
    expect(sb.exists("Applications/AyBar.app/Contents/Info.plist")).toBe(true);
  });

  test("uninstall on a terminal offers sudo for an app sudo installed", async () => {
    const sb = box();
    chmodSync(sb.apps, 0o555);
    const env = { STUB_SUDO_RUN: "1", STUB_SUDO_WRITABLE: sb.apps };
    expect(sb.run(bar(sb, "--use-sudo"), env).code).toBe(0);
    sb.clearCalls();
    const r = onTty(sb, ["uninstall"], "Remove it with sudo?", "y", env);
    expect(r.answered).toBe(true);
    expect(r.code).toBe(0);
    expect(sb.callsOf("sudo").some((c) => c.includes(`/bin/rm -rf ${sb.apps}/AyBar.app`))).toBe(true);
    expect(existsSync(join(sb.apps, "AyBar.app"))).toBe(false);
  });

  test("a zip whose app has another bundle id is not installed", () => {
    const sb = box();
    const other = rel.component("aybar", "0.1.1", { bundleId: "com.example.other" });
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), aybar: { version: "0.1.1", shas: other } }), "--components", "aybar"));
    expect(r.code).toBe(1);
    expect(r.err).toContain("bundle id");
    expect(existsSync(join(sb.apps, "AyBar.app"))).toBe(false);
  });

  test("a quarantine flag on the app is kept, never stripped", () => {
    const sb = box();
    const q = rel.component("aybar", "0.1.2", { quarantine: true });
    const r = sb.run(inst(sb, manifest(sb, { ...fullSpec(), aybar: { version: "0.1.2", shas: q } }), "--components", "aybar"));
    expect(r.code).toBe(0);
    const x = Bun.spawnSync(["/usr/bin/xattr", "-p", "com.apple.quarantine", join(sb.apps, "AyBar.app/Contents/MacOS/AyBar")]);
    expect(x.exitCode).toBe(0);
    expect(sb.callsOf("xattr").some((l) => /[\t ]-\w*d/.test(l))).toBe(false);
    expect(r.out).toContain("AyBar.app");
    expect(r.out).toContain("quarantine flag, which ay-shipyard leaves in place");
    expect(r.out).toContain("Open Anyway");
    // doctor only warns for an app waiting for approval, and is quiet once approved
    Bun.spawnSync(["/usr/bin/xattr", "-w", "com.apple.quarantine", "0081;00000000;Safari;", join(sb.apps, "AyBar.app")]);
    const d = sb.run(["doctor"]);
    expect(d.out).toContain("warn  quarantine flag set:");
    Bun.spawnSync(["/usr/bin/xattr", "-w", "com.apple.quarantine", "00c1;00000000;Safari;", join(sb.apps, "AyBar.app")]);
    expect(sb.run(["doctor"]).out).not.toContain("quarantine flag set");
  });

  test("a running AyBar with nothing new to install is left alone", () => {
    const sb = box();
    const mf = manifest(sb);
    expect(sb.run(inst(sb, mf, "--components", "aybar")).code).toBe(0);
    const r = sb.run(inst(sb, mf, "--components", "aybar"), { STUB_PGREP_MATCH: "AyBar" });
    expect(r.code).toBe(0);
    expect(r.out).toContain("already installed");
  });
});

describe("LaunchAgent labels", () => {
  function gw(sb: Sandbox, ...more: string[]): string[] {
    return inst(sb, manifest(sb), "--components", "gateway", ...more);
  }

  test("an install made with other labels keeps them, and status and uninstall find them", () => {
    const sb = box();
    expect(sb.run(gw(sb), { AY_SHIPYARD_LABEL_PREFIX: "local." }).code).toBe(0);
    expect(sb.loadedJobs()).toEqual(["local.ay-gateway"]);
    // an install from before the state file recorded its labels
    const st = sb.h(".local/share/ay-shipyard/state");
    writeFileSync(st, readFileSync(st, "utf8").replace(/^label_prefix=.*\n/m, ""));
    const r = sb.run(gw(sb));
    expect(r.code).toBe(0);
    expect(r.out).toContain("nothing to do");
    expect(sb.exists("Library/LaunchAgents/com.tanguc.ay-gateway.plist")).toBe(false);
    expect(sb.run(["status"]).out).toContain("agent local.ay-gateway: loaded");
    expect(sb.run(["uninstall", "--yes"]).code).toBe(0);
    expect(sb.loadedJobs()).toEqual([]);
    expect(sb.exists("Library/LaunchAgents/local.ay-gateway.plist")).toBe(false);
  });

  test("changing AY_SHIPYARD_LABEL_PREFIX on an installed machine is refused", () => {
    const sb = box();
    expect(sb.run(gw(sb)).code).toBe(0);
    const r = sb.run(gw(sb), { AY_SHIPYARD_LABEL_PREFIX: "org.example." });
    expect(r.code).toBe(3);
    expect(r.err).toContain("uninstall first");
  });

  test("a foreign local.ay-gateway job on another port is never touched", () => {
    const sb = box();
    const other = join(sb.root, "elsewhere", "local.ay-gateway.plist");
    mkdirSync(join(sb.root, "elsewhere"));
    writeFileSync(
      other,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>local.ay-gateway</string>
<key>ProgramArguments</key><array><string>/usr/bin/true</string></array>
</dict></plist>
`,
    );
    sb.stub("launchctl", ["bootstrap", "gui/501", other], { STUB_LAUNCHCTL_SPAWN: "0" });
    sb.clearCalls();
    const r = sb.run(gw(sb));
    expect(r.code).toBe(0);
    expect(sb.loadedJobs().sort()).toEqual(["com.tanguc.ay-gateway", "local.ay-gateway"]);
    expect(sb.callsOf("launchctl").filter((l) => l.includes("local.ay-gateway") && !l.startsWith("launchctl\tprint"))).toEqual([]);
    expect(sb.run(["uninstall", "--yes"]).code).toBe(0);
    expect(sb.loadedJobs()).toEqual(["local.ay-gateway"]);
  });
});
