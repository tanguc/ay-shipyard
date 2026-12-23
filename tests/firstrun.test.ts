// the whole first run on a terminal: the real ay from the checkout next to
// this repo (skipped without one), a fake gateway it can sign in to, a fake
// Claude Code and a throwaway HOME
import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASH, diffSnapshots, INSTALL, loginGateway, realAy, Releases, ROOT, Sandbox, writeStackManifest, type Shas } from "./helpers";

setDefaultTimeout(180_000);

const on = existsSync(join(process.env.AY_SHIPYARD_SRC_DIR ?? join(ROOT, ".."), "ay/go.mod"));
const boxes: Sandbox[] = [];
let rel: Releases;
const shas: Record<string, Shas> = {};

beforeAll(() => {
  if (!on) return;
  rel = new Releases();
  shas.gateway = rel.make("0.2.0", { binary: loginGateway });
  shas.gateway3 = rel.make("0.3.0", { binary: loginGateway });
  shas.bulkhead = rel.component("bulkhead", "0.3.0");
  shas.bulkhead3 = rel.component("bulkhead", "0.3.1", { gateway: "0.3.0" });
  shas.ay = rel.component("ay", "0.11.0", { binary: (v, a) => realAy(v, a)! });
  shas.old = rel.component("ay", "0.10.0");
});
afterAll(() => rel?.cleanup());
afterEach(() => {
  while (boxes.length) boxes.pop()!.cleanup();
});

function box(shell = "/bin/zsh"): Sandbox {
  const sb = new Sandbox();
  boxes.push(sb);
  sb.env.SHELL = shell;
  sb.env.TERM = "xterm-256color";
  return sb;
}

function args(sb: Sandbox, opts: { gateway?: string; ay?: string } = {}): string[] {
  const gw = opts.gateway ?? "0.2.0";
  const ay = opts.ay ?? "0.11.0";
  const mf = writeStackManifest(join(sb.root, "m.txt"), {
    gateway: { version: gw, shas: gw === "0.2.0" ? shas.gateway : shas.gateway3 },
    bulkhead: gw === "0.2.0" ? { version: "0.3.0", shas: shas.bulkhead, gateway: gw } : { version: "0.3.1", shas: shas.bulkhead3, gateway: gw },
    ay: { version: ay, shas: ay === "0.11.0" ? shas.ay : shas.old },
  });
  return ["install", "--components", "gateway,bulkhead,ay", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), "--no-telemetry"];
}

// each step waits for a text, then types keys; "signed-in" ends the browser wait
type Step = [see: string, keys: string];
const EXPECT = `set timeout 60
set stty_init "rows 24 cols 80"
spawn {*}$argv
foreach p $env(TTY_SEE) a $env(TTY_KEYS) {
  expect {
    -exact $p {}
    timeout { exit 98 }
    eof { exit 98 }
  }
  sleep 0.2
  if {$a eq "signed-in"} { close [open $env(STUB_STATE)/signed-in w] } else { send -- $a }
}
expect {
  eof {}
  timeout { exit 97 }
}
catch wait r
exit [lindex $r 3]
`;

function onTty(sb: Sandbox, a: string[], steps: Step[], extra: Record<string, string> = {}) {
  const script = join(sb.root, "tty.exp");
  writeFileSync(script, EXPECT);
  const list = (n: 0 | 1) => steps.map((s) => `"${s[n].replace(/[[\]$"\\]/g, "\\$&").replaceAll("\r", "\\r").replaceAll("\x03", "\\003")}"`).join(" ");
  const r = Bun.spawnSync(["/usr/bin/expect", script, BASH, INSTALL, ...a], {
    cwd: sb.home,
    env: { ...sb.env, ...extra, TTY_SEE: list(0), TTY_KEYS: list(1) },
    // not pipes: the gateway started here outlives expect and would keep them open
    stdout: Bun.file(join(sb.root, "tty.out")),
    stderr: Bun.file(join(sb.root, "tty.err")),
  });
  const raw = readFileSync(join(sb.root, "tty.out"), "utf8") + readFileSync(join(sb.root, "tty.err"), "utf8");
  const out = raw.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[=>]|\x1b\][^\x07]*\x07|\r/g, "");
  return { code: r.exitCode ?? -1, out, raw };
}

const CLAUDE: Step[] = [
  ["Which account", "\r"],
  ["Waiting for the browser...", "signed-in"],
  ["Enter to save", "\r"],
  ["Add another account?", "n"],
];

const SHELLS: [string, string, string[]][] = [
  ["zsh", "/bin/zsh", [".zshrc"]],
  ["bash", "/bin/bash", [".bash_profile", ".bashrc"]],
  ["fish", "/opt/homebrew/bin/fish", [".config/fish/conf.d/ay-shipyard.fish"]],
];

describe.if(on)("first run", () => {
  for (const [name, shell, files] of SHELLS) {
    test(`${name}: questions, install, sign-in, PATH, uninstall`, () => {
      const sb = box(shell);
      const before = sb.snapshot();
      const r = onTty(sb, args(sb), CLAUDE);
      if (r.code !== 0) console.error(r.out);
      expect(r.code).toBe(0);
      // what comes first is a question, not the list of what will change
      expect(r.out.indexOf("Which account")).toBeLessThan(r.out.indexOf("gateway       "));
      expect(r.out).not.toContain("[y/N]");
      expect(r.out).not.toMatch(/\bsudo\b/);
      // the end is the command to type
      expect(r.out.trimEnd().split("\n").pop()!.trim()).toBe("ay-claude-acme");
      for (const f of files) expect(sb.read(f)).toContain("/.local/bin");
      expect(readdirSync(sb.home).filter((f) => /^\.(zshrc|bash|profile)/.test(f)).sort()).toEqual(files.filter((f) => !f.includes("/")).sort());
      expect(sb.read(".config/ay/config.yaml")).toContain("claude-acme:");
      expect(sb.read(".config/ay/config.yaml")).toContain("skip_permissions: true");

      const u = sb.run(["uninstall", "--yes", "--purge", "--force"]);
      if (u.code !== 0) console.error(u.all);
      expect(u.code).toBe(0);
      const left = diffSnapshots(before, sb.snapshot()).filter((l) => !/^(Library|\.config|\.local)(\/[a-zA-Z.]+)*: \(absent\) -> dir/.test(l) && !l.startsWith(": "));
      expect(left).toEqual([]);
    });
  }

  test("run twice with a sign-in both times: one account, nothing else changed", () => {
    const sb = box();
    expect(onTty(sb, args(sb), CLAUDE).code).toBe(0);
    const before = sb.snapshot(sb.h(".config"));
    const auth = sb.snapshot(sb.h(".ay-gateway"));
    const r = onTty(sb, [...args(sb), "--login", "claude"], [["Add another account?", "n"]]);
    if (r.code !== 0) console.error(r.out);
    expect(r.code).toBe(0);
    expect(r.out).toContain("This is already ay-claude-acme; its sign-in was renewed.");
    expect(diffSnapshots(before, sb.snapshot(sb.h(".config")))).toEqual([]);
    expect(diffSnapshots(auth, sb.snapshot(sb.h(".ay-gateway")))).toEqual([]);
  });

  test("an upgrade asks nothing and keeps the account", () => {
    const sb = box();
    expect(onTty(sb, args(sb), CLAUDE).code).toBe(0);
    const config = sb.read(".config/ay/config.yaml");
    const rc = sb.read(".zshrc");
    const r = onTty(sb, args(sb, { gateway: "0.3.0" }), [], { PATH: `${sb.h(".local/bin")}:${sb.env.PATH}` });
    if (r.code !== 0) console.error(r.out);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("Which account");
    expect(sb.read(".config/ay/config.yaml")).toBe(config);
    expect(sb.read(".zshrc")).toBe(rc);
  });

  test("leaving at the first question installs nothing", () => {
    const sb = box();
    const before = sb.snapshot();
    const r = onTty(sb, args(sb), [["Which account", "\x03"]]);
    expect(r.code).toBe(130);
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
  });

  test("Copilot on a company GitHub, chosen before the install", () => {
    const sb = box();
    const r = onTty(sb, args(sb), [
      ["Which account", "3"],
      ["github.com", "2"],
      ["Company address", "https://jane:s3cret@acme.ghe.com/login\r"],
      ["ABCD-1234", "signed-in"],
      ["Enter to save", "\r"],
      ["Add another account?", "n"],
    ]);
    if (r.code !== 0) console.error(r.out);
    expect(r.code).toBe(0);
    expect(r.out).toContain("https://acme.ghe.com/login/device");
    expect(sb.read(".config/ay/config.yaml")).toContain("host: acme.ghe.com");
    for (const f of readdirSync(sb.h("Library/Logs/ay-shipyard"))) expect(sb.read(`Library/Logs/ay-shipyard/${f}`)).not.toContain("s3cret");
  });

  test("--login copilot --host without a terminal", () => {
    const sb = box();
    writeFileSync(join(sb.state, "signed-in"), "");
    const bad = sb.run([...args(sb), "--yes", "--login", "copilot", "--host", "https://jane:s3cret@github.acme.com/x"]);
    expect(bad.code).toBe(3);
    expect(bad.err).toContain("only addresses like acme.ghe.com work");
    expect(bad.all).not.toContain("s3cret");
    expect(sb.exists(".local/bin/ay-gateway")).toBe(false);
    const r = sb.run([...args(sb), "--yes", "--login", "copilot", "--host", "ACME.ghe.com/login"]);
    if (r.code !== 0) console.error(r.all);
    expect(r.code).toBe(0);
    expect(sb.read(".config/ay/config.yaml")).toContain("host: acme.ghe.com");
    const wrong = sb.run([...args(sb), "--login", "claude", "--host", "acme.ghe.com"]);
    expect(wrong.code).toBe(2);
    expect(wrong.err).toContain("--host is only for --login copilot");
  });

  test("an ay without the setup command gets the plain questions", () => {
    const sb = box();
    const r = onTty(sb, args(sb, { ay: "0.10.0" }), [["Sign in to an account now?", "n\r"]]);
    if (r.code !== 0) console.error(r.out);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("Which account");
  });

  test("Claude Code missing: one question, installed, and the end says nothing more to do", () => {
    const sb = box();
    const f = join(sb.root, "claude-installer.sh");
    writeFileSync(f, `cp "${ROOT}/tests/stubs/claude" "${ROOT}/tests/stubs/_lib.sh" "$HOME/.local/bin/"\n`);
    const r = onTty(sb, args(sb), [CLAUDE[0], ["Claude Code", "\r"], ...CLAUDE.slice(1)], { PATH: sb.pathWithout("claude"), STUB_CLAUDE_INSTALLER: f });
    if (r.code !== 0) console.error(r.out);
    expect(r.code).toBe(0);
    expect(existsSync(sb.h(".local/bin/claude"))).toBe(true);
    expect(r.out.trimEnd().split("\n").pop()!.trim()).toBe("ay-claude-acme");
  });
});
