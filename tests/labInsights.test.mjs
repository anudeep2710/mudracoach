import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isMisread, normalizeInsights, outOfRange, suggestionMessages, unreadSentence, verifyRows } from "../src/lib/labInsights.ts";

/** Checks a report whose rows the model copied exactly. */
const check = (report, rows = report.split("\n").map((l) => [...l.split(" | "), ""])) => verifyRows({ rows }, report);
const states = (r) => Object.fromEntries(r.results.map((x) => [x.test, x.status]));

test("a test whose name sits inside another test's name keeps its own row", () => {
  const blood = check(
    "Hemoglobin | 8.2 | g/dL | 13.0 - 17.0\nMean Corpuscular Hemoglobin (MCH) | 28.4 | pg | 27 - 32\nMean Corpuscular Hemoglobin Concentration | 33.1 | g/dL | 31.5 - 34.5\nCreatinine | 3.4 | mg/dL | 0.7 - 1.3\nBUN / Creatinine ratio | 14 | ratio | 10 - 20\nCholesterol | 262 | mg/dL | < 200\nHDL Cholesterol | 38 | mg/dL | > 40\nGlycated Hemoglobin (HbA1c) | 9.8 | % | 4.0 - 5.6"
  );
  assert.equal(blood.droppedRows, 0);
  const s = states(blood);
  assert.equal(s.Hemoglobin, "low");
  assert.equal(s.Creatinine, "high");
  assert.equal(s.Cholesterol, "high");
  assert.equal(s["Mean Corpuscular Hemoglobin (MCH)"], "normal");
  assert.equal(check("MCH | 24.1 | pg | 27 - 32\nMCHC | 30.2 | g/dL | 31.5 - 34.5").droppedRows, 0);
  // The same without table borders.
  assert.equal(check("Hemoglobin 8.2 g/dL 13.0 - 17.0\nMean Corpuscular Hemoglobin 28.4 pg 27 - 32", [["Hemoglobin", "8.2", "g/dL", "13.0 - 17.0", ""]]).results[0].status, "low");
});

test("spelling variants match", () => {
  for (const [printed, said] of [
    ["Haemoglobin", "Hemoglobin"], ["Hemoglobin (Hb)", "Haemoglobin"], ["Serum creatinine", "Creatinine"], ["Creatinine, Serum", "Serum Creatinine"],
    ["S. Creatinine", "Creatinine"], ["Total cholesterol", "Cholesterol"], ["Cholesterol, Total", "Total Cholesterol"], ["Glycated Haemoglobin (HbA1c)", "HbA1c"],
  ]) {
    const r = check(`${printed} | 9.1 | mg/dL | 1 - 2`, [[said, "9.1", "mg/dL", "1 - 2", ""]]);
    assert.equal(r.droppedRows, 0, `${printed} / ${said}`);
    assert.equal(r.results[0].status, "high");
  }
});

test("rows that cannot be read are counted and named", () => {
  const report = "Hemoglobin | 8.2 | g/dL | 13.0 - 17.0\nPotassium | 7.1 | mmol/L | 3.5 - 5.1\nNormal | 5 | % | 1 - 6\nSodium | 139 | mmol/L | 136 - 145";
  const r = check(report, [["Hemoglobin", "9.9", "g/dL", "13.0 - 17.0", ""], ["Sodium", "139", "mmol/L", "136 - 145", ""]]);
  assert.deepEqual(r.unreadTests, ["Hemoglobin", "Potassium"]); // a wrong number, and a row the model left out
  assert.equal(unreadSentence(r), "We could not read 2 results. Check the paper. Not read: Hemoglobin, Potassium.");
  // A row returned under another name is counted once, by its printed name.
  assert.deepEqual(check("SGPT | 31 | U/L | 7 - 35", [["Alanine transaminase", "31", "U/L", "7 - 35", ""]]).unreadTests, ["SGPT"]);
  // Names survive saving and reopening.
  assert.deepEqual(normalizeInsights(JSON.parse(JSON.stringify(r))).unreadTests, r.unreadTests);
  assert.equal(unreadSentence({ droppedRows: 1 }), "We could not read 1 result. Check the paper.");
  assert.equal(unreadSentence({ droppedRows: 0 }), "");
});

test("the poor photo's impossible values are marked and kept out of advice", () => {
  const saved = JSON.parse(readFileSync(new URL("./fixtures/poor-photo-insights.json", import.meta.url), "utf8"));
  const insights = normalizeInsights(saved);
  const misread = insights.results.filter(isMisread).map((r) => r.test);
  assert.deepEqual(misread, ["Fasting blood glucose", "HbA1c", "Vitamin D (25-OH)", "Vitamin B12", "TSH", "Serum creatinine", "Uric acid"]);
  assert.deepEqual(outOfRange(insights.results).map((r) => r.test), ["Haemoglobin", "Total cholesterol", "LDL cholesterol", "HDL cholesterol"]);
  const advice = [...insights.improve, ...insights.exercises, ...insights.tips];
  assert.ok(advice.length > 0);
  assert.ok(advice.every((a) => !/glucose|hba1c|vitamin|creatinine/i.test(a.basedOn)));
  assert.deepEqual(insights.askDoctor, ["Total cholesterol 232 mgdL और LDL cholesterol 151 mgdL के लिए डाइट में क्या बदलाव करें?"]);
  assert.doesNotMatch(suggestionMessages({ results: insights.results, profile: "", languageName: "Hindi" }).user, /HbA1c|glucose|Vitamin|creatinine/i);
});

test("dangerous but possible values, and other units, are not called misread", () => {
  for (const [t, value, unit, range] of [
    ["Hemoglobin", "3.1", "g/dL", "13 - 17"], ["Potassium", "7.1", "mmol/L", "3.5 - 5.1"], ["Fasting glucose", "480", "mg/dL", "70 - 100"], ["Platelet count", "12000", "/cumm", "150000 - 410000"],
    ["TSH", "100", "µIU/mL", "0.4 - 4.0"], ["CRP", "150", "mg/L", "< 5"], ["Serum creatinine", "12", "mg/dL", "0.7 - 1.3"], ["Glucose", "5.5", "mmol/L", "3.9 - 5.6"], ["Glucose", "5.5", "", "3.9 - 5.6"],
    ["HbA1c", "42", "mmol/mol", "20 - 42"], ["HbA1c", "14.8", "%", "4.0 - 5.6"], ["Hemoglobin", "132", "g/L", "130 - 170"], ["Creatinine", "88", "µmol/L", "60 - 110"], ["Vitamin D", "8", "ng/mL", "30 - 100"],
    ["Vitamin B12", "182", "pg/mL", "200 - 900"], ["Glucose, urine", "5", "mg/dL", "0 - 15"], ["Cholesterol / HDL ratio", "4.1", "", "0 - 5"], ["Glucose", "110", "mg%", "70 - 100"], ["INR", "8", "", "0.8 - 1.2"],
  ]) assert.equal(isMisread({ test: t, value, unit, range }), false, `${t} ${value} ${unit}`);
  for (const [t, value, unit, range] of [["HbA1c", "232", "%", "4.0 - 5.6"], ["Fasting glucose", "6.1", "mg/dL", "70 - 100"], ["Vitamin D", "14", "pg/mL", "30 - 100"], ["Hemoglobin", "108", "g/dL", ""], ["Uric acid", "31", "mg/dL", "2.6 - 6.0"], ["Serum calcium", "110", "mg/dL", "8.5 - 10.5"]])
    assert.equal(isMisread({ test: t, value, unit, range }), true, `${t} ${value} ${unit}`);
});
