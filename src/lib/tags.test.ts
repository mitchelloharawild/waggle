import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newGroupId } from "@/lib/ids";
import {
  FINGERPRINT_LENGTH,
  groupFingerprint,
  matchGroupByFingerprint,
  scannedToken,
  sha256Hex,
} from "./tags";

const nodeSha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

describe("sha256Hex", () => {
  it("matches node:crypto for known vectors and assorted lengths", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    for (const len of [1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const s = "x".repeat(len);
      expect(sha256Hex(s)).toBe(nodeSha(s));
    }
    expect(sha256Hex("Ünïcødé 🧹")).toBe(nodeSha("Ünïcødé 🧹"));
  });
});

describe("groupFingerprint", () => {
  it("is deterministic, short hex, and differs between groups", () => {
    const a = newGroupId();
    const b = newGroupId();
    expect(groupFingerprint(a)).toBe(groupFingerprint(a));
    expect(groupFingerprint(a)).toMatch(new RegExp(`^[0-9a-f]{${FINGERPRINT_LENGTH}}$`));
    expect(groupFingerprint(a)).not.toBe(groupFingerprint(b));
  });

  it("is domain-separated (not a bare hash of the id) and never contains the id", () => {
    const id = newGroupId();
    expect(groupFingerprint(id)).not.toBe(nodeSha(id).slice(0, FINGERPRINT_LENGTH));
    expect(groupFingerprint(id)).not.toContain(id);
    expect(groupFingerprint(id)).toBe(nodeSha(`beekeep:group-fingerprint:v1:${id}`).slice(0, FINGERPRINT_LENGTH));
  });

  it("matches the right local group", () => {
    const ids = [newGroupId(), newGroupId(), newGroupId()];
    expect(matchGroupByFingerprint(groupFingerprint(ids[1]), ids)).toBe(ids[1]);
    expect(matchGroupByFingerprint(groupFingerprint(newGroupId()), ids)).toBeNull();
    expect(matchGroupByFingerprint(groupFingerprint(ids[0]), [])).toBeNull();
  });
});

describe("scannedToken", () => {
  it("accepts only this server's tag addresses", () => {
    const read = (text: string) => scannedToken(text, "https://bees.example");
    expect(read("https://bees.example/t/abc123def456")).toBe("abc123def456");
    expect(read(" https://bees.example/t/abc123def456/ ")).toBe("abc123def456");
    for (const other of [
      "https://bees.example.evil.test/t/abc123def456",
      "https://bees.example@evil.test/t/abc123def456",
      "http://bees.example/t/abc123def456",
      "https://bees.example/groups/abc123def456",
      "https://bees.example/t/abc/../../groups/x",
      "javascript:alert(1)",
      "/t/abc123def456",
      "014",
    ]) {
      expect(read(other)).toBeNull();
    }
  });
});
