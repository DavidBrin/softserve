import { describe, expect, it } from "vitest";
import { checkSpec } from "@/lib/gates";
import { rawSpec, request } from "./fixtures";

const run = (s: unknown) => checkSpec(JSON.stringify(s), request);

describe("checkSpec", () => {
  it("accepts a fenced spec with prose and trailing commas", () => {
    const g = checkSpec("Here:\n```json\n" + JSON.stringify(rawSpec()).replace(/\}$/, ",}") + "\n```", request);
    expect(g.problems).toEqual([]);
    expect(g.value).toMatchObject({ slug: "to-do-list", decisions: [] });
  });
  it("renumbers ids and keeps references consistent", () => {
    const s = rawSpec();
    s.requirements[0]!.id = "R2";
    s.requirements[1]!.id = "R5";
    s.requirements[2]!.id = "R9";
    s.nonGoals = ["Sorting (see R5 and R9)"];
    const g = run(s);
    expect(g.value!.requirements.map((r) => r.id)).toEqual(["R1", "R2", "R3"]);
    expect(g.value!.nonGoals).toEqual(["Sorting (see R2 and R3)"]);
  });
  it("matches quotes loosely", () => {
    const s = rawSpec();
    s.requirements[0]!.quote = "“Users  can ADD items and delete them.”";
    s.requirements[1]!.quote = "to–do list!";
    expect(run(s).problems).toEqual([]);
  });
  it("rejects an invented quote and repairs one that has an assumption", () => {
    const s = rawSpec();
    s.requirements[0]!.quote = "sync to the cloud";
    expect(run(s).problems.join()).toMatch(/R1.*sync to the cloud/);
    (s.requirements[0] as { assumption: string | null }).assumption = "guess";
    expect(run(s).value!.requirements[0]).toMatchObject({ quote: null, assumption: "guess" });
  });
  it("names missing content", () => {
    const s = rawSpec();
    s.requirements[0]!.statement = "Adds items. TBD";
    s.requirements[1]!.given = "";
    const p = run(s).problems.join("\n");
    expect(p).toMatch(/R1.*must/);
    expect(p).toMatch(/R1.*TBD/);
    expect(p).toMatch(/R2.*given/);
  });
  it("does not treat a to-do app as a placeholder", () => {
    const s = rawSpec();
    s.title = "TODO: app";
    s.summary = "A todo list.";
    expect(run(s).problems).toEqual([]);
  });
  it("counts requirements after dropping duplicates", () => {
    const s = rawSpec();
    s.requirements.push({ ...s.requirements[0]!, id: "R4" });
    expect(run(s).value!.requirements).toHaveLength(3);
    s.requirements.length = 2;
    expect(run(s).value).toBeNull();
    expect(run(s).problems.join()).toContain("3 to 8");
  });
  it("trims questions and clamps the default", () => {
    const s = rawSpec();
    const q = { id: "x", question: "Colour?", why: "", options: ["red", "blue"], defaultIndex: 7 };
    s.questions = [q, q, { ...q, question: "B?" }, { ...q, question: "C?" }, { ...q, question: "D?" }];
    const v = run(s).value!;
    expect(v.questions).toHaveLength(3);
    expect(new Set(v.questions.map((x) => x.id)).size).toBe(3);
    expect(v.questions[0]!.defaultIndex).toBe(1);
  });
  it("reports unreadable JSON", () => {
    expect(checkSpec("nope", request)).toMatchObject({ value: null });
  });
});
