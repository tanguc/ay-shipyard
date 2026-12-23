// what a test on a clean Mac found: upgrades that said too little, edits of our
// own tools taken for yours, and what uninstall left or took too much of
import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
    put(sb, ".aybar/settings.json", "{}");
  }
  const MINE = ["Library/Application Support/AyBar", "Library/Preferences/com.tanguc.aybar.plist", "Library/Caches/ay"];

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
      for (const f of [...MINE, ".local/share/ay-gateway"]) expect(`${f} ${sb.exists(f)}`).toBe(`${f} false`);
      expect(sb.callsOf("defaults")).toContain("defaults\tdelete com.tanguc.aybar");
    }
  });

  test("--purge keeps and names the data of an ay-bar that was there before", () => {
    const sb = box();
    mkdirSync(sb.h(".aybar"));
    ok(sb, args(sb, "gateway,bulkhead,ay,aybar"));
    leftovers(sb);
    sb.clearCalls();
    const r = ok(sb, ["uninstall", "--yes", "--purge"]);
    for (const f of MINE.slice(0, 2)) {
      expect(sb.exists(f)).toBe(true);
      expect(r.out).toContain(sb.h(f));
    }
    expect(sb.callsOf("defaults").filter((l) => l.includes("delete"))).toEqual([]);
  });
});

describe("the end and the checks", () => {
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

});
