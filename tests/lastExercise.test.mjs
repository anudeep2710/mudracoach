import assert from "node:assert/strict";
import { test } from "node:test";
import { lastExercise, rememberExercise } from "../src/lib/lastExercise.ts";

test("the last chosen movement is remembered, and a bad or missing value is ignored", () => {
  const store = new Map();
  globalThis.window = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
  try {
    assert.equal(lastExercise(), null);
    rememberExercise("Pushup");
    assert.equal(lastExercise(), "Pushup");
    store.set([...store.keys()][0], "Handstand");
    assert.equal(lastExercise(), null);
    globalThis.window = {};
    assert.equal(lastExercise(), null);
    assert.doesNotThrow(() => rememberExercise("Squat"));
  } finally {
    delete globalThis.window;
  }
});
