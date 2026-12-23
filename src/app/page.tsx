"use client";
import { App } from "@/components/app";
import type { UiDeps } from "@/components/deps";
import { createCallStep } from "@/lib/client";
import { createEngine, createStore, verdict, zipFolder } from "@/lib/engine";
import { gates } from "@/lib/gates";
import { createRunner, singleFile } from "@/lib/runner";

const create = (): UiDeps => {
  const runner = createRunner();
  const store = createStore();
  const engine = createEngine({ gates, call: createCallStep(), runner, store, singleFile });
  return {
    engine, store, verdict, zipFolder,
    preview: (files) => runner.preview(files),
    run: (files, args, stdin) => runner.run(files, args, stdin),
    readAttachment: gates.readAttachment,
    checkRequest: gates.checkRequest,
    dispose: () => runner.dispose(),
  };
};

export default function Page() {
  return <App create={create} />;
}
