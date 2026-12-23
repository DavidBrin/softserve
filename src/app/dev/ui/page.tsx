"use client";
import { useMemo, useSyncExternalStore } from "react";
import { App } from "@/components/app";
import { createFake, SCENARIOS, type Scenario } from "./fake";

const none = () => () => {};

/** Every state of the interface: /dev/ui?state=partial. Add &speed=20 to hurry the script, &bare to hide the picker. */
export default function Page() {
  const search = useSyncExternalStore(none, () => window.location.search, () => null);
  const query = new URLSearchParams(search ?? "");
  const state = SCENARIOS.find((s) => s === query.get("state")) ?? "live";
  const speed = Number(query.get("speed")) || 1;
  const create = useMemo(() => () => createFake(state as Scenario, speed), [state, speed]);
  if (search === null) return null;
  return (
    <>
      {!query.has("bare") && (
        <label className="dev-picker">State <select value={state} onChange={(e) => { window.location.search = `?state=${e.target.value}`; }}>{SCENARIOS.map((s) => <option key={s}>{s}</option>)}</select></label>
      )}
      <App create={create} />
    </>
  );
}
