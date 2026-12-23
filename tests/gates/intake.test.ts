import { describe, expect, it } from "vitest";
import { checkRequest, readAttachment } from "@/lib/gates";

const enc = (s: string) => new TextEncoder().encode(s);
const one = (name: string, bytes: Uint8Array) => readAttachment([{ name, bytes }]);

describe("readAttachment", () => {
  it("reads utf-8 and drops a BOM", () => {
    expect(one("A.MD", new Uint8Array([0xef, 0xbb, 0xbf, ...enc("héllo")]))).toEqual({ ok: true, name: "A.MD", text: "héllo" });
  });
  it.each([
    ["a.exe", enc("x"), "wrong-type"],
    ["noext", enc("x"), "wrong-type"],
    ["a.txt", new Uint8Array(), "empty-file"],
    ["a.txt", enc("  \n "), "empty-file"],
    ["a.txt", new Uint8Array([0xff, 0xfe, 65, 0]), "not-text"],
    ["a.txt", new Uint8Array([65, 0, 66]), "not-text"],
    ["a.txt", new Uint8Array([0xc3, 0x28]), "not-text"],
    ["a.txt", new Uint8Array(200 * 1024 + 1).fill(65), "too-long"],
  ])("rejects %s (%#)", (name, bytes, problem) => {
    expect(one(name, bytes)).toMatchObject({ ok: false, problem });
  });
  it("rejects two files", () => {
    const f = { name: "a.txt", bytes: enc("x") };
    expect(readAttachment([f, f])).toMatchObject({ problem: "too-many-files" });
  });
  it("gives the count when too long", () => {
    const r = one("a.txt", enc("a".repeat(24_001)));
    expect(!r.ok && r.message).toContain("24,001");
  });
});

describe("checkRequest", () => {
  it("joins message and attachment", () => {
    expect(checkRequest(" build this ", "a timer app\r\nplease")).toEqual({ ok: true, request: "build this\n\na timer app\nplease" });
  });
  it("rejects empty, short and long", () => {
    expect(checkRequest("  ", null)).toMatchObject({ problem: "empty" });
    expect(checkRequest("hi", null)).toMatchObject({ problem: "too-short" });
    const r = checkRequest("a".repeat(20_000), "b".repeat(5_000));
    expect(r).toMatchObject({ problem: "too-long" });
    expect(!r.ok && r.message).toContain("25,002");
  });
});
