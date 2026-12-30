import { test } from "node:test";
import assert from "node:assert/strict";
import { checkedRegions } from "./regions.ts";
const box = { left: 0, top: 0, right: 500, bottom: 1000 };
const pair = { count: 2, uncertain: false, boxes: [box, { ...box, left: 500, right: 1000 }] };
test("edge-safe mapping on portrait and rotated canvases, touching is allowed", () => {
  assert.deepEqual(checkedRegions(pair, 651, 970), [
    [0, 0, 326, 970],
    [325, 0, 651, 970],
  ]);
  assert.deepEqual(checkedRegions(pair, 970, 651), [
    [0, 0, 485, 651],
    [485, 0, 970, 651],
  ]);
  assert.deepEqual(checkedRegions({ count: 0, uncertain: true, boxes: [] }, 800, 600), []);
});
test("no pixel out of range, unknown payload, duplicate, overlap, tiny area or silent truncation", () => {
  for (const patch of [
    { left: -1 },
    { right: 1001 },
    { top: NaN },
    { bottom: Infinity },
    { top: 1.5 },
    { bottom: 5 },
    { left: 600 },
    { right: 501 },
    { url: "https://invalid.invalid" },
    { polygon: [0, 1, 2] },
  ])
    assert.throws(() =>
      checkedRegions({ ...pair, boxes: [{ ...box, ...patch }, pair.boxes[1]] }, 720, 900),
    );
  for (const bad of [
    { count: 1 },
    { boxes: [box, box] },
    { count: 11, boxes: Array(11).fill(box) },
    { private: "hidden" },
  ])
    assert.throws(() => checkedRegions({ ...pair, ...bad }, 720, 900));
  assert.throws(() => checkedRegions(pair, 1280, 1280));
});
