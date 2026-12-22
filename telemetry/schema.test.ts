// the payload contract install.sh sends; telemetry.test.ts checks real runs against validate()
import { describe, expect, test } from "bun:test";
import { KEYS, STEPS, validate } from "./src/schema";

const good = () => ({
  installer: "0.4.0",
  command: "install",
  components: { gateway: "0.2.1", bulkhead: "0.1.1", aybar: "0.1.0" },
  macos: "15.2",
  arch: "aarch64",
  result: "ok",
  failed_step: "",
  duration: "30-60s",
});

describe("payload schema", () => {
  const refused = (v: unknown) => typeof validate(v) === "string";

  test("accepts the documented shape", () => {
    expect(validate(good())).toEqual(good() as never);
    expect(refused({ ...good(), installer: "dev", command: "doctor", components: {} })).toBe(false);
    expect(refused({ ...good(), command: "upgrade", macos: "26.0.1", arch: "amd64", duration: "10m+" })).toBe(false);
    expect(refused({ ...good(), components: { ay: "other" }, macos: "other", arch: "other" })).toBe(false);
  });

  test("refuses unknown fields, wherever they are", () => {
    expect(refused({ ...good(), id: "abc" })).toBe(true);
    expect(refused({ ...good(), hostname: "mac" })).toBe(true);
    expect(refused({ ...good(), components: { gateway: "0.2.1", other: "1.0.0" } })).toBe(true);
    expect(refused({ ...good(), components: { gateway: { version: "0.2.1" } } })).toBe(true);
    expect(refused({ ...good(), __proto__: { x: 1 } })).toBe(true);
  });

  test("refuses a missing field", () => {
    for (const k of KEYS) {
      const v: Record<string, unknown> = good();
      delete v[k];
      expect(`${k} ${refused(v)}`).toBe(`${k} true`);
    }
  });

  test("refuses free text in every field", () => {
    const path = "/tmp/home/someone";
    for (const [k, bad] of [
      ["installer", path],
      ["installer", "0.4.0-rc1"],
      ["command", "status"],
      ["components", { gateway: path }],
      ["components", { gateway: "0.2.1-3-gabc1234" }],
      ["components", ["gateway"]],
      ["macos", "15.2 (24C101)"],
      ["arch", "arm64"],
      ["result", "error"],
      ["duration", "42"],
      ["installer", 4],
    ] as const) {
      expect(`${k} ${JSON.stringify(bad)} ${refused({ ...good(), [k]: bad })}`).toBe(`${k} ${JSON.stringify(bad)} true`);
    }
  });

  test("failed_step is empty on ok and a known step on failure", () => {
    expect(refused({ ...good(), failed_step: "preflight" })).toBe(true);
    expect(refused({ ...good(), result: "failed", failed_step: "" })).toBe(true);
    expect(refused({ ...good(), result: "failed", failed_step: "remove /tmp/x" })).toBe(true);
    for (const s of STEPS) expect(refused({ ...good(), result: "failed", failed_step: s })).toBe(false);
  });

  test("refuses non-objects", () => {
    for (const v of [null, [], "x", 1, true]) expect(refused(v)).toBe(true);
  });
});
