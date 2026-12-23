import { describe, expect, it } from "vitest";
import { findLook, LOOKS, lookBlock } from "@/server/prompts/looks";

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe("looks", () => {
  it.each(Object.entries(LOOKS))("%s has readable colours", (_name, { colours: c }) => {
    for (const ground of [c.page, c.surface]) {
      expect(contrast(c.ink, ground)).toBeGreaterThan(7);
      expect(contrast(c.muted, ground)).toBeGreaterThan(4.5);
      expect(contrast(c.accent, ground)).toBeGreaterThan(4.5);
      expect(contrast(c.signal, ground)).toBeGreaterThan(4.5);
    }
    expect(contrast(c.onAccent, c.accent)).toBeGreaterThan(4.5);
  });
  it("finds the look a direction names", () => {
    expect(findLook("Ledger. The bill runs down the sheet.")).toBe(LOOKS.ledger);
    expect(findLook("Something calm and green.")).toBeNull();
    expect(lookBlock("arcade. Big board.")).toContain("--accent: #4be3a4");
    expect(lookBlock("")).toBe("");
  });
});
