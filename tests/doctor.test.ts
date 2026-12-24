// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project
import { afterAll, afterEach, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { appendFileSync } from "node:fs";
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

function install(sb: Sandbox): void {
  const src = makeSources(join(sb.root, "src"));
  const mf = writeManifest(join(sb.root, "m.txt"), "0.2.0", shas);
  const r = sb.run(["install", "--yes", "--src-dir", src, "--components", "gateway,bulkhead,ay", "--port", String(sb.port), "--manifest", mf, "--release-base-url", rel.url()]);
  expect(r.code).toBe(0);
}

describe("doctor", () => {
  test("reports a healthy install", () => {
    const sb = box();
    install(sb);
    const r = sb.run(["doctor"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("ok    gateway 0.2.0");
    expect(r.out).toContain("ok    agent com.tanguc.ay-gateway loaded");
    expect(r.out).toContain(`ok    gateway answers /v1/models on port ${sb.port}`);
    expect(r.out).toContain("ok    signed:");
    expect(r.out).toContain("is not on PATH");
    expect(r.out).not.toContain("FAIL");
  });

  test("is read-only", () => {
    const sb = box();
    install(sb);
    const before = sb.snapshot();
    sb.clearCalls();
    expect(sb.run(["doctor"]).code).toBe(0);
    expect(sb.run(["status"]).code).toBe(0);
    expect(diffSnapshots(before, sb.snapshot())).toEqual([]);
    expect(sb.callsOf("launchctl").filter((l) => !l.startsWith("launchctl\tprint"))).toEqual([]);
    expect(sb.callsOf("codesign").filter((l) => l.includes("--force"))).toEqual([]);
    expect(sb.callsOf("sudo")).toEqual([]);
  });

  test("finds drift, a quarantine flag and an invalid plugin signature", () => {
    const sb = box();
    install(sb);
    appendFileSync(sb.h(".local/bin/ay"), "# patched\n");
    Bun.spawnSync(["/usr/bin/xattr", "-w", "com.apple.quarantine", "0081;00000000;Safari;", sb.h(".local/bin/ay-gateway")]);
    const r = sb.run(["doctor"], { STUB_CODESIGN_INVALID: "account-scope.dylib" });
    expect(r.code).toBe(1);
    expect(r.out).toContain(`FAIL  changed since install: ${sb.h(".local/bin/ay")}`);
    expect(r.out).toContain(`FAIL  quarantine flag set: ${sb.h(".local/bin/ay-gateway")}`);
    expect(r.out).toContain("FAIL  not validly signed:");
  });

  test("an edited config is only a warning", () => {
    const sb = box();
    install(sb);
    appendFileSync(sb.h(".config/ay-gateway/config.yaml"), "# note\n");
    const r = sb.run(["doctor"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("warn  changed since install:");
  });

  test("notices a stopped agent and a port nobody answers on", () => {
    const sb = box();
    install(sb);
    sb.stub("launchctl", ["bootout", "gui/501/com.tanguc.ay-gateway"]);
    const r = sb.run(["doctor"]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("FAIL  agent com.tanguc.ay-gateway not loaded");
    expect(r.out).toContain(`FAIL  nothing answers on port ${sb.port}`);
  });

  test("on a machine without an install it says so", () => {
    const sb = box();
    const r = sb.run(["doctor"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("has not installed anything");
  });

  test("warns about an external volume", () => {
    const sb = box();
    install(sb);
    const r = sb.run(["doctor"], { STUB_DF_MOUNT: "/Volumes/External" });
    expect(r.out).toContain("external volume");
  });
});

describe("status", () => {
  test("lists components, versions and agents", () => {
    const sb = box();
    install(sb);
    const r = sb.run(["status"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("components: gateway,bulkhead,ay");
    expect(r.out).toContain("gateway   0.2.0");
    expect(r.out).toContain(`port:       ${sb.port}`);
    expect(r.out).toContain("agent com.tanguc.ay-gateway: loaded");
  });

  test("without an install", () => {
    const sb = box();
    const r = sb.run(["status"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("has not installed anything");
    expect(sb.exists(".local")).toBe(false);
  });
});
