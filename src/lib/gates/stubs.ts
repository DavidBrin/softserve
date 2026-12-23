import type { FileMap, Gates, Plan, PlannedExport } from "../types";

const SENTINEL = "__softserve_stub__";

const JS_HELPERS = {
  throwing: `const __fail = () => { throw new Error("stub: not written yet"); };
const __class = () => new Proxy(class {}, { construct: __fail, apply: __fail, get: (t, p) => (p === "prototype" ? t.prototype : __fail) });
const __value = () => new Proxy({}, { get: __fail, has: __fail, ownKeys: __fail });
`,
  sentinel: `const __S = "${SENTINEL}";
const __fn = () => __S;
const __any = (target) => new Proxy(target, { get: (t, p) => (p in t || typeof p === "symbol" || p === "then" ? t[p] : __fn) });
const __class = () => __any(class { constructor() { return __any(this); } });
`,
};

function jsExport(e: PlannedExport, mode: "throwing" | "sentinel"): string {
  if (e.kind === "class") return `export const ${e.name} = __class();`;
  if (e.kind === "const") return `export const ${e.name} = ${mode === "throwing" ? "__value()" : "__S"};`;
  const async = /\basync\b|Promise/.test(e.signature) ? "async " : "";
  return `export ${async}function ${e.name}() { ${mode === "throwing" ? "__fail();" : "return __S;"} }`;
}

/** The page the UI hollow check runs against: every planned id on an empty element of the right type. */
function shell(plan: Plan): string {
  const elements = plan.ui.map(({ id, role }) => {
    const r = role.toLowerCase();
    if (/checkbox/.test(r)) return `<input type="checkbox" id="${id}">`;
    if (/radio/.test(r) && !/group/.test(r)) return `<input type="radio" id="${id}">`;
    const tag = /button/.test(r) ? "button" : /textarea/.test(r) ? "textarea" : /input|textbox|field|slider|search|spinbutton/.test(r) ? "input"
      : /select|combobox|dropdown/.test(r) ? "select" : /list$|^list(?!item)/.test(r) ? "ul" : /form/.test(r) ? "form" : "div";
    return tag === "input" ? `<input id="${id}">` : `<${tag} id="${id}"></${tag}>`;
  });
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>stub</title><link rel="stylesheet" href="styles.css"></head>\n<body>\n${elements.join("\n")}\n<script type="module" src="src/main.js"></script>\n</body></html>\n`;
}

const PY_HELPERS = {
  throwing: `class _StubError(Exception):
    pass

def _fail(*a, **k):
    raise _StubError("stub: not written yet")

class _Meta(type):
    def __getattr__(cls, name):
        _fail()

class _Value:
    __getattr__ = __eq__ = __lt__ = __gt__ = __len__ = __iter__ = __getitem__ = __contains__ = __bool__ = __str__ = __int__ = __call__ = _fail
    __hash__ = object.__hash__
`,
  sentinel: `_SENTINEL = "${SENTINEL}"

def _fn(*a, **k):
    return _SENTINEL

class _Meta(type):
    def __getattr__(cls, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return _fn
`,
};

function pyExport(e: PlannedExport, mode: "throwing" | "sentinel"): string {
  const t = mode === "throwing";
  if (e.kind === "const") return `${e.name} = ${t ? "_Value()" : "_SENTINEL"}`;
  if (e.kind === "function") return `def ${e.name}(*a, **k):\n    ${t ? "_fail()" : "return _SENTINEL"}`;
  return `class ${e.name}(metaclass=_Meta):\n    def __init__(self, *a, **k):\n        ${t ? "_fail()" : "pass"}${t ? "" : "\n\n    def __getattr__(self, name):\n        if name.startswith('__'):\n            raise AttributeError(name)\n        return _fn"}`;
}

export const makeStubs: Gates["makeStubs"] = (plan, kind) => {
  const build = (mode: "throwing" | "sentinel") => {
    const out: FileMap = {};
    for (const f of plan.files) {
      if (f.path.endsWith(".js"))
        out[f.path] = f.exports.length ? `${JS_HELPERS[mode]}${f.exports.map((e) => jsExport(e, mode)).join("\n")}\n` : "export {};\n";
      else if (f.path === "main.py")
        // the CLI hollow check runs against a main that prints nothing
        out[f.path] = 'import sys\n\ndef main(*a, **k):\n    return None\n\nif __name__ == "__main__":\n    sys.exit(main(sys.argv[1:]))\n';
      else if (f.path.endsWith(".py")) out[f.path] = `${PY_HELPERS[mode]}\n${f.exports.map((e) => pyExport(e, mode)).join("\n\n")}\n`;
      else if (kind === "web" && f.path === "index.html") out[f.path] = shell(plan);
      else out[f.path] = f.path.endsWith(".json") ? "{}\n" : f.path.endsWith(".svg") ? '<svg xmlns="http://www.w3.org/2000/svg"/>\n' : "";
    }
    return out;
  };
  return { throwing: build("throwing"), sentinel: build("sentinel") };
};
