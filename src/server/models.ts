import type { Role } from "../lib/types";
import { SCHEMAS } from "./schemas";

export const STRONG = ["gemini-3.8-flash", "gemini-helium", "gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
export const FAST = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"];

export interface RoleConfig {
  ladder: string[];
  thinking: "low" | "medium";
  maxOutputTokens: number;
  /** Set for the roles that answer in JSON; the others return delimited text. */
  schema?: object;
}

/** Thinking counts against maxOutputTokens, so the caps are well above any expected answer. */
const ROLES: Record<Role, RoleConfig> = {
  spec: { ladder: FAST, thinking: "medium", maxOutputTokens: 16_384, schema: SCHEMAS.spec },
  plan: { ladder: STRONG, thinking: "low", maxOutputTokens: 24_576, schema: SCHEMAS.plan },
  tests: { ladder: FAST, thinking: "medium", maxOutputTokens: 32_768 },
  build: { ladder: STRONG, thinking: "low", maxOutputTokens: 65_536 },
  repair: { ladder: STRONG, thinking: "medium", maxOutputTokens: 65_536 },
  judge: { ladder: FAST, thinking: "medium", maxOutputTokens: 8_192, schema: SCHEMAS.judge },
  change: { ladder: STRONG, thinking: "medium", maxOutputTokens: 24_576, schema: SCHEMAS.change },
  edit: { ladder: STRONG, thinking: "medium", maxOutputTokens: 65_536 },
  review: { ladder: FAST, thinking: "medium", maxOutputTokens: 16_384, schema: SCHEMAS.review },
};

export function roleConfig(role: Role, strong: boolean): RoleConfig {
  return strong ? { ...ROLES[role], ladder: STRONG } : ROLES[role];
}
