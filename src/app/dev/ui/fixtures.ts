import type { CheckResult, FileMap, Finding, Plan, Spec, TestSuite } from "@/lib/types";

/** Two small finished programs, used by the scripted engine. */
export interface Fixture {
  message: string; spec: Spec; plan: Plan; tests: TestSuite; files: FileMap; results: CheckResult[]; findings: Finding[];
}
const req = (id: string, statement: string, quote: string | null, assumption: string | null = null) => ({ id, statement, given: "the page is open", when: "it is used", then: statement, quote, assumption });
const pass = (id: string, requirement: string | null): CheckResult => ({ id, layer: id.split(":")[0] as CheckResult["layer"], name: id.replace(/^\w+:/, ""), requirement, status: "pass", cause: null, detail: "", file: null });

const splitJs = `/** Money is handled in whole cents so rounding is exact. */
export function toCents(text) {
  const clean = String(text).trim().replace(/[$,]/g, "");
  if (!/^\\d+(\\.\\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** Each person's share, rounded up so the bill is always covered. */
export function share(totalCents, tipPercent, people) {
  if (totalCents === null || people < 1) return null;
  const withTip = Math.round(totalCents * (100 + tipPercent) / 100);
  return Math.ceil(withTip / people);
}

export function format(cents) {
  return "$" + (cents / 100).toFixed(2);
}
`;
const mainJs = `import { toCents, share, format } from "./split.js";

const total = document.getElementById("total");
const people = document.getElementById("people");
const each = document.getElementById("each");
const problem = document.getElementById("problem");
let tip = 15;

function update() {
  const cents = toCents(total.value);
  const count = Number(people.value);
  const invalid = total.value !== "" && cents === null;
  problem.textContent = invalid ? "Type the total as a number, like 84.50." : "";
  const owed = share(cents, tip, count);
  each.textContent = owed === null ? "$0.00" : format(owed);
}

for (const button of document.querySelectorAll("#tips button")) {
  button.addEventListener("click", () => {
    tip = Number(button.dataset.tip);
    for (const other of document.querySelectorAll("#tips button")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    update();
  });
}
total.addEventListener("input", update);
people.addEventListener("input", update);
update();
`;
const css = `:root { font-family: system-ui, sans-serif; color: #1f2933; background: #f3f7f4; }
body { margin: 0; padding: 32px 20px; }
main { max-width: 380px; margin: 0 auto; }
h1 { font-size: 28px; margin: 0 0 24px; }
label { display: block; font-weight: 600; margin: 18px 0 6px; }
input { width: 100%; box-sizing: border-box; font: inherit; font-size: 20px; padding: 10px 12px; border: 1px solid #7b8794; border-radius: 6px; }
#tips { display: flex; gap: 8px; margin-top: 18px; }
#tips button { flex: 1; font: inherit; padding: 10px; border: 1px solid #7b8794; border-radius: 6px; background: #fff; }
#tips button[aria-pressed="true"] { background: #14532d; border-color: #14532d; color: #fff; }
#problem { color: #9b1c1c; min-height: 1.4em; }
#each { font-size: 44px; font-weight: 700; margin: 4px 0 0; }
`;
const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Bill splitter</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <main>
    <h1>Bill splitter</h1>
    <label for="total">Bill total</label>
    <input id="total" inputmode="decimal" placeholder="84.50" value="84.50">
    <p id="problem" role="alert"></p>
    <div id="tips" role="group" aria-label="Tip">
      <button data-tip="10" aria-pressed="false">10%</button>
      <button data-tip="15" aria-pressed="true">15%</button>
      <button data-tip="20" aria-pressed="false">20%</button>
    </div>
    <label for="people">People</label>
    <input id="people" type="number" min="1" value="4">
    <p>Each person pays</p>
    <p id="each">$0.00</p>
  </main>
  <script type="module" src="src/main.js"></script>
</body>
</html>
`;

export const WEB: Fixture = {
  message: "A page that splits a restaurant bill. I type the total, pick a tip of 10, 15 or 20 percent, and set how many people are paying. It shows what each person owes, rounded up to the cent, and tells me if the total is not a number.",
  spec: {
    title: "Bill splitter", slug: "bill-splitter", kind: "web",
    summary: "It works out what each person owes from a total, a tip and a head count, and updates as you type.",
    requirements: [
      req("R1", "The page must accept the bill total as typed text.", "I type the total"),
      req("R2", "The page must offer tips of 10, 15 and 20 percent, one at a time.", "pick a tip of 10, 15 or 20 percent"),
      req("R3", "The page must let the visitor set how many people are paying.", "set how many people are paying"),
      req("R4", "The page must show what each person owes, rounded up to the cent.", "rounded up to the cent"),
      req("R5", "The page must say so when the total is not a number.", "tells me if the total is not a number"),
      req("R6", "The page must update the share as soon as anything changes.", null, "The share updates while you type, with no button to press."),
      req("R7", "The page must accept totals with a dollar sign or commas.", null, "Amounts are in dollars and may include a dollar sign or commas."),
      req("R8", "The page must be usable on a phone screen.", null, "You will often use this at the table, on a phone."),
    ],
    edgeCases: [{ input: "a total of 0", expected: "each person owes $0.00" }],
    nonGoals: ["Splitting by item, so people can pay different amounts", "Currencies other than dollars"],
    questions: [
      { id: "q1", question: "Should the tip be worked out before or after tax?", why: "The two give different totals, and you did not mention tax.", options: ["On the total as typed", "Before tax, with a box for the tax amount"], defaultIndex: 0 },
      { id: "q2", question: "What should happen to the leftover cents?", why: "Rounding everyone up can collect a few cents too many.", options: ["Round everyone up", "One person pays the difference"], defaultIndex: 0 },
    ],
    decisions: [],
  },
  plan: {
    approach: "One pure module for money, one for the page.", visualDirection: "Large figures, green accent",
    decisions: [{ what: "Amounts are kept in whole cents.", why: "It avoids rounding errors.", alternative: "decimal numbers with rounding at the end." }],
    files: ["index.html", "styles.css", "src/split.js", "src/main.js"].map((path) => ({ path, purpose: ({ "index.html": "the page", "styles.css": "how it looks", "src/split.js": "money and rounding", "src/main.js": "connects the page to the sums" })[path] ?? "", pure: path === "src/split.js", exports: [], imports: [], requirements: ["R1"] })),
    ui: [{ id: "total", role: "textbox", purpose: "bill total" }],
  },
  tests: { files: { "tests/split.test.js": `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { share, toCents } from "../src/split.js";\n\ntest("R4 rounds each share up to the cent", () => {\n  assert.equal(share(10000, 0, 3), 3334);\n});\n\ntest("R7 accepts a dollar sign and commas", () => {\n  assert.equal(toCents("$1,204.50"), 120450);\n});\n` }, ui: [], cli: [] },
  files: { "index.html": html, "styles.css": css, "src/split.js": splitJs, "src/main.js": mainJs },
  results: [pass("boot:start", null), pass("unit:R4 rounds each share up to the cent", "R4"), pass("unit:R7 accepts a dollar sign and commas", "R7"), pass("ui:type a total", "R1"), pass("ui:pick each tip", "R2"), pass("ui:change the number of people", "R3"), pass("ui:type letters as the total", "R5"), pass("ui:share follows typing", "R6"), pass("ui:layout has no fixed width", "R8")],
  findings: [{ file: "src/main.js", quote: "const count = Number(people.value);", requirement: "R3", severity: "low", problem: "Half a person is accepted.", failure: "Typing 2.5 people gives a share for two and a half people." }],
};

const mainPy = `"""Totals a CSV of expenses by category."""
import argparse
import csv
import sys


def read_rows(lines):
    """Return (rows, problems). A row is (month, category, cents)."""
    rows, problems = [], []
    for number, row in enumerate(csv.DictReader(lines), start=2):
        try:
            cents = round(float(row["amount"]) * 100)
        except (TypeError, ValueError):
            problems.append(f"line {number}: bad amount {row['amount']!r}, skipped")
            continue
        rows.append((row["date"][:7], row["category"], cents))
    return rows, problems


def totals(rows, month=None):
    """Return (category, cents) pairs, largest first."""
    sums = {}
    for when, category, cents in rows:
        if month in (None, when):
            sums[category] = sums.get(category, 0) + cents
    return sorted(sums.items(), key=lambda item: (-item[1], item[0]))


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file")
    parser.add_argument("--month", help="only this month, as YYYY-MM")
    args = parser.parse_args(argv)
    try:
        with open(args.file, newline="", encoding="utf-8") as handle:
            rows, problems = read_rows(handle)
    except FileNotFoundError:
        print(f"No file called {args.file}", file=sys.stderr)
        return 1
    for problem in problems:
        print(problem, file=sys.stderr)
    for category, cents in totals(rows, args.month):
        print(f"{category:<12}{cents / 100:>10.2f}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
`;
export const PYTHON: Fixture = {
  message: "A Python command that reads a CSV file of expenses with date, category and amount columns, and prints the total for each category from largest to smallest. Add an option to show only one month. If a row has a bad amount, skip it and say which line it was.",
  spec: {
    title: "Expense totals", slug: "expense-totals", kind: "python",
    summary: "It adds up a CSV of expenses by category and prints the totals, largest first.",
    requirements: [
      req("R1", "The command must read a CSV file with date, category and amount columns.", "reads a CSV file of expenses"),
      req("R2", "The command must print the total for each category, largest first.", "from largest to smallest"),
      req("R3", "The command must show only one month when asked.", "Add an option to show only one month"),
      req("R4", "The command must skip a row with a bad amount and name its line.", "skip it and say which line it was"),
      req("R5", "The command must explain when the file does not exist.", null, "A missing file prints a message and exits with code 1."),
    ],
    edgeCases: [], nonGoals: ["Charts or spreadsheets", "Changing the CSV file"], questions: [], decisions: [],
  },
  plan: { approach: "One file.", visualDirection: "", decisions: [{ what: "The option is --month with a YYYY-MM value.", why: "It matches how the dates are written.", alternative: "separate year and month options." }], files: [{ path: "main.py", purpose: "the command", pure: false, exports: [], imports: [], requirements: ["R1"] }], ui: [] },
  tests: {
    files: { "tests/test_totals.py": `import unittest\nfrom main import totals\n\n\nclass Totals(unittest.TestCase):\n    def test_R2_largest_first(self):\n        rows = [("2026-01", "food", 100), ("2026-01", "rent", 900)]\n        self.assertEqual(totals(rows)[0][0], "rent")\n` },
    ui: [],
    cli: [{ name: "prints totals largest first", requirement: "R2", files: { "expenses.csv": "date,category,amount\n2026-01-03,food,41.20\n2026-01-09,rent,900\n2026-02-02,food,18.05\n2026-02-11,travel,abc\n" }, runs: [{ args: ["expenses.csv", "--month", "2026-01"], stdin: "", stdoutContains: ["rent"], stderrContains: [], exitCode: 0 }] }],
  },
  files: { "main.py": mainPy },
  results: [pass("static:main.py", null), pass("unit:R2 largest first", "R2"), pass("cli:prints totals largest first", "R2"), pass("cli:reads the three columns", "R1"), pass("cli:one month", "R3"), pass("cli:bad amount", "R4"), pass("cli:missing file", "R5")],
  findings: [],
};
