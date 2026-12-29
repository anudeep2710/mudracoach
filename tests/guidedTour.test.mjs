import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cardWidth, clamp, fitSpotlight, hasRoom, placeCallout, scrollDelta, spotlightRect, tailPaths, tourDone, tourDoneKey, TOUR_STEPS } from "../src/lib/tour.ts";

const PHONE = { w: 390, h: 844 };
const DESKTOP = { w: 1440, h: 900 };
const FILES = {
  "spotter-stage": "src/components/SpotterWorkspace.tsx",
  "language-picker": "src/components/AppShell.tsx",
  "voice-coach": "src/components/SpotterWorkspace.tsx",
  "scan-card": "src/components/ChartWorkspace.tsx",
  "dictate-log": "src/components/LogWorkspace.tsx",
};
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("the tour has five steps, in order, each tied to a real element on its screen", () => {
  assert.deepEqual(TOUR_STEPS.map((s) => s.id), Object.keys(FILES));
  assert.deepEqual(TOUR_STEPS.map((s) => s.tab), ["spotter", "spotter", "spotter", "chart", "log"]);
  for (const step of TOUR_STEPS) {
    assert.equal(step.selector, `[data-tour="${step.id}"]`);
    assert.ok(readFileSync(FILES[step.id], "utf8").includes(`data-tour="${step.id}"`), `${step.id} has no anchor`);
    assert.ok(step.title.length > 0 && step.title.length <= 60, step.title);
    assert.ok(step.body.length <= 220, `${step.id} is too long to read at a glance`);
  }
});

test("the tour can be replayed from the header, the search palette and Profile", () => {
  const shell = readFileSync("src/components/AppShell.tsx", "utf8");
  assert.equal(shell.match(/aria-label="Take a quick tour"/g)?.length, 2);
  assert.match(shell, /label: "Take the quick app tour"/);
  assert.match(readFileSync("src/components/ProfileWorkspace.tsx", "utf8"), /Replay app walkthrough/);
});

test("the done mark is kept per account, and blocked storage counts as done", () => {
  assert.equal(tourDoneKey("u1"), "mudra_tour_done_u1");
  assert.equal(tourDone("u1"), true); // no window here, as in a browser that refuses storage
});

test("the card stays 16 px inside the screen on a phone and on a desktop", () => {
  for (const viewport of [PHONE, DESKTOP]) {
    const card = { w: cardWidth(viewport.w), h: 250 };
    assert.ok(card.w <= viewport.w - 32);
    for (const target of [
      { x: 0, y: 0, w: 60, h: 40 },
      { x: viewport.w - 60, y: 0, w: 60, h: 40 },
      { x: 0, y: viewport.h - 40, w: 60, h: 40 },
      { x: viewport.w - 60, y: viewport.h - 40, w: 60, h: 40 },
      { x: 16, y: 300, w: viewport.w - 32, h: 200 },
      { x: -200, y: -50, w: viewport.w + 400, h: viewport.h + 100 },
    ]) {
      const p = placeCallout({ viewport, hole: spotlightRect(target, viewport), card });
      assert.ok(p.x >= 16 && p.x + card.w <= viewport.w - 16, `x ${p.x} for ${JSON.stringify(target)}`);
      assert.ok(p.y >= 16 && p.y + card.h <= viewport.h - 16, `y ${p.y} for ${JSON.stringify(target)}`);
    }
  }
});

test("the card never covers the highlighted part when one side has room", () => {
  const card = { w: 358, h: 250 };
  const cases = [
    [{ x: 16, y: 120, w: 358, h: 300 }, "below"],
    [{ x: 16, y: 480, w: 358, h: 300 }, "above"],
    [{ x: 250, y: 20, w: 120, h: 36 }, "below"],
  ];
  for (const [target, side] of cases) {
    const hole = spotlightRect(target, PHONE);
    const p = placeCallout({ viewport: PHONE, hole, card });
    assert.equal(p.side, side);
    assert.ok(!overlaps({ x: p.x, y: p.y, ...card }, hole));
    assert.ok(p.tail, "a stem points at the part");
  }
  // Desktop: a tall card in the right column gets the callout on its left; a sidebar row gets it beside or above.
  const tall = spotlightRect({ x: 1000, y: 150, w: 400, h: 620 }, DESKTOP);
  const beside = placeCallout({ viewport: DESKTOP, hole: tall, card: { w: 360, h: 250 } });
  assert.equal(beside.side, "left");
  assert.ok(!overlaps({ x: beside.x, y: beside.y, w: 360, h: 250 }, tall));
});

test("with no room on any side the card docks where it covers least, and with no element it sits in the middle", () => {
  const card = { w: 358, h: 250 };
  const full = spotlightRect({ x: 0, y: 60, w: 390, h: 760 }, PHONE);
  const docked = placeCallout({ viewport: PHONE, hole: full, card });
  assert.equal(docked.side, "over");
  assert.equal(docked.tail, null);
  const centred = placeCallout({ viewport: PHONE, hole: null, card });
  assert.equal(centred.side, "center");
  assert.equal(centred.x, 16);
  assert.equal(centred.y, (844 - 250) / 2);
  assert.equal(spotlightRect(null, PHONE), null);
  assert.equal(spotlightRect({ x: 0, y: 2000, w: 100, h: 100 }, PHONE), null);
});

test("the cut-out keeps 8 px of air and the stem is a closed curved shape", () => {
  assert.deepEqual(spotlightRect({ x: 100, y: 100, w: 50, h: 40 }, PHONE), { x: 92, y: 92, w: 66, h: 56 });
  assert.equal(clamp(5, 10, 20), 10);
  assert.equal(clamp(50, 10, 20), 20);
  const p = placeCallout({ viewport: PHONE, hole: { x: 92, y: 92, w: 66, h: 56 }, card: { w: 358, h: 250 } });
  const { fill, edge } = tailPaths(p.tail, p.side);
  assert.match(fill, /^M[\d.,-]+ Q[\d., -]+ Q[\d., -]+ Z$/);
  assert.ok(!edge.endsWith("Z"));
  assert.ok(!/NaN/.test(fill));
});

test("a part too tall for the phone is shown from its top, so the card fits underneath without covering it", () => {
  const card = { w: 358, h: 276 };
  const tall = spotlightRect({ x: 16, y: 68, w: 358, h: 605 }, PHONE);
  assert.equal(hasRoom(tall, PHONE, card), false);
  const shown = fitSpotlight(tall, PHONE, card);
  assert.equal(shown.y, tall.y);
  assert.ok(shown.h < tall.h && shown.h >= 96);
  const p = placeCallout({ viewport: PHONE, hole: shown, card });
  assert.equal(p.side, "below");
  assert.ok(!overlaps({ x: p.x, y: p.y, ...card }, shown));
  assert.ok(p.y + card.h <= 844 - 16);
  // A part that already leaves room is not cropped.
  const small = spotlightRect({ x: 16, y: 120, w: 358, h: 200 }, PHONE);
  assert.deepEqual(fitSpotlight(small, PHONE, card), small);
  assert.equal(fitSpotlight(null, PHONE, card), null);
});

test("the page scrolls a short part to the middle and a tall part to just under the top bar", () => {
  const card = { w: 358, h: 250 };
  assert.equal(scrollDelta({ x: 16, y: 700, w: 358, h: 100 }, PHONE, card, 56), 700 - (844 - 100) / 2);
  assert.equal(scrollDelta({ x: 16, y: 700, w: 358, h: 600 }, PHONE, card, 56), 700 - (56 + 8 + 4));
});
