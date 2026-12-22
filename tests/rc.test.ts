import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Releases, Sandbox, sha256, writeManifest } from "./helpers";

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

function args(sb: Sandbox, ...more: string[]): string[] {
  const mf = writeManifest(join(sb.root, "m.txt"), "0.2.0", shas);
  return ["install", "--yes", "--no-service", "--components", "gateway", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url(), ...more];
}

const BLOCK = /# >>> ay-shipyard >>>\nexport PATH="\$HOME\/\.local\/bin:\$PATH"\n# <<< ay-shipyard <<<\n/;

describe("PATH block", () => {
  test("--yes without --modify-rc only prints the line", () => {
    const sb = box();
    const r = sb.run(args(sb));
    expect(r.code).toBe(0);
    expect(r.out).toContain('export PATH="$HOME/.local/bin:$PATH"');
    expect(sb.exists(".zshrc")).toBe(false);
  });

  test("--modify-rc adds one marked block to ~/.zshrc and a rerun does not add another", () => {
    const sb = box();
    writeFileSync(sb.h(".zshrc"), "alias ll='ls -l'\nexport EDITOR=vi\n");
    expect(sb.run(args(sb, "--modify-rc")).code).toBe(0);
    expect(sb.run(args(sb, "--modify-rc")).code).toBe(0);
    const rc = sb.read(".zshrc");
    expect(rc.match(/# >>> ay-shipyard >>>/g)?.length).toBe(1);
    expect(rc).toMatch(BLOCK);
    expect(rc.startsWith("alias ll='ls -l'\nexport EDITOR=vi\n")).toBe(true);
  });

  test("nothing is added when the bin dir is already on PATH", () => {
    const sb = box();
    const r = sb.run(args(sb, "--modify-rc"), { PATH: `${sb.h(".local/bin")}:${sb.env.PATH}` });
    expect(r.code).toBe(0);
    expect(sb.exists(".zshrc")).toBe(false);
  });

  test("uninstall removes the block and leaves every other byte as it was", () => {
    const sb = box();
    const original = "# mine\nalias ll='ls -l'\n\nexport EDITOR=vi\n";
    writeFileSync(sb.h(".zshrc"), original);
    expect(sb.run(args(sb, "--modify-rc")).code).toBe(0);
    // the user adds a line after the block; it must survive
    writeFileSync(sb.h(".zshrc"), sb.read(".zshrc") + "export LATER=1\n");
    expect(sb.run(["uninstall", "--yes"]).code).toBe(0);
    expect(sb.read(".zshrc")).toBe(original + "export LATER=1\n");
  });

  test("an rc file without a final newline is restored exactly", () => {
    const sb = box();
    writeFileSync(sb.h(".zshrc"), "export A=1");
    const before = sha256(sb.h(".zshrc"));
    expect(sb.run(args(sb, "--modify-rc")).code).toBe(0);
    expect(sb.read(".zshrc")).toContain("export A=1\n# >>> ay-shipyard >>>");
    expect(sb.run(["uninstall", "--yes"]).code).toBe(0);
    expect(sha256(sb.h(".zshrc"))).toBe(before);
  });

  test("an rc file the installer created is removed again", () => {
    const sb = box();
    expect(sb.run(args(sb, "--modify-rc")).code).toBe(0);
    expect(sb.exists(".zshrc")).toBe(true);
    expect(sb.run(["uninstall", "--yes"]).code).toBe(0);
    expect(sb.exists(".zshrc")).toBe(false);
  });

  test("bash users get ~/.bash_profile", () => {
    const sb = box();
    expect(sb.run(args(sb, "--modify-rc"), { SHELL: "/bin/bash" }).code).toBe(0);
    expect(sb.read(".bash_profile")).toMatch(BLOCK);
    expect(sb.exists(".zshrc")).toBe(false);
  });

  test("other shells only get the line printed", () => {
    const sb = box();
    const r = sb.run(args(sb, "--modify-rc"), { SHELL: "/usr/local/bin/fish" });
    expect(r.code).toBe(0);
    expect(r.out).toContain("Add this line");
    expect(sb.exists(".zshrc")).toBe(false);
  });

  test("a symlinked rc file is never written through", () => {
    const sb = box();
    const target = join(sb.root, "dotfiles-zshrc");
    writeFileSync(target, "export MANAGED=1\n");
    symlinkSync(target, sb.h(".zshrc"));
    const r = sb.run(args(sb, "--modify-rc"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("is a symlink");
    expect(readFileSync(target, "utf8")).toBe("export MANAGED=1\n");
  });
});
