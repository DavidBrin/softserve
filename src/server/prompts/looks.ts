/**
 * Worked-out looks. The planner picks one by name; code hands the engineer the exact values, so the
 * look does not depend on how well a small model designs. Contrast is checked in tests/server/looks.test.ts.
 */
export interface Look {
  suits: string;
  colours: { page: string; surface: string; ink: string; muted: string; line: string; accent: string; onAccent: string; signal: string };
  fonts: { display: string; body: string };
  layout: string;
  detail: string;
}
const HUMANIST = `"Avenir Next", "Segoe UI", "Helvetica Neue", sans-serif`;
const ROUND = `ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
const NARROW = `"Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", sans-serif`;
const MONO = `ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
const BOOK = `Charter, "Iowan Old Style", Cambria, serif`;
const HEAVY = `"Arial Black", "Helvetica Neue", Impact, sans-serif`;

export const LOOKS: Record<string, Look> = {
  ledger: {
    suits: "money, budgets, splitting costs, invoices, tables of figures",
    colours: { page: "#e9f1ec", surface: "#f8fbf9", ink: "#13251c", muted: "#456054", line: "#a9c2b4", accent: "#0a6347", onAccent: "#ffffff", signal: "#a8321c" },
    fonts: { display: HUMANIST, body: HUMANIST },
    layout: "Left-aligned sheet up to 60rem. Rows separated by single ruled lines, never boxed. Labels on the left, figures right-aligned in one column with tabular-nums. The total sits last, under a double rule, at three times the body size.",
    detail: "A thin vertical margin rule in the accent colour runs the full height of the sheet, 3rem from its left edge.",
  },
  instrument: {
    suits: "calculators, converters, scalers, settings, anything with inputs and one computed result",
    colours: { page: "#cfd8dc", surface: "#f6f9fa", ink: "#142027", muted: "#43555f", line: "#93a4ad", accent: "#0b4fb3", onAccent: "#ffffff", signal: "#a3340c" },
    fonts: { display: NARROW, body: HUMANIST },
    layout: "Two panes side by side from 720px: controls on the left at about 40%, a dark readout (background ink, text surface) filling the right with the result in very large condensed figures. Stacked on phones with the readout first. Panes touch; corners are square to 4px.",
    detail: "The readout has a row of fine tick marks along its top edge, drawn with a repeating-linear-gradient.",
  },
  scoreboard: {
    suits: "timers, stopwatches, counters, scores, live status",
    colours: { page: "#0f1a17", surface: "#182823", ink: "#eef7f1", muted: "#9db8ab", line: "#35504a", accent: "#ffc94a", onAccent: "#1b1503", signal: "#ff8f73" },
    fonts: { display: MONO, body: HUMANIST },
    layout: "The main number is the page: clamp(5rem, 26vw, 16rem), tabular, set hard left with its label above. Choices form one horizontal strip of equal segments with shared borders; actions form a full-width bar at the bottom.",
    detail: "A single thick bar across the very top of the page fills or drains with progress in the accent colour.",
  },
  logbook: {
    suits: "habits, routines, streaks, journals, checklists, anything kept day by day",
    colours: { page: "#dfe9f2", surface: "#f7fafc", ink: "#10233b", muted: "#435a75", line: "#9db4cb", accent: "#b3271b", onAccent: "#ffffff", signal: "#8a4a00" },
    fonts: { display: HUMANIST, body: HUMANIST },
    layout: "Full-width rows, each one entry: a large tick target at the left edge, the name in bold at 1.25rem, the count or date in a fixed column at the right. The add field is the first row of the same list and looks like an empty line waiting to be filled. No outer card.",
    detail: "A finished row gets a stamped mark: a rotated outlined word or date in the accent colour, a few degrees off level.",
  },
  poster: {
    suits: "generators, pickers, quotes, single-question pages, playful one-button tools",
    colours: { page: "#ffd447", surface: "#fff3c4", ink: "#17130a", muted: "#574a1c", line: "#17130a", accent: "#17130a", onAccent: "#ffd447", signal: "#9c1c1c" },
    fonts: { display: HEAVY, body: HUMANIST },
    layout: "One oversized headline or result set tight at the top left, clamp(2.5rem, 11vw, 8rem), line-height 0.95, breaking over several lines. Controls sit in one row at the bottom left. Empty space on the right is deliberate. Thick 3px rules, square corners, no shadows.",
    detail: "The result enters by sliding up from behind the rule beneath it, in 200ms.",
  },
  kitchen: {
    suits: "recipes, food, home, shopping lists, plants, family planning",
    colours: { page: "#d8eadf", surface: "#fbfdfb", ink: "#1c2b25", muted: "#47604f", line: "#9fbfab", accent: "#a8321f", onAccent: "#ffffff", signal: "#80500a" },
    fonts: { display: ROUND, body: HUMANIST },
    layout: "Two unequal columns from 760px, about 3 to 5: what goes in on the left, what comes out on the right, as a sheet pinned over the page colour. Quantities are bold in their own narrow column so they can be read from across a room. Body text is at least 1.125rem.",
    detail: "The top edge of the right sheet is scalloped like a shelf liner, made with a radial-gradient mask.",
  },
  arcade: {
    suits: "games and puzzles",
    colours: { page: "#0c1c2c", surface: "#132b42", ink: "#eaf4ff", muted: "#9cb8d1", line: "#2f506e", accent: "#4be3a4", onAccent: "#04231a", signal: "#ff7a6b" },
    fonts: { display: MONO, body: HUMANIST },
    layout: "The playfield is as large as the viewport allows and is the only framed thing. Score, best and state sit on one line directly above it, like a cabinet marquee. Controls and keys sit on one line below.",
    detail: "The playfield has a faint grid in the line colour, and the frame flashes the accent colour once when points are scored.",
  },
  library: {
    suits: "notes, writing, reading, search, reference, flashcards, collections",
    colours: { page: "#eceff1", surface: "#ffffff", ink: "#1d272c", muted: "#4c5c65", line: "#b4c0c7", accent: "#7a3e00", onAccent: "#ffffff", signal: "#a11d33" },
    fonts: { display: BOOK, body: HUMANIST },
    layout: "An index and a page: a narrow list column on the left (18rem) on the page colour, the open item on the right on the surface colour, running to the top and bottom of the window. One column on phones. Item text is set in the display face at 1.2rem with lines under 70 characters.",
    detail: "The selected index entry has a tab that reaches out and joins the open page, sharing its background.",
  },
};

export const LOOK_CATALOGUE = Object.entries(LOOKS).map(([name, l]) => `  ${name}: ${l.suits}`).join("\n");

/** Finds the look named at the start of a visual direction, or anywhere in it as a fallback. */
export function findLook(direction: string): Look | null {
  const words = direction.toLowerCase().match(/[a-z]+/g) ?? [];
  const name = words.find((w) => Object.hasOwn(LOOKS, w));
  return name ? LOOKS[name]! : null;
}

export function lookBlock(direction: string): string {
  const look = findLook(direction);
  if (!look) return "";
  const c = look.colours;
  return `The look, already designed. Start styles.css with exactly these properties and use no other colours or fonts:
:root {
  --page: ${c.page}; --surface: ${c.surface}; --ink: ${c.ink}; --muted: ${c.muted}; --line: ${c.line};
  --accent: ${c.accent}; --on-accent: ${c.onAccent}; --signal: ${c.signal};
  --display: ${look.fonts.display};
  --body: ${look.fonts.body};
}
--muted is for secondary text, --line for rules and borders, --on-accent for text on --accent, --signal for errors and warnings.
Layout: ${look.layout}
Detail to include: ${look.detail}`;
}
