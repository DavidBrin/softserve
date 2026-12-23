/**
 * Does text contain part as whole words? Used by the checks that something must NOT appear, where a plain
 * search raises false alarms: "age" is inside "average", "5" is inside "15". page-harness.ts has the same rule.
 */
export function containsWords(text: string, part: string): boolean {
  if (!part) return false;
  const letter = /[\p{L}\p{N}_]/u;
  for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) {
    const end = i + part.length;
    const joinedBefore = i > 0 && letter.test(text[i - 1]!) && letter.test(part[0]!);
    const joinedAfter = end < text.length && letter.test(text[end]!) && letter.test(part.at(-1)!);
    if (!joinedBefore && !joinedAfter) return true;
  }
  return false;
}
