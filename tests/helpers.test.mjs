import assert from "node:assert/strict";
import { test } from "node:test";
import { exerciseFromParam, keepScreen, screenHref, tabFromParam } from "../src/lib/deepLink.ts";
import { deviceName, maskIp } from "../src/lib/device.ts";
import { formatDate, formatTime, formatWhen, IST } from "../src/lib/format.ts";

test("device names", () => {
  const mozilla = "Mozilla/5.0 ";
  for (const [ua, want] of [
    [`${mozilla}(Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36`, "Chrome on Windows"],
    [`${mozilla}(Windows NT 10.0) Chrome/143.0 Safari/537.36 Edg/143.0`, "Edge on Windows"],
    [`${mozilla}(Linux; Android 15; Pixel 9) Chrome/143.0 Mobile Safari/537.36`, "Chrome on Android"],
    [`${mozilla}(iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1`, "Safari on iPhone"],
    [`${mozilla}(Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0`, "Firefox on Mac"],
    ["<script>alert(1)</script>", "Unknown device"], ["", "Unknown device"], [null, "Unknown device"],
  ]) assert.equal(deviceName(ua), want);
});

test("addresses are masked", () => {
  for (const [ip, want] of [
    ["203.0.113.9", "203.0.x.x"], ["::ffff:203.0.113.9", "203.0.x.x"], ["2401:4900:1c2b:1::1", "2401:4900:x"],
    ["::1", null], ["unknown", null], ["", null], [null, null], ["<b>", null],
  ]) assert.equal(maskIp(ip), want, String(ip));
});

test("screen links", () => {
  assert.equal(tabFromParam("scan"), "chart");
  for (const bad of [null, "", "nope", "constructor", "__proto__"]) assert.equal(tabFromParam(bad), "spotter");
  assert.equal(exerciseFromParam("surya namaskar"), "Surya Namaskar");
  assert.equal(exerciseFromParam("burpee"), null);
  assert.equal(screenHref("spotter", "Squat"), "/");
  assert.equal(screenHref("spotter", "Pushup"), "/?tab=spotter&exercise=Pushup");
  assert.equal(screenHref("chart", "Pushup"), "/?tab=scan");
  assert.equal(keepScreen(new URLSearchParams("auth=signin&tab=log&next=/x")).toString(), "tab=log");
});

test("dates", () => {
  const at = "2026-12-25T20:15:00.000Z";
  assert.equal(formatWhen(at, IST), "26 Dec, 01:45");
  assert.equal(formatTime("2026-12-25T18:30:00.000Z", IST), "00:00");
  assert.equal(formatDate(at, IST), "26 Dec 2026");
  assert.equal(formatWhen("bad"), "");
});
