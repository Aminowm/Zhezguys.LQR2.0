import { writeFileSync } from "node:fs";
import { loadPyodide } from "pyodide";
import { expect, it } from "vitest";
import { Runner } from "../sim/runner";
import { makeStory } from "./story";

it("the start page shows what the simulator really does", async () => {
  const runner = new Runner((await loadPyodide()) as any);
  const story = makeStory((job) => runner.run(job));
  if (process.env.UPDATE_STORY) writeFileSync(new URL("./story.gen.json", import.meta.url), JSON.stringify(story));
  const saved = (await import("./story.gen.json")).default;
  expect(story).toEqual(saved);
}, 90000);
