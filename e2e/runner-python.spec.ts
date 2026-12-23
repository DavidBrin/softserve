import { expect, test } from "@playwright/test";
import type { CheckResult, CliCheck, FileMap, Plan } from "../src/lib/types";
import { brief, open, using } from "./runner-fixtures";

test.beforeEach(({ page }) => open(page));

const APP: FileMap = {
  "main.py": `import argparse, json, sys
from pathlib import Path
from store import add, total

def main(argv):
    p = argparse.ArgumentParser(prog="notes")
    p.add_argument("command", choices=["add", "list", "echo", "crash", "spin", "exit"])
    p.add_argument("text", nargs="?")
    a = p.parse_args(argv)
    if a.command == "add":
        print("saved", add(a.text))
    elif a.command == "list":
        for line in json.loads(Path("notes.json").read_text()): print("-", line)
    elif a.command == "echo":
        print(input("name? ").upper(), sys.stdin.read().strip())
    elif a.command == "crash":
        return total(None)
    elif a.command == "spin":
        print("before")
        while True:
            pass
    else:
        sys.exit("bad thing")

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
`,
  "store.py": `import json
from pathlib import Path
seen = []
def add(text):
    f = Path("notes.json")
    notes = json.loads(f.read_text()) if f.exists() else []
    notes.append(text); seen.append(text)
    f.write_text(json.dumps(notes))
    return len(seen)
def total(items):
    return len(items)
`,
};
const once = (args: string[], stdoutContains: string[] = [], more: Partial<CliCheck["runs"][0]> = {}) => ({ args, stdin: "", stdoutContains, stderrContains: [], exitCode: 0, ...more });

test("command-line checks: files, stdin, exit codes, tracebacks", async ({ page }) => {
  const checks: CliCheck[] = [
    { name: "keeps notes", requirement: "R1", files: {}, runs: [once(["add", "milk"], ["saved 1"]), once(["add", "two words"], ["saved 1"]), once(["list"], ["- milk\n- two words"])] },
    { name: "starts empty", requirement: "R1", files: { "notes.json": `["seeded"]` }, runs: [once(["list"], ["- seeded"])] },
    { name: "reads stdin", requirement: "R2", files: {}, runs: [once(["echo"], ["name? ANA rest"], { stdin: "ana\nrest\n" })] },
    { name: "bad usage", requirement: "R3", files: {}, runs: [once(["zap"], [], { exitCode: 2, stderrContains: ["invalid choice", "usage: notes"] }), once(["exit"], [], { exitCode: 1, stderrContains: ["bad thing"] })] },
    { name: "wrong text", requirement: "R4", files: {}, runs: [once(["add", "x"], ["stored"])] },
    { name: "crash", requirement: "R5", files: {}, runs: [once(["crash"])] },
    { name: "leaves out", requirement: "R6", files: {}, runs: [once(["add", "tea"], ["saved 1"], { stdoutLacks: ["tea", "saved"] })] },
  ];
  const started = Date.now();
  const { r, first } = await using(page, async (lib, a) => {
    const runner = lib.createRunner(), t = performance.now();
    await runner.run({ "main.py": "def main(argv): pass" }, [], "");
    const first = performance.now() - t;
    return { r: await runner.cli(a.files, a.checks), first };
  }, { files: APP, checks });
  console.log(`[${test.info().project.name}] Pyodide ready and first run: ${Math.round(first)} ms; 7 CLI checks: ${Math.round(Date.now() - started - first)} ms`);
  expect(brief(r)).toEqual(["cli:keeps notes pass", "cli:starts empty pass", "cli:reads stdin pass", "cli:bad usage pass", "cli:wrong text fail assert", "cli:crash fail throw", "cli:leaves out fail assert"]);
  expect(r[6]!.detail).toContain(`stdout contains "saved", which must not be printed`);
  expect(r[6]!.detail).not.toContain(`stdout contains "tea"`);
  expect(r[4]!.detail).toContain(`python main.py add x\nProblem: stdout does not contain "stored"\nstdout: saved 1`);
  expect(r[5]!.detail).toContain(`File "store.py", line 11, in total`);
  expect(r[5]!.detail).toContain("TypeError: object of type 'NoneType' has no len()");
  expect(r[5]!.detail).not.toMatch(/job\d|<exec>/);
  expect(r[5]!.file).toBe("store.py");
});

test("a crash never counts as a reported error; a chosen exit code does", async ({ page }) => {
  const check = (name: string, args: string[], stderrContains: string[] = [], exitCode: number | null = 1): CliCheck => ({ name, requirement: "R1", files: {}, runs: [once(args, [], { exitCode, stderrContains })] });
  const [ran, dead] = await using(page, async (lib, a) => {
    const runner = lib.createRunner();
    return [await runner.cli({ "main.py": a.main }, a.checks), await runner.cli({ "main.py": "import nothing_here\ndef main(argv): return 1\n" }, a.checks.slice(0, 1))] as const;
  }, {
    main: `import sys
def main(argv):
    if argv[0] == "return": return 1
    if argv[0] == "exit": sys.exit("no such file")
    print(open(argv[0]).read())
`,
    checks: [check("missing file", ["gone.txt"]), check("named in stderr", ["gone.txt"], ["FileNotFoundError"]), check("any code", ["gone.txt"], ["gone.txt"], null), check("returned", ["return"]), check("exited", ["exit"], ["no such file"])],
  });
  expect(brief(ran)).toEqual(["cli:missing file fail throw", "cli:named in stderr fail throw", "cli:any code fail throw", "cli:returned pass", "cli:exited pass"]);
  expect(ran[0]!.detail).toContain("Problem: it ended with an uncaught exception");
  expect(brief(dead)).toEqual(["cli:missing file fail load"]);
});

test("unittest: causes, isolation between files, patched library functions", async ({ page }) => {
  const r = await using(page, (lib, a) => lib.createRunner().unit("python", a.files, a.tests), {
    files: APP, tests: {
      "tests/test_a.py": `import json, os, unittest
import store
class T(unittest.TestCase):
    def setUp(self): self.n = 1
    def test_R1_ok(self): self.assertEqual(store.add("x"), 1)
    def test_R2_differs(self): self.assertEqual([1, 2], [1, 3])
    def test_R3_raises(self): store.total(None)
    def test_R4_sub(self):
        for i in (1, 2):
            with self.subTest(i=i): self.assertEqual(i, 1)
    def test_R5_dirty(self):
        json.dumps = lambda *a: "broken"; os.environ["X"] = "1"; store.seen.append("left over")
`,
      "tests/test_b.py": `import json, os, unittest, store
from pathlib import Path
class T(unittest.TestCase):
    def test_R1_clean(self):
        self.assertEqual((json.dumps([1]), os.environ.get("X"), store.seen, Path("notes.json").exists()), ("[1]", None, [], False))
`,
      "tests/test_c.py": "from store import nothing\n",
      "tests/test_d.py": `import unittest
class T(unittest.TestCase):
    @classmethod
    def setUpClass(cls): raise ValueError("no setup")
    def test_R1_x(self): pass
`,
    },
  });
  expect(brief(r)).toEqual(["unit:test_R1_ok pass", "unit:test_R2_differs fail assert", "unit:test_R3_raises fail throw", "unit:test_R4_sub fail assert", "unit:test_R5_dirty pass", "unit:test_R1_clean pass", "unit:tests/test_c.py fail load", "unit:test_R1_x fail throw"]);
  expect(r.map((x) => x.testFile)).toEqual([...Array(5).fill("tests/test_a.py"), "tests/test_b.py", "tests/test_c.py", "tests/test_d.py"]);
  expect(r[1]!.detail).toContain("[1, 2] != [1, 3]");
  expect(r[1]!.requirement).toBe("R2");
  expect(r[2]!.file).toBe("store.py");
  expect(r[3]!.detail).toContain("i=2");
  expect(r[6]!.detail).toContain("cannot import name 'nothing'");
  expect(r[7]!.detail).toContain("no setup");
});

test("endless loops: named by line, finished results kept, recovery, and overlapping calls", async ({ page }) => {
  test.setTimeout(120_000);
  const got = await using(page, async (lib, a) => {
    const runner = lib.createRunner({ limits: { python: 14_000 } });
    // asked for together: a loop the interpreter can stop, one only termination can stop, and two harmless calls
    const [spin, hang, fine, ran] = await Promise.all([
      runner.run(a.files, ["spin"], ""),
      runner.unit("python", a.files, a.hang),
      runner.cli(a.files, a.checks),
      runner.run(a.files, ["add", "after"], ""),
    ]);
    return { spin, hang, fine, ran };
  }, {
    files: APP,
    hang: { "tests/test_h.py": `import re, unittest\nclass T(unittest.TestCase):\n    def test_R1_a(self): pass\n    def test_R2_hang(self): re.match(r"(a|a)*$", "a" * 60 + "b")\n    def test_R3_c(self): pass\n` },
    checks: [{ name: "one", requirement: "R1", files: {}, runs: [once(["add", "q"], ["saved 1"])] }, { name: "two", requirement: "R1", files: {}, runs: [once(["add", "q"], ["saved 1"])] }],
  });
  expect(got.spin.timedOut).toBe(true);
  expect(got.spin.stdout).toBe("before\n");
  expect(got.spin.stderr).toMatch(/File "main.py", line (20|21), in main/);
  expect(brief(got.hang as CheckResult[])).toEqual(["unit:test_R1_a pass", "unit:test_R2_hang fail timeout", "unit:test_R3_c skipped"]);
  expect(brief(got.fine)).toEqual(["cli:one pass", "cli:two pass"]);
  expect(got.ran).toMatchObject({ stdout: "saved 1\n", exitCode: 0, timedOut: false });
});

test("inspect: syntax, exports and imports; runaway recursion; no Python available", async ({ page }) => {
  const file = (path: string, names: string[]) => ({ path, purpose: "", pure: true, imports: [], requirements: [], exports: names.map((name) => ({ name, kind: "function" as const, signature: "", behaviour: "" })) });
  const plan: Plan = { approach: "", decisions: [], visualDirection: "", ui: [], files: [file("main.py", ["main"]), file("store.py", ["add", "remove"]), file("bad.py", []), file("gone.py", [])] };
  const { r, deep } = await using(page, async (lib, a) => {
    const runner = lib.createRunner();
    return { r: await runner.inspect("python", a.files, a.plan), deep: await runner.run({ "main.py": "def main(argv):\n    return main(argv)\n" }, [], "") };
  }, { plan, files: { ...APP, "bad.py": "def f(:\n  pass", "main.py": APP["main.py"] + "\nimport requests\nfrom store import nope\n" } });
  expect(brief(r)).toEqual(["static:bad.py fail load", "static:gone.py fail load", "static:main.py fail assert", "static:store.py fail assert"]);
  expect(r[0]!.detail).toContain("SyntaxError on line 1");
  expect(r[2]!.detail).toContain('imports "requests", which is neither');
  expect(r[2]!.detail).toContain('imports "nope" from store.py');
  expect(r[3]!.detail).toContain('"remove" is not defined');
  expect(deep.stderr).toContain("RecursionError");

  await page.route(/jsdelivr/, (route) => route.abort());
  const off = await using(page, (lib, f) => lib.createRunner({ limits: { load: 4000 } }).unit("python", f, { "tests/test_x.py": "" }), APP);
  expect(brief(off)).toEqual(["unit:tests/test_x.py skipped"]);
  expect(off[0]!.testFile).toBe("tests/test_x.py");
  expect(off[0]!.detail).toContain("Python could not be started");
});
