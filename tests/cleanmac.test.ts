// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project
// what a test on a clean Mac found: upgrades that said too little, edits of our
// own tools taken for yours, and what uninstall left or took too much of
import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { INSTALL, Releases, ROOT, Sandbox, STUBS, writeStackManifest, type Shas } from "./helpers";

setDefaultTimeout(120_000);

const boxes: Sandbox[] = [];
let rel: Releases;
const s: Record<string, Shas> = {};

beforeAll(() => {
  rel = new Releases();
  s.gw = rel.make("0.2.0");
  s.bh = rel.component("bulkhead", "0.3.0");
  s.lb = rel.component("logbook", "0.1.0", { gateway: "0.2.0" });
  for (const v of ["0.9.0", "0.10.0", "0.11.0"]) s[v] = rel.component("ay", v);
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

const OLD = "\nay.claude_models.opus=claude-opus-5-5\nay.claude_models.sonnet=claude-sonnet-5-5\nay.claude_models.haiku=claude-haiku-5-5\n";
const CONFIG = ".config/ay/config.yaml";
const GW = ".config/ay-gateway/config.yaml";
const PLUGINS = ".local/share/ay-gateway/plugins/darwin/arm64";

function args(sb: Sandbox, comps = "gateway,bulkhead,ay", ay = "0.11.0", extra = "", ...more: string[]): string[] {
  const mf = writeStackManifest(
    join(sb.root, "m.txt"),
    {
      gateway: { version: "0.2.0", shas: s.gw },
      bulkhead: { version: "0.3.0", shas: s.bh, gateway: "0.2.0" },
      logbook: { version: "0.1.0", shas: s.lb, gateway: "0.2.0" },
      ay: { version: ay, shas: s[ay] },
      aybar: { version: "0.1.0", shas: s.bar },
    },
    extra,
  );
  return ["install", "--yes", "--no-claude-code", "--components", comps, "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), ...more];
}

function ok(sb: Sandbox, a: string[], extra: Record<string, string> = {}) {
  const r = sb.run(a, extra);
  if (r.code !== 0) console.error(r.all);
  expect(r.code).toBe(0);
  return r;
}

function put(sb: Sandbox, path: string, body: string) {
  mkdirSync(dirname(sb.h(path)), { recursive: true });
  writeFileSync(sb.h(path), body);
}

function edit(sb: Sandbox, path: string, from: string, to: string) {
  const t = sb.read(path);
  expect(t).toContain(from);
  writeFileSync(sb.h(path), t.replace(from, to));
}

// an ay config as installs with ay up to 0.9 wrote it
function oldInstall(sb: Sandbox, ay = "0.9.0") {
  ok(sb, args(sb, "gateway,ay", ay, OLD));
  const inv = ".local/share/ay-shipyard/manifest.tsv";
  const before = sb.read(CONFIG);
  const text = before.replace("skip_permissions: true\n", "");
  expect(text).not.toBe(before);
  const hash = (t: string) => new Bun.CryptoHasher("sha256").update(t).digest("hex");
  const core = (t: string) => hash(t.split("\n").filter((l) => l.trim()).join("\n") + "\n");
  writeFileSync(sb.h(CONFIG), text);
  writeFileSync(sb.h(inv), sb.read(inv).replaceAll(hash(before), hash(text)).replaceAll(core(before), core(text)));
  writeFileSync(sb.h(".local/share/ay-shipyard/state"), sb.read(".local/share/ay-shipyard/state").replace(/^skip_permissions=.*\n/m, ""));
}

const LOGIN = "accounts:\n  acme:\n    provider: claude\n    gateway: main\n    email: jane@acme.example\nprofiles:\n";

describe("an upgrade of the ay config", () => {
  test("from an ay before 0.10 keeps the prompts off and moves the model defaults", () => {
    const sb = box();
    oldInstall(sb);
    const r = ok(sb, args(sb, "gateway,ay"));
    expect(sb.read(CONFIG)).toContain("shell_prefix: cc-\nskip_permissions: true\n");
    expect(sb.read(CONFIG)).toContain("  opus: claude-opus-5-6\n  sonnet: claude-sonnet-5-6\n  haiku: claude-haiku-5-5\n");
    expect(r.out).toContain("Claude Code will run commands and edit files without asking you.");
    expect(r.out).toContain("Claude models: now claude-opus-5-6, claude-sonnet-5-6 and claude-haiku-5-5");
    const again = ok(sb, args(sb, "gateway,ay"));
    expect(again.out).toContain("nothing to do");
    expect(again.out).not.toContain("Claude models: now");
  });

  test("after ay login the accounts stay, through a second upgrade too", () => {
    const sb = box();
    oldInstall(sb);
    edit(sb, CONFIG, "profiles:\n", LOGIN);
    const r = ok(sb, args(sb, "gateway,ay"));
    expect(r.out).not.toContain("not merged");
    expect(sb.read(CONFIG)).toContain("skip_permissions: true\n");
    expect(sb.read(CONFIG)).toContain("opus: claude-opus-5-6\n");
    const now = sb.read(CONFIG);
    expect(ok(sb, args(sb, "gateway,ay", "0.11.0", "\nay.claude_models.opus=claude-opus-9-9\n")).out).toContain("not merged");
    ok(sb, args(sb, "gateway,ay", "0.11.0", "\nay.claude_models.opus=claude-opus-9-8\n"));
    expect(sb.read(CONFIG)).toBe(now);
    expect(sb.exists(CONFIG + ".new")).toBe(false);
  });

  test("values you changed stay, and there is nothing to merge by hand", () => {
    const sb = box();
    oldInstall(sb);
    edit(sb, CONFIG, "opus: claude-opus-5-5", "opus: claude-opus-4-9 # mine");
    const r = ok(sb, args(sb, "gateway,ay"));
    expect(sb.read(CONFIG)).toContain("  opus: claude-opus-4-9 # mine\n  sonnet: claude-sonnet-5-5\n");
    expect(sb.read(CONFIG)).toContain("skip_permissions: true\n");
    expect(r.out).not.toContain("Claude models: now");
    expect(sb.exists(CONFIG + ".new")).toBe(false);
  });

  test("a config of yours that --adopt took over is not rewritten", () => {
    const sb = box();
    const mine = "version: 1\ngateways:\n  main:\n    url: http://127.0.0.1:8317\nclaude_models:\n  opus: claude-opus-5-5\n  sonnet: claude-sonnet-5-5\n  haiku: claude-haiku-5-5\n";
    put(sb, CONFIG, mine);
    ok(sb, args(sb, "gateway,ay", "0.9.0", OLD, "--adopt"));
    const r = ok(sb, args(sb, "gateway,ay"));
    expect(sb.read(CONFIG)).toBe(mine);
  });

  test("from 0.10 on, a config without the key stays without it", () => {
    const sb = box();
    oldInstall(sb, "0.10.0");
    const r = ok(sb, args(sb, "gateway,ay"));
    expect(sb.read(CONFIG)).not.toContain("skip_permissions");
    expect(r.out).toContain("its own permission mode");
  });
});

describe("changes made by our own tools", () => {
  // access.api-keys, plugins.require and account-scope as ay login has the
  // gateway write them; a real ay-gateway 0.5.1 keeps every other byte
  function login(sb: Sandbox) {
    edit(sb, GW, `    - "${sb.clientKey()}"\n`, `    - "${sb.clientKey()}"\n    - "second-key"\n`);
    edit(sb, GW, "plugins:\n  enabled: true\n", 'plugins:\n  enabled: true\n  require:\n    - "account-scope"\n');
    edit(sb, GW, "      enabled: false\n      priority: 1\n      default_scope: personal\n", '      enabled: true\n      priority: 1\n      default_scope: personal\n      pins:\n        acme:\n          credentials:\n            - "claude-1-*.json"\n');
    edit(sb, CONFIG, "profiles:\n", LOGIN);
    edit(sb, CONFIG, "claude_models:\n", "statusline:\n  replace: true\nclaude_models:\n");
  }

  test("doctor does not call them changed, and an edit of yours still is", () => {
    const sb = box();
    ok(sb, args(sb));
    login(sb);
    expect(sb.run(["doctor"]).out).not.toContain("changed since install");
    edit(sb, GW, "disable-control-panel: true", "disable-control-panel: false");
    edit(sb, CONFIG, "shell_prefix: cc-", "shell_prefix: my-");
    const out = sb.run(["doctor"]).out;
    expect(out).toContain(`changed since install: ${sb.h(GW)}`);
    expect(out).toContain(`changed since install: ${sb.h(CONFIG)}`);
  });

  test("something new for the gateway config goes in next to them", () => {
    const sb = box();
    ok(sb, args(sb));
    login(sb);
    ok(sb, args(sb));
    const before = sb.read(GW);
    ok(sb, args(sb, "gateway,bulkhead,logbook,ay"));
    const now = sb.read(GW);
    expect(now).toContain("    archive:\n");
    expect(now.replace(/ {4}# ay-logbook needs[\s\S]*$/, "")).toBe(before);
    expect(sb.exists(GW + ".new")).toBe(false);
    expect(sb.run(["doctor"]).out).not.toContain("changed since install");
    expect(ok(sb, args(sb, "gateway,bulkhead,logbook,ay")).out).toContain("nothing to do");
  });

  test("an edit of yours still gets config.yaml.new", () => {
    const sb = box();
    ok(sb, args(sb));
    login(sb);
    edit(sb, GW, "disable-control-panel: true", "disable-control-panel: false");
    const mine = sb.read(GW);
    ok(sb, args(sb, "gateway,bulkhead,logbook,ay"));
    expect(sb.read(GW)).toBe(mine);
    expect(sb.exists(GW + ".new")).toBe(true);
  });
});

describe("uninstall", () => {
  const LINE = 'export PATH="$HOME/.local/bin:$PATH"\n';
  function claudeHere(sb: Sandbox) {
    mkdirSync(sb.h(".local/bin"), { recursive: true });
    for (const f of ["claude", "_lib.sh"]) copyFileSync(join(STUBS, f), sb.h(`.local/bin/${f}`));
    chmodSync(sb.h(".local/bin/claude"), 0o755);
  }

  for (const [shell, files] of [
    ["/bin/zsh", [".zshrc"]],
    ["/bin/bash", [".bash_profile", ".bashrc"]],
    ["/opt/homebrew/bin/fish", [".config/fish/conf.d/ay-shipyard.fish"]],
  ] as const)
    for (const purge of [false, true])
      test(`${shell}${purge ? " --purge" : ""} keeps the PATH line Claude Code needs`, () => {
        const sb = box();
        sb.env.SHELL = shell;
        claudeHere(sb);
        ok(sb, args(sb));
        const r = ok(sb, ["uninstall", "--yes", ...(purge ? ["--purge"] : [])]);
        for (const f of files) {
          expect(sb.read(f)).toContain(".local/bin");
          expect(sb.read(f)).not.toContain("ay-shipyard >>>");
          expect(sb.read(f).trim().split("\n").length).toBe(1);
        }
        expect(r.out).toContain("because Claude Code is in ~/.local/bin too");
      });

  test("without Claude Code there, or with a line of yours, the block goes", () => {
    const sb = box();
    writeFileSync(sb.h(".zshrc"), "alias x=y");
    ok(sb, args(sb));
    ok(sb, ["uninstall", "--yes"]);
    expect(sb.read(".zshrc")).toBe("alias x=y");
    claudeHere(sb);
    writeFileSync(sb.h(".zprofile"), LINE);
    ok(sb, args(sb));
    ok(sb, ["uninstall", "--yes"]);
    expect(sb.read(".zshrc")).toBe("alias x=y");
  });

  function leftovers(sb: Sandbox) {
    put(sb, `${PLUGINS}/.shadow/ay-plugin-account-scope-0123.dylib`, "x");
    put(sb, "Library/Application Support/AyBar/Probe/.claude/settings.json", "{}");
    put(sb, "Library/Preferences/com.tanguc.aybar.plist", "x");
    put(sb, "Library/Caches/ay/claude-version.json", "{}");
    put(sb, "Library/Caches/ay/errors.jsonl", "{}\n");
    put(sb, ".config/ay/report-state.json", "{}");
    for (const f of SYNC) put(sb, f, "x");
    put(sb, ".aybar/settings.json", "{}");
  }
  const SYNC = [".config/ay/synced.yaml", ".config/ay/main.device-token", ".config/ay/main.synced-keys", ".config/ay/sync-state.json", ".config/ay/sync.lock", "Library/Caches/ay/sync.stamp", ".config/ay/families.yaml", "Library/Caches/ay/families.stamp"];
  const MINE = [...SYNC, "Library/Application Support/AyBar", "Library/Preferences/com.tanguc.aybar.plist", "Library/Caches/ay", ".config/ay/report-state.json"];

  test("--purge takes what our programs left, after a plain uninstall too", () => {
    for (const plain of [false, true]) {
      const sb = box();
      ok(sb, args(sb, "gateway,bulkhead,ay,aybar"));
      leftovers(sb);
      sb.clearCalls();
      if (plain) {
        ok(sb, ["uninstall", "--yes"]);
        for (const f of [...MINE, `${PLUGINS}/.shadow/ay-plugin-account-scope-0123.dylib`]) expect(sb.exists(f)).toBe(true);
        expect(sb.callsOf("defaults").filter((l) => l.includes("delete"))).toEqual([]);
      }
      ok(sb, ["uninstall", "--yes", "--purge"]);
      for (const f of [...MINE, ".config/ay", ".local/share/ay-gateway"]) expect(`${f} ${sb.exists(f)}`).toBe(`${f} false`);
      expect(sb.callsOf("defaults")).toContain("defaults\tdelete com.tanguc.aybar");
    }
  });

  test("uninstall ends the background check of ay, and leaves a file that is not ay's", () => {
    const plist = "Library/LaunchAgents/com.tanguc.ay-sync.plist";
    for (const mine of [true, false]) {
      const sb = box();
      ok(sb, args(sb));
      put(sb, plist, mine ? "<!-- written by ay sync, background on -->" : "<plist/>");
      sb.clearCalls();
      ok(sb, ["uninstall", "--yes"]);
      expect(sb.exists(plist)).toBe(!mine);
      expect(sb.callsOf("launchctl").some((l) => l.includes("bootout") && l.includes("com.tanguc.ay-sync"))).toBe(mine);
    }
  });

  test("uninstall removes the commands ay sync made in other folders, and only those", () => {
    const sb = box();
    ok(sb, args(sb));
    const ay = sb.h(".local/bin/ay");
    for (const d of ["one", "two"]) {
      mkdirSync(sb.h(d));
      symlinkSync(ay, sb.h(`${d}/ay-gmail`));
      symlinkSync("/usr/bin/true", sb.h(`${d}/ay-mine`));
    }
    put(sb, ".config/ay/sync-state.json", JSON.stringify({ gateways: { main: { links: ["one", "two"].map((d) => ({ dir: sb.h(d), name: "ay-gmail" })) } } }));
    ok(sb, ["uninstall", "--yes"]);
    const there = (f: string) => { try { lstatSync(sb.h(f)); return true; } catch { return false; } };
    for (const d of ["one", "two"]) expect([there(`${d}/ay-gmail`), there(`${d}/ay-mine`)]).toEqual([false, true]);
  });

  test("--purge keeps and names the data of an ay-bar that was there before", () => {
    const sb = box();
    mkdirSync(sb.h(".aybar"));
    ok(sb, args(sb, "gateway,bulkhead,ay,aybar"));
    leftovers(sb);
    sb.clearCalls();
    const r = ok(sb, ["uninstall", "--yes", "--purge"]);
    for (const f of MINE.slice(SYNC.length, SYNC.length + 2)) {
      expect(sb.exists(f)).toBe(true);
      expect(r.out).toContain(sb.h(f));
    }
    expect(sb.callsOf("defaults").filter((l) => l.includes("delete"))).toEqual([]);
  });
});

describe("the end and the checks", () => {
  test("an upgrade and a reinstall end with the command, by name in a new terminal", () => {
    const sb = box();
    ok(sb, args(sb));
    edit(sb, CONFIG, "profiles:\n", LOGIN);
    put(sb, ".ay-gateway/claude-jane@acme.example.json", "{}");
    const last = (o: string) => o.trimEnd().split("\n").pop();
    expect(last(ok(sb, args(sb)).out)).toBe("Open a new terminal and type: ay");
    expect(last(ok(sb, args(sb), { PATH: `${sb.env.PATH}:${sb.h(".local/bin")}` }).out)).toBe("To start, type: ay");
    ok(sb, ["uninstall", "--yes"]);
    expect(last(ok(sb, args(sb)).out)).toBe("Open a new terminal and type: ay");
  });

  test("a port that lsof cannot see, as with another user's gateway, stops the install", () => {
    const sb = box();
    const other = Bun.listen({ hostname: "127.0.0.1", port: sb.port, socket: { data() {} } });
    try {
      const r = sb.run(args(sb));
      expect(r.code).not.toBe(0);
      expect(r.err).toContain(`port ${sb.port} is already in use, probably by another user of this Mac`);
      expect(existsSync(sb.h(".local"))).toBe(false);
    } finally {
      other.stop(true);
    }
  });

  test("ay-bar is opened by its path, never by a name macOS may not know yet", () => {
    for (const f of [INSTALL, join(ROOT, "README.md"), join(ROOT, "docs/behavior.md"), join(ROOT, "docs/components.md")]) expect(readFileSync(f, "utf8")).not.toMatch(/open -a/);
    expect(readFileSync(join(ROOT, "README.md"), "utf8")).toContain("open /Applications/ay-bar.app");
  });
});
