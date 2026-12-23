/** responseJsonSchema per JSON role. Every field is required: optional fields invite omissions and loops. */
const str = { type: "string" };
const strs = { type: "array", items: str };
const nullable = { type: ["string", "null"] };
const obj = (properties: Record<string, object>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const list = (items: object, minItems?: number, maxItems?: number) => ({
  type: "array", items, ...(minItems === undefined ? {} : { minItems }), ...(maxItems === undefined ? {} : { maxItems }),
});

const requirement = obj({ id: str, statement: str, given: str, when: str, then: str, quote: nullable, assumption: nullable });
const element = obj({ id: str, role: str, purpose: str });
const file = obj({
  path: str,
  purpose: str,
  pure: { type: "boolean" },
  exports: list(obj({ name: str, kind: { type: "string", enum: ["function", "class", "const"] }, signature: str, behaviour: str })),
  imports: list(obj({ from: str, names: strs })),
  requirements: strs,
});

export const SCHEMAS = {
  spec: obj({
    title: str,
    slug: str,
    kind: { type: "string", enum: ["web", "python"] },
    summary: str,
    requirements: list(requirement, 3, 8),
    edgeCases: list(obj({ input: str, expected: str })),
    nonGoals: strs,
    questions: list(obj({ id: str, question: str, why: str, options: strs, defaultIndex: { type: "integer" } }), 0, 3),
  }),
  plan: obj({
    approach: str,
    decisions: list(obj({ what: str, why: str, alternative: str }), 1, 4),
    visualDirection: str,
    ui: list(element),
    files: list(file, 2, 8),
  }),
  change: obj({
    cannot: str, summary: str, about: str,
    requirements: list(requirement), removedRequirements: strs,
    edgeCases: list(obj({ input: str, expected: str })), nonGoals: strs,
    visualDirection: str,
    ui: list(element), removedUi: strs,
    files: list(file), removedExports: strs, removedFiles: strs,
  }),
  judge: obj({ reason: str, upheld: { type: "boolean" } }),
  review: obj({
    findings: list(obj({
      file: str, quote: str, requirement: nullable, problem: str, failure: str,
      severity: { type: "string", enum: ["high", "low"] },
    })),
  }),
};
