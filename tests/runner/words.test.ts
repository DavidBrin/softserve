import { expect, it } from "vitest";
import { containsWords } from "@/lib/runner/words";

it.each([
  ["score: average: 20", "age", false],
  ["age: 3, average: 20", "age", true],
  ["15 left", "5", false],
  ["5 left", "5", true],
  ["total $5.00", "$5", true],
  ["naïveté", "té", false],
  ["a,b\nname,age", "name", true],
  ["anything", "", false],
])("%j contains %j as words: %s", (text, part, want) => expect(containsWords(text, part)).toBe(want));
