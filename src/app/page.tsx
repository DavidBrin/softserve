"use client";
import { App } from "@/components/app";
// The only stand-in on this page. Replace createFake with a function that returns the real UiDeps.
import { createFake } from "./dev/ui/fake";

const create = () => createFake("live");

export default function Page() {
  return <App create={create} />;
}
