import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getJudgeEmail, isJudgeEmail, JUDGE_DAILY_LIMIT, quotaLimits } from "../src/lib/judge.ts";

const CONFIG = { userDailyLimit: 40, userLifetimeLimit: 120, adminDailyLimit: 150 };

test("only the judges' address is the judges' account, and it can be turned off", () => {
  delete process.env.JUDGE_EMAIL;
  assert.equal(getJudgeEmail(), "judges@mudracoach.app");
  assert.equal(isJudgeEmail(" Judges@MudraCoach.app "), true);
  assert.equal(isJudgeEmail("judges@mudracoach.app.evil.example"), false);
  assert.equal(isJudgeEmail("xjudges@mudracoach.app"), false);
  assert.equal(isJudgeEmail(null), false);
  assert.equal(isJudgeEmail(""), false);
  process.env.JUDGE_EMAIL = "off";
  assert.equal(isJudgeEmail("judges@mudracoach.app"), false);
  assert.equal(isJudgeEmail(""), false);
  process.env.JUDGE_EMAIL = "Panel@Example.com";
  assert.equal(isJudgeEmail("panel@example.com"), true);
  assert.equal(isJudgeEmail("judges@mudracoach.app"), false);
  delete process.env.JUDGE_EMAIL;
});

test("the judges' account has no lifetime limit and sits outside the shared total; others keep their limits", () => {
  assert.deepEqual(quotaLimits({ isAdmin: false, isJudge: true }, CONFIG), { daily: JUDGE_DAILY_LIMIT, lifetime: null, exempt: true });
  assert.deepEqual(quotaLimits({ isAdmin: false, isJudge: false }, CONFIG), { daily: 40, lifetime: 120, exempt: false });
  assert.deepEqual(quotaLimits({ isAdmin: true, isJudge: false }, CONFIG), { daily: 150, lifetime: null, exempt: true });
  assert.ok(JUDGE_DAILY_LIMIT >= 500);
});

test("the limit check uses these rules, leaves the judges' calls out of the shared total, and gives no admin screens", () => {
  const usage = readFileSync("src/lib/usage.ts", "utf8");
  assert.equal(usage.match(/quotaLimits\(\{ isAdmin: Boolean\(user\.isAdmin\), isJudge: isJudgeEmail\(user\.email\) \}, QUOTA_CONFIG\)/g)?.length, 2);
  assert.match(usage, /<> \$3 AND LOWER\(COALESCE\(u\.email, ''\)\) <> \$8/);
  assert.match(usage, /getJudgeEmail\(\) \|\| "judge-exemption-off"/);
  assert.ok(!readFileSync("src/lib/auth.ts", "utf8").includes("Judge"));
});
