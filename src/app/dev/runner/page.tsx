"use client";
import { useEffect, useState } from "react";
import { createRunner, singleFile } from "@/lib/runner";

/** Exposes the runner to the browser tests. */
export default function RunnerPage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Object.assign(window, { softserve: { createRunner, singleFile } });
    setReady(true);
  }, []);
  return <main><p id="state">{ready ? "ready" : "loading"}</p><input id="host-input" aria-label="Host field" /></main>;
}
