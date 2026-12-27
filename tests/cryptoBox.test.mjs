import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { decryptField, encryptField, isEncryptionConfigured } from "../src/lib/cryptoBox.ts";

const KEY = "unit-test-key-".padEnd(40, "x");
console.error = () => {};
beforeEach(() => {
  process.env.APP_ENCRYPTION_KEY = KEY;
});

test("round trip, including Hindi and long text", () => {
  for (const text of ["a", "घुटने में दर्द", "line\nline", "x".repeat(20000)]) {
    const stored = encryptField(text);
    assert.match(stored, /^enc:v1:[\w-]+:[\w-]+:[\w-]+$/);
    assert.ok(!stored.includes(text) || text === "a");
    assert.deepEqual(decryptField(stored), { text, readable: true });
  }
});

test("the same text never encrypts the same way twice", () => assert.notEqual(encryptField("knee"), encryptField("knee")));
test("empty stays empty", () => assert.equal(encryptField(""), ""));

test("older plain text passes through", () => {
  for (const text of ["", "avoid deep squats", "enc: my note", "enc:v1:", "enc:v1:a:b:c"]) assert.deepEqual(decryptField(text), { text, readable: true });
});

test("without a key, or with a short one, text is stored as it is", () => {
  for (const key of [undefined, "", "short"]) {
    if (key === undefined) delete process.env.APP_ENCRYPTION_KEY;
    else process.env.APP_ENCRYPTION_KEY = key;
    assert.equal(isEncryptionConfigured(), false);
    assert.equal(encryptField("knee"), "knee");
  }
});

test("missing key, wrong key and damaged text are reported, never thrown", () => {
  const stored = encryptField("knee");
  const parts = stored.split(":");
  const flip = (s) => (s[0] === "A" ? "B" : "A") + s.slice(1);
  for (const i of [2, 3, 4]) {
    const bad = parts.map((p, n) => (n === i ? flip(p) : p)).join(":");
    assert.deepEqual(decryptField(bad), { text: "", readable: false }, `part ${i}`);
  }
  process.env.APP_ENCRYPTION_KEY = KEY + "different";
  assert.deepEqual(decryptField(stored), { text: "", readable: false });
  delete process.env.APP_ENCRYPTION_KEY;
  assert.deepEqual(decryptField(stored), { text: "", readable: false });
});
