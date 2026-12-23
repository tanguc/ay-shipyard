// skip_permissions in the ay config: true when the file is first written, false
// with --ask-permissions, never asked and never changed in a file that exists. Also the PATH question and
// what the end of the run says about starting ay
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASH, INSTALL, Releases, ROOT, Sandbox, type Shas, writeStackManifest } from "./helpers";

setDefaultTimeout(120_000);

let rel: Releases;
let gw: Shas;
let ay: Shas;
let ay2: Shas;
const boxes: Sandbox[] = [];

beforeAll(() => {
  rel = new Releases();
  gw = rel.make("0.2.0");
  ay = rel.component("ay", "0.9.0");
  ay2 = rel.component("ay", "0.10.0");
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

function args(sb: Sandbox, ...more: string[]): string[] {
  const mf = writeStackManifest(join(sb.root, "m.txt"), { gateway: { version: "0.2.0", shas: gw }, ay: { version: "0.9.0", shas: ay } });
  return ["install", "--components", "gateway,ay", "--no-claude-code", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), ...more];
}

function upgrade(sb: Sandbox, ...more: string[]): string[] {
  const a = args(sb, ...more);
  writeStackManifest(join(sb.root, "m.txt"), { gateway: { version: "0.2.0", shas: gw }, ay: { version: "0.10.0", shas: ay2 } });
  return a;
}

const EXPECT = `set timeout 60
log_user 1
spawn {*}$argv
foreach p $env(TTY_PROMPTS) a $env(TTY_ANSWERS) {
  expect {
    -exact $p { send -- "$a\\r" }
    timeout { exit 98 }
    eof { catch wait r; exit 98 }
  }
}
expect {
  eof {}
  timeout { exit 97 }
}
catch wait r
exit [lindex $r 3]
`;

const tcl = (items: string[]) => items.map((i) => `{${i}}`).join(" ");

function onTty(sb: Sandbox, a: string[], prompts: string[], answers: string[], extra: Record<string, string> = {}) {
  const script = join(sb.root, "tty.exp");
  writeFileSync(script, EXPECT);
  const r = Bun.spawnSync(["/usr/bin/expect", script, BASH, INSTALL, ...a], {
    cwd: sb.home,
    env: { ...sb.env, ...extra, TTY_PROMPTS: tcl(prompts), TTY_ANSWERS: tcl(answers) },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: r.exitCode ?? -1, out: r.stdout.toString() + r.stderr.toString() };
}

const CONFIG = ".config/ay/config.yaml";
const OFF = "Claude Code will run commands and edit files without asking. To change that, set skip_permissions: false in ~/.config/ay/config.yaml";
const ON = "Claude Code will ask before it runs commands or edits files.";
const onPath = (sb: Sandbox) => ({ PATH: `${sb.h(".local/bin")}:${sb.env.PATH}` });
const perms = (sb: Sandbox) => sb.read(CONFIG).match(/^skip_permissions:.*$/gm);

// the config of an install made before the key was written
function withoutKey(sb: Sandbox) {
  const old = sb.read(CONFIG).replace(/^skip_permissions:.*\n/m, "");
  writeFileSync(sb.h(CONFIG), old);
  const state = sb.h(".local/share/ay-shipyard/state");
  writeFileSync(state, sb.read(".local/share/ay-shipyard/state").replace(/^skip_permissions=.*\n/m, ""));
  return old;
}

describe("a new ay config", () => {
  test("skips the permission prompts without a question and says so once, on a terminal or not", () => {
    const tty = box();
    const r = onTty(tty, args(tty, "--no-login"), [], [], onPath(tty));
    expect(r.code).toBe(0);
    expect(perms(tty)).toEqual(["skip_permissions: true"]);
    expect(r.out.split(OFF).length).toBe(2);
    expect(r.out).not.toContain("[y/N]");
    const again = onTty(tty, args(tty, "--no-login"), [], [], onPath(tty));
    expect(again.code).toBe(0);
    expect(again.out).not.toContain("without asking");
    expect(again.out).toContain("nothing to do");
    for (const more of [["--yes"], []]) {
      const sb = box();
      const q = sb.run(args(sb, ...more));
      expect(q.code).toBe(0);
      expect(perms(sb)).toEqual(["skip_permissions: true"]);
      expect(q.out).toContain(OFF);
    }
  });

  test("--ask-permissions keeps the prompts", () => {
    const sb = box();
    const r = sb.run(args(sb, "--yes", "--ask-permissions"));
    expect(r.code).toBe(0);
    expect(perms(sb)).toEqual(["skip_permissions: false"]);
    expect(r.out).toContain(ON);
    expect(r.out).not.toContain(OFF);
  });

  test("the flag is for install only", () => {
    const sb = box();
    expect(sb.run(["doctor", "--ask-permissions"]).code).toBe(2);
  });

  test("the README says it in the quick start, outside the table", () => {
    const readme = readFileSync(join(ROOT, "README.md"), "utf8");
    const quick = readme.slice(readme.indexOf("## Quick start"), readme.indexOf("## What it installs"));
    const said = quick.split("\n").filter((l) => l.includes("without asking you") && !l.startsWith("|"));
    expect(said.length).toBe(1);
    expect(said[0]).toContain("--ask-permissions");
  });
});

describe("an ay config that exists", () => {
  test("an upgrade keeps it, and a value you changed since", () => {
    const sb = box();
    expect(sb.run(args(sb, "--yes")).code).toBe(0);
    expect(sb.run(upgrade(sb, "--yes")).code).toBe(0);
    expect(perms(sb)).toEqual(["skip_permissions: true"]);
    const mine = sb.read(CONFIG).replace("skip_permissions: true", "skip_permissions: false");
    writeFileSync(sb.h(CONFIG), mine);
    expect(sb.run(args(sb, "--yes")).code).toBe(0);
    expect(sb.read(CONFIG)).toBe(mine);
    expect(sb.exists(CONFIG + ".new")).toBe(false);
  });

  test("without the key it is left alone and the change is said once", () => {
    const sb = box();
    expect(sb.run(args(sb, "--yes")).code).toBe(0);
    const old = withoutKey(sb);
    const r = sb.run(upgrade(sb, "--yes"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("Claude Code now asks before it runs commands or edits files");
    expect(r.out).toContain("add skip_permissions: true");
    expect(sb.read(CONFIG)).toBe(old);
    expect(sb.run(upgrade(sb, "--yes")).out).not.toContain("now asks before");
  });

  test("--ask-permissions does not change it and says what to do", () => {
    const sb = box();
    expect(sb.run(args(sb, "--yes")).code).toBe(0);
    const r = sb.run(args(sb, "--yes", "--ask-permissions"));
    expect(r.code).toBe(0);
    expect(perms(sb)).toEqual(["skip_permissions: true"]);
    expect(r.out).toContain("only goes into a new ay config; set skip_permissions: false");
    expect(r.out).not.toContain(ON);
  });
});

describe("PATH at the end", () => {
  test("Enter on the PATH question adds the line, and the end says to open a new terminal", () => {
    const sb = box();
    const q = `Add ${sb.h(".local/bin")} to PATH in ${sb.h(".zshrc")}? [Y/n]`;
    const r = onTty(sb, args(sb, "--no-login"), [q], [""]);
    expect(r.code).toBe(0);
    expect(sb.read(".zshrc")).toContain('export PATH="$HOME/.local/bin:$PATH"');
    expect(r.out).toContain("open a new terminal and run `ay login`");
    // still true for a second run in the old terminal
    expect(sb.run(args(sb, "--yes")).out).toContain("open a new terminal and run `ay login`");
  });

  test("--yes changes no rc file, so nothing promises that a new terminal helps", () => {
    const sb = box();
    const r = sb.run(args(sb, "--yes"));
    expect(r.code).toBe(0);
    expect(sb.exists(".zshrc")).toBe(false);
    expect(r.out).not.toContain("new terminal");
    expect(r.out).toContain("full path until you add the line above");
    expect(r.out).toContain(`${sb.h(".local/bin/ay")} login`);
  });

  test("no to the PATH question says the same", () => {
    const sb = box();
    const r = onTty(sb, args(sb, "--no-login"), ["[Y/n]"], ["n"]);
    expect(r.code).toBe(0);
    expect(sb.exists(".zshrc")).toBe(false);
    expect(r.out).toContain("full path until you add the line above");
  });
});
