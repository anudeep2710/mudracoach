import assert from "node:assert/strict";
import { test } from "node:test";
import { MISREAD_LABEL, MISREAD_SENTENCE, unreadSentence } from "../src/lib/labInsights.ts";
import { DEFAULT_LANGUAGE_CODE, getLanguageByCode, isEnglish, SUPPORTED_LANGUAGE_CODES } from "../src/lib/languages.ts";
import { cameraErrorKey, hasText, KEPT_ENGLISH, t, UI_ENGLISH } from "../src/lib/uiText.ts";
import { textProblem, uiTextProblems } from "../src/lib/uiTextCheck.ts";
import { UI_TEXT, UI_TEXT_FROM } from "../src/lib/uiTextList.ts";

test("a missing translation or language falls back to English", () => {
  assert.equal(t("save_set", "en-IN"), "Save set");
  assert.equal(hasText("save_set", "en-IN"), false);
  assert.equal(t("ask_save_reps", "xx", 8), "Save 8 reps before you stop?");
  assert.equal(t("save_set", "te-IN"), UI_TEXT["te-IN"].save_set);
  assert.match(t("ask_save_reps", "te-IN", 12), /12/);
  KEPT_ENGLISH["te-IN/save_set"] = "test";
  assert.equal(t("save_set", "te-IN"), "Save set");
  delete KEPT_ENGLISH["te-IN/save_set"];
});

test("every line is translated in all ten Indian languages, in its own script, and fits", () => {
  const indian = SUPPORTED_LANGUAGE_CODES.filter((code) => !isEnglish(code));
  assert.equal(indian.length, 10);
  assert.equal(uiTextProblems(indian, {}, {}).length, 10 * Object.keys(UI_ENGLISH).length - Object.keys(KEPT_ENGLISH).length);
  assert.deepEqual(uiTextProblems(SUPPORTED_LANGUAGE_CODES, UI_TEXT, UI_TEXT_FROM), []);
  for (const name of Object.keys(KEPT_ENGLISH)) assert.ok(name.split("/")[1] in UI_ENGLISH, name);
});

test("English is the last choice, needs no translation, and Hindi stays the default", () => {
  assert.equal(SUPPORTED_LANGUAGE_CODES.at(-1), "en-IN");
  assert.equal(getLanguageByCode("en-IN").name, "English");
  assert.deepEqual(uiTextProblems(["en-IN"], {}, {}), []);
  for (const key of Object.keys(UI_ENGLISH)) assert.equal(t(key, "en-IN"), UI_ENGLISH[key]);
  assert.equal(DEFAULT_LANGUAGE_CODE, "hi-IN");
  assert.equal(getLanguageByCode("xx").code, "hi-IN");
});

test("the check finds empty, foreign and too long lines, and a lost number", () => {
  assert.equal(textProblem("save_set", "te-IN", " "), "missing");
  assert.match(textProblem("save_set", "te-IN", "Save set"), /own script/);
  assert.match(textProblem("save_set", "te-IN", "సెట్ save"), /another script/);
  assert.match(textProblem("good_form", "te-IN", "స".repeat(23)), /23 characters/);
  assert.equal(textProblem("ask_save_reps", "hi-IN", "सहेजें?"), "number lost");
  assert.equal(textProblem("report_ai_read", "hi-IN", "AI ने पढ़ा।"), null);
});

test("the English lines are the ones the rest of the app uses", () => {
  assert.equal(UI_ENGLISH.report_misread, MISREAD_LABEL);
  assert.equal(UI_ENGLISH.report_some_misread, MISREAD_SENTENCE);
  assert.equal(t("report_unread", "en-IN", 2), unreadSentence({ droppedRows: 2 }));
  assert.equal(UI_ENGLISH.report_unread_one, unreadSentence({ droppedRows: 1 }));
  assert.equal(cameraErrorKey("The camera is in use by another app."), "camera_in_use");
  assert.equal(cameraErrorKey("Something else"), null);
});
