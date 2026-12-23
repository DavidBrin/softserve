/* The Python side: runs inside Pyodide, one job at a time, each job in its own folder with clean module state. */

export const PYODIDE = "https://cdn.jsdelivr.net/npm/pyodide@314.0.8/";

export const PYTHON = String.raw`
import ast, atexit, argparse, builtins, importlib, inspect, io, json, linecache, os, random, re, shutil, sys, tempfile, time, traceback, unittest
from js import __ss_emit

# our own copies: a program may patch these
_dumps, _loads, _now, _format = json.dumps, json.loads, time.perf_counter, traceback.format_exception
class RunnerTimeout(BaseException): pass
class OutputLimit(BaseException): pass

SOFT = 10.0
_deadline = [float("inf")]
_mon = sys.monitoring
_mon.use_tool_id(4, "softserve")
def _jump(code, start, end):
    if end < start and _now() > _deadline[0]:
        raise RunnerTimeout("ran for more than %g seconds without finishing" % SOFT)
_mon.register_callback(4, _mon.events.JUMP, _jump)
def _limit(on):
    _deadline[0] = _now() + SOFT if on else float("inf")
    _mon.set_events(4, _mon.events.JUMP if on else 0)

class _Out(io.BytesIO):
    def write(self, data):
        if self.tell() + len(data) > 400_000: raise OutputLimit("printed more than 400 KB")
        return super().write(data)
def _stream(): return io.TextIOWrapper(_Out(), encoding="utf-8", errors="backslashreplace", newline="", write_through=True)
def _text(stream):
    try: stream.flush()
    except BaseException: pass
    try: return stream.buffer.getvalue().decode("utf-8", "replace")
    except ValueError: return ""  # the program closed it

_real = (sys.stdin, sys.stdout, sys.stderr)
_count = 0
_base = None
def _remember():
    global _base
    _base = ({n: (m, dict(vars(m))) for n, m in sys.modules.items() if m is not None and hasattr(m, "__dict__") and n not in ("sys", "__main__")},
             list(sys.path), dict(os.environ), sys.getrecursionlimit())
def _reset():
    """Undo what a program did to the interpreter: modules, patched library functions, paths, environment, streams."""
    mods, path, env, depth = _base
    _limit(False)
    for name in list(sys.modules):
        if name not in mods and name not in ("sys", "__main__"): del sys.modules[name]
    for name, (mod, was) in mods.items():
        sys.modules[name] = mod
        now = vars(mod)
        if len(now) != len(was) or any(now.get(k, was) is not v for k, v in was.items()):
            for k in [k for k in now if k not in was]: del now[k]
            now.update(was)
    sys.path[:] = path; sys.argv = [""]
    os.environ.clear(); os.environ.update(env)
    sys.stdin, sys.stdout, sys.stderr = _real
    sys.setrecursionlimit(depth); sys.settrace(None); sys.setprofile(None)
    random.seed(); atexit._clear(); linecache.clearcache(); importlib.invalidate_caches()

def _folder(files):
    global _count
    _count += 1
    root = "/job%d" % _count
    for name, text in files.items():
        full = os.path.join(root, name)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8", newline="") as f: f.write(text.encode("utf-8", "replace").decode("utf-8"))
    os.makedirs(root, exist_ok=True)
    return root
def _enter(root, files):
    """A fresh process in all but name."""
    _reset()
    for extra in (root + "-home", root + "-tmp"): os.makedirs(extra, exist_ok=True)
    os.environ.update(HOME=root + "-home", TMPDIR=root + "-tmp"); tempfile.tempdir = None
    os.chdir(root); sys.path.insert(0, root)
    for top in {f.split("/")[0].removesuffix(".py") for f in files if f.endswith(".py")}: sys.modules.pop(top, None)  # project files win over the library
    sys.stdin, sys.stdout, sys.stderr = io.TextIOWrapper(io.BytesIO(b""), encoding="utf-8"), _stream(), _stream()
def _leave(root):
    _reset()
    os.chdir("/")
    for d in (root, root + "-home", root + "-tmp"): shutil.rmtree(d, ignore_errors=True)

def _trace(exc, root):
    """The traceback without the runner's and unittest's own frames, paths as in the project."""
    te = traceback.TracebackException.from_exception(exc)
    todo, seen = [te], set()
    while todo:
        t = todo.pop()
        if t is None or id(t) in seen: continue
        seen.add(id(t))
        keep = [f for f in t.stack if f.filename.startswith(root + "/")] or [f for f in t.stack if not re.search(r"<exec>|<frozen|/unittest/|/importlib/", f.filename)]
        t.stack[:] = keep[:3] + keep[-7:] if len(keep) > 10 else keep
        todo += [t.__cause__, t.__context__]
    text = "".join(te.format()).replace(root + "/", "").strip()
    return text.replace("RunnerTimeout", "Timeout") if len(text) < 6000 else text[:2500] + "\n...\n" + text[-3000:]
def _file(exc, root):
    names = [f.filename for f in traceback.extract_tb(exc.__traceback__) if f.filename.startswith(root + "/")]
    if isinstance(exc, SyntaxError) and (exc.filename or "").startswith(root + "/"): names.append(exc.filename)
    names = [n[len(root) + 1:] for n in names]
    return next((n for n in reversed(names) if not n.startswith("tests/")), None)

def _program(root, files, args, stdin):
    _enter(root, files)
    sys.stdin = io.TextIOWrapper(io.BytesIO(stdin.encode("utf-8", "replace")), encoding="utf-8")
    out, err = sys.stdout, sys.stderr
    sys.argv = ["main.py", *args]
    cause, code, file, note = None, 0, None, ""
    try:
        _limit(True)
        stage = "load"
        try:
            main = getattr(importlib.import_module("main"), "main", None)
            if main is None: raise AttributeError("main.py does not define main(argv)")
            stage = "throw"
            result = main(list(args))
        except SystemExit as e: result = e.code
        finally: _limit(False)
        if result is None: code = 0
        elif isinstance(result, int): code = int(result)
        else: code = 1; note = str(result) + "\n"
    except BaseException as e:
        _limit(False)
        cause = "timeout" if isinstance(e, (RunnerTimeout, OutputLimit)) else stage
        code, file, note = 124 if cause == "timeout" else 1, _file(e, root), _trace(e, root) + "\n"
    result = dict(stdout=_text(out), stderr=_text(err) + note, code=code, cause=cause, file=file)
    _reset()
    return result

class _Result(unittest.TestResult):
    def __init__(self, emit, root): super().__init__(); self.emit = emit; self.root = root; self.bad = None
    def startTest(self, t): super().startTest(t); self.bad = None; self.emit(t="start", key=t.id()); _limit(True)
    def _note(self, err, kind):
        _limit(False)
        e = err[1]
        if isinstance(e, (RunnerTimeout, OutputLimit)): kind = "timeout"
        found = dict(cause=kind, detail=_trace(e, self.root), file=_file(e, self.root))
        self.bad = self.bad or found
        return found
    def addFailure(self, t, err): self._note(err, "assert")
    def addError(self, t, err):
        found = self._note(err, "throw")
        if not isinstance(t, unittest.TestCase): self.emit(t="group", key=re.sub(r"^\w+ \((.*)\)$", r"\1", t.id()), bad=found)  # setUpClass or setUpModule
    def addSubTest(self, test, sub, err):
        if err is not None:
            found = self._note(err, "assert" if issubclass(err[0], test.failureException) else "throw")
            if not found["detail"].startswith("With "): found["detail"] = "With %s: %s" % (sub._subDescription(), found["detail"])
    def addSkip(self, t, why): self.emit(t="result", key=t.id(), skip=True, detail=str(why)); self.bad = "skip"
    def addUnexpectedSuccess(self, t): self.bad = dict(cause="assert", detail="expected this test to fail, but it passed", file=None)
    def stopTest(self, t):
        _limit(False); super().stopTest(t)
        if self.bad != "skip": self.emit(t="result", key=t.id(), bad=self.bad)

def _cases(suite):
    for t in suite:
        if isinstance(t, unittest.TestSuite): yield from _cases(t)
        else: yield t

def _unit(job, emit):
    files = {**job["files"], **job["tests"]}
    files.setdefault("tests/__init__.py", "")
    root = _folder(files)
    try:
        _enter(root, files)
        try:
            _limit(True)
            mod = importlib.import_module(job["path"][:-3].replace("/", "."))
            suite = unittest.TestLoader().loadTestsFromModule(mod)
        except BaseException as e:
            _limit(False)
            return emit(t="load", detail=_trace(e, root), file=_file(e, root))
        _limit(False)
        cases = list(_cases(suite))
        emit(t="plan", tests=[dict(key=c.id(), title=c._testMethodName) for c in cases])
        suite.run(_Result(emit, root))
        emit(t="end")
    finally: _leave(root)

def _cli(job, emit):
    root = _folder({**job["files"], **job["seed"]})
    try:
        for i, run in enumerate(job["runs"]):
            emit(t="start", i=i)
            r = _program(root, job["files"], run["args"], run["stdin"])
            emit(t="run", i=i, **r)
            if r["cause"] == "timeout": break
        emit(t="end")
    finally: _leave(root)

# ---- static checks ----
def _binds(tree):
    """Names a module defines at its top level, also inside if, try, with and loops."""
    names = {}
    def target(n):
        if isinstance(n, ast.Name): names[n.id] = "const"
        elif isinstance(n, (ast.Tuple, ast.List)): [target(x) for x in n.elts]
        elif isinstance(n, ast.Starred): target(n.value)
    def walk(body):
        for n in body:
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)): names[n.name] = "function"
            elif isinstance(n, ast.ClassDef): names[n.name] = "class"
            elif isinstance(n, ast.Assign): [target(t) for t in n.targets]
            elif isinstance(n, (ast.AnnAssign, ast.AugAssign)): target(n.target)
            elif isinstance(n, ast.TypeAlias): target(n.name)
            elif isinstance(n, ast.Import): names.update({(a.asname or a.name.split(".")[0]): "import" for a in n.names})
            elif isinstance(n, ast.ImportFrom): names.update({(a.asname or a.name): "import" for a in n.names})
            else:
                if isinstance(n, (ast.For, ast.AsyncFor)): target(n.target)
                if isinstance(n, (ast.With, ast.AsyncWith)): [target(i.optional_vars) for i in n.items if i.optional_vars]
                for part in ("body", "orelse", "finalbody"): walk(getattr(n, part, []) or [])
                for h in getattr(n, "handlers", []): walk(h.body)
                for c in getattr(n, "cases", []): walk(c.body)
    walk(tree.body)
    return names

def _inspect(job, emit):
    files, plan = job["files"], job["plan"]
    planned = {p["path"]: p["exports"] for p in plan["files"]}
    trees, errors = {}, {}
    for path, text in files.items():
        if path.endswith(".py"):
            try: trees[path] = ast.parse(text, path)
            except (SyntaxError, ValueError, RecursionError, MemoryError) as e: errors[path] = "SyntaxError%s: %s%s" % (" on line %s" % e.lineno if getattr(e, "lineno", None) else "", getattr(e, "msg", None) or e, "\n    " + e.text.strip() if getattr(e, "text", None) else "")
    dirs = {"/".join(p.split("/")[:i]) for p in files if p.endswith(".py") for i in range(1, p.count("/") + 1)}
    def find(dotted):
        base = dotted.replace(".", "/")
        for p in (base + ".py", base + "/__init__.py"):
            if p in files: return p
        return base if base in dirs else None
    results = []
    for path in sorted({p for p in files if re.search(r"\.(py|json)$", p)} | set(planned)):
        said = []
        if path not in files: said.append("The planned file is missing")
        elif path in errors: said.append(errors[path])
        elif path.endswith(".json"):
            try: json.loads(files[path])
            except ValueError as e: said.append("Not valid JSON: %s" % e)
        elif path in trees:
            tree = trees[path]; names = _binds(tree)
            star = any(isinstance(n, ast.ImportFrom) and any(a.name == "*" for a in n.names) for n in tree.body)
            for x in planned.get(path, []):
                if x["name"] not in names and not star: said.append('Planned %s "%s" is not defined at the top level' % (x["kind"], x["name"]))
                elif x["kind"] == "class" and names.get(x["name"]) == "function": said.append('"%s" is planned as a class but is a function' % x["name"])
            if path == "main.py" and names.get("main") is None and not star: said.append("main.py must define main(argv)")
            for n in ast.walk(tree):
                if isinstance(n, ast.Import):
                    for a in n.names:
                        top = a.name.split(".")[0]
                        if find(top) is None and top not in sys.stdlib_module_names: said.append('Line %d imports "%s", which is neither in the standard library nor a file in this project' % (n.lineno, a.name))
                        elif find(top) is not None and find(a.name) is None: said.append('Line %d imports "%s", but there is no such file' % (n.lineno, a.name))
                elif isinstance(n, ast.ImportFrom):
                    if n.level:
                        here = path.split("/")[:-1]
                        if n.level - 1 > len(here) or not here: said.append("Line %d uses a relative import that leaves the package" % n.lineno); continue
                        dotted = ".".join(here[:len(here) - n.level + 1] + ([n.module] if n.module else []))
                    else: dotted = n.module
                    top = dotted.split(".")[0]
                    if find(top) is None:
                        if top not in sys.stdlib_module_names: said.append('Line %d imports from "%s", which is neither in the standard library nor a file in this project' % (n.lineno, dotted))
                        continue
                    target = find(dotted)
                    if target is None: said.append('Line %d imports from "%s", but there is no such file' % (n.lineno, dotted)); continue
                    if target in errors: continue
                    have = _binds(trees[target]) if target in trees else {}
                    if any(isinstance(m, ast.ImportFrom) and any(a.name == "*" for a in m.names) for m in (trees[target].body if target in trees else [])): continue
                    for a in n.names:
                        if a.name != "*" and a.name not in have and find(dotted + "." + a.name) is None: said.append('Line %d imports "%s" from %s, which does not define it. It defines: %s' % (n.lineno, a.name, target, ", ".join(have) or "nothing"))
        results.append(dict(path=path, problems=said, load=path not in files or path in errors))
    emit(t="inspected", results=results)

def __ss_handle(text):
    job = _loads(text)
    def emit(**m): __ss_emit(_dumps({"job": job["job"], **m}))
    try: dict(unit=_unit, cli=_cli, inspect=_inspect)[job["kind"]](job, emit)
    except BaseException as e: emit(t="broken", detail="".join(_format(e))[-1500:])
    finally: _reset()
_remember()
`;

export const PYTHON_WORKER = String.raw`
const post = postMessage.bind(self);
let handle;
globalThis.__ss_emit = (text) => post(JSON.parse(text));
addEventListener("message", (e) => {
  try { handle(e.data) } catch (err) { post({ t: "fatal", detail: String(err).slice(0, 500) }) }
});
try {
  const { loadPyodide } = await import("PYODIDE_URLpyodide.mjs");
  const py = await loadPyodide({ indexURL: "PYODIDE_URL" });
  // Not in __main__, where a program could look; and once loaded, only this script may report.
  const space = py.globals.get("dict")(); space.set("__name__", "_softserve");
  py.runPython(PYTHON_CODE, { globals: space });
  handle = space.get("__ss_handle");
  delete globalThis.__ss_emit;
  for (let o = self; o; o = Object.getPrototypeOf(o)) delete o.postMessage;
  post({ t: "ready" });
} catch (e) { post({ t: "unavailable", detail: String(e).slice(0, 500) }) }
`.replaceAll("PYODIDE_URL", PYODIDE).replace("PYTHON_CODE", () => JSON.stringify(PYTHON));
