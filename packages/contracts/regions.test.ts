import { test } from "node:test";
import assert from "node:assert/strict";
import { checkedRegions } from "./regions.ts";
const slip = (x: number) => ({
  tl: { x: x + 120, y: 20 },
  tr: { x: x + 380, y: 100 },
  br: { x: x + 260, y: 980 },
  bl: { x, y: 900 },
});
const a = slip(5);
const verify = (...boxes: unknown[]) =>
  checkedRegions({ count: boxes.length, uncertain: false, boxes }, 1001, 721);
test("tilted receipts with intersecting extents, shared edge, vertex and fractional pixel positions", () => {
  assert.deepEqual(verify(a, slip(305), slip(605))[0], [125, 20, 385, 100, 265, 980, 5, 900]);
  const right = { tl: a.tr, tr: { x: 900, y: 100 }, br: { x: 820, y: 980 }, bl: a.br };
  verify(a, right);
  verify(a, { ...right, bl: { x: 600, y: 980 } });
  assert.throws(() => verify(a, { ...right, bl: { x: a.br.x - 1, y: 980 } }));
  assert.deepEqual(verify(), []);
});
test("reject crossing, concave, wrong order, repeated points, tiny, invalid and true overlap", () => {
  for (const patch of [
    { tl: a.tr },
    { tr: a.bl, bl: a.tr },
    { br: { x: 138, y: 330 } },
    { tr: a.br, br: a.tr },
    { tr: { x: 128, y: 22 } },
    { br: a.bl },
    { url: "unsafe" },
  ])
    assert.throws(() => verify({ ...a, ...patch }));
  for (const x of [-1, 1001, NaN, Infinity, 0.5, 1e20])
    assert.throws(() => verify({ ...a, tl: { x, y: 20 } }));
  assert.throws(() => verify(a, a));
  assert.throws(() => verify(a, slip(200)));
  assert.throws(() => verify(...Array(11).fill(a)));
  for (const patch of [{ count: 0 }, { private: true }, { boxes: [] }])
    assert.throws(() =>
      checkedRegions({ count: 1, uncertain: false, boxes: [a], ...patch }, 800, 600),
    );
  assert.throws(() => checkedRegions({ count: 1, uncertain: false, boxes: [a] }, 1280, 1280));
});
