const assert = require("node:assert/strict");
const test = require("node:test");
const {
  computeCenteredScrollFromRects,
  computeInitialScrollForRoot,
  computeFitViewport,
  isUsableViewportSize,
  shouldFollowCursor,
  hasSavedViewport,
  shouldResetViewportSession,
} = require("../../.tmp-tests/src/editor/domain/viewport.js");

test("viewport restores only after a user view has been saved", () => {
  assert.equal(hasSavedViewport({ x: 0, y: 0, zoom: 1, initialized: false }), false);
  assert.equal(hasSavedViewport({ x: 0, y: 0, zoom: 1, initialized: true }), true);
  assert.equal(hasSavedViewport({ x: 120, y: 0, zoom: 1 }), true);
});

test("shouldResetViewportSession resets only when the document session changes", () => {
  assert.equal(shouldResetViewportSession(null, "doc-1"), false);
  assert.equal(shouldResetViewportSession("doc-1", "doc-1"), false);
  assert.equal(shouldResetViewportSession("doc-1", "doc-2"), true);
  assert.equal(
    shouldResetViewportSession("doc-1:root-1", "doc-1:root-2"),
    true,
  );
});

test("isUsableViewportSize waits for a measurable viewport", () => {
  assert.equal(isUsableViewportSize({ width: 0, height: 600 }), false);
  assert.equal(isUsableViewportSize({ width: 800, height: 0 }), false);
  assert.equal(isUsableViewportSize({ width: 800, height: 600 }), true);
});

test("shouldFollowCursor ignores initial observation and initial positioning", () => {
  assert.equal(shouldFollowCursor(false, null, "root"), false);
  assert.equal(shouldFollowCursor(false, "root", "child"), false);
  assert.equal(shouldFollowCursor(true, null, "root"), false);
});

test("shouldFollowCursor follows only a cursor change after initial positioning", () => {
  assert.equal(shouldFollowCursor(true, "root", "root"), false);
  assert.equal(shouldFollowCursor(true, "root", "child"), true);
});

test("computeCenteredScrollFromRects centers the rendered target", () => {
  const scroll = computeCenteredScrollFromRects(
    { x: 1400, y: 600 },
    { left: 700, top: 420, width: 180, height: 34 },
    { left: 0, top: 70, width: 1200, height: 800 },
  );

  assert.deepEqual(scroll, { x: 1590, y: 567 });
});

test("computeCenteredScrollFromRects uses actual scaled dimensions", () => {
  const scroll = computeCenteredScrollFromRects(
    { x: 900, y: 500 },
    { left: 800, top: 500, width: 270, height: 51 },
    { left: 100, top: 80, width: 900, height: 600 },
  );

  assert.deepEqual(scroll, { x: 1285, y: 645.5 });
});

test("computeCenteredScrollFromRects does not return negative scroll positions", () => {
  const scroll = computeCenteredScrollFromRects(
    { x: 0, y: 0 },
    { left: 100, top: 80, width: 180, height: 34 },
    { left: 0, top: 0, width: 800, height: 600 },
  );

  assert.deepEqual(scroll, { x: 0, y: 0 });
});

test("computeInitialScrollForRoot centers the root in an unsaved viewport", () => {
  const scroll = computeInitialScrollForRoot(
    { x: 100, y: 200 },
    { width: 180, height: 34 },
    { width: 800, height: 600 },
    1,
  );

  assert.deepEqual(scroll, { x: 0, y: 0 });
});

test("computeInitialScrollForRoot respects zoom", () => {
  const scroll = computeInitialScrollForRoot(
    { x: 100, y: 200 },
    { width: 180, height: 34 },
    { width: 400, height: 200 },
    2,
  );

  assert.deepEqual(scroll, { x: 180, y: 334 });
});

test("computeFitViewport fits the map within the viewport and preserves its center", () => {
  const viewport = computeFitViewport(
    { x: 100, y: 200, width: 400, height: 200 },
    { width: 800, height: 600 },
    1,
  );
  assert.equal(viewport.zoom, 1.68);
  assert.equal(viewport.x, 104);
  assert.equal(viewport.y, 204);
  assert.equal(viewport.initialized, true);
});

test("zoom keeps the same world point at the center or pointer", () => {
  const { zoomAroundPoint } = require("../../.tmp-tests/src/editor/domain/viewport.js");
  const start = { x: 1800, y: 1600 };
  for (const anchor of [{ x: 360, y: 200 }, { x: 47, y: 113 }]) {
    const next = zoomAroundPoint(start, anchor, 1, 1.5);
    assert.equal((next.x + anchor.x) / next.zoom, start.x + anchor.x);
    assert.equal((next.y + anchor.y) / next.zoom, start.y + anchor.y);
    assert.deepEqual(zoomAroundPoint(next, anchor, 1.5, 1), { ...start, zoom: 1, initialized: true });
  }
});

test("resize preserves a visible card without snapping to a panned-away selection", () => {
  const { scrollAfterResize } = require("../../.tmp-tests/src/editor/domain/viewport.js");
  const oldSize = { width: 1280, height: 580 };
  const newSize = { width: 720, height: 380 };
  const start = { x: 100, y: 30 };
  const selected = { x: 1100, y: 540, width: 180, height: 34 };
  const next = scrollAfterResize(start, oldSize, newSize, selected);
  assert.equal(next.x + newSize.width, selected.x + selected.width + 20);
  assert.equal(next.y + newSize.height, selected.y + selected.height + 20);
  assert.deepEqual(scrollAfterResize(start, oldSize, newSize, { ...selected, x: 1700, y: 700 }),
    { x: 380, y: 130 });
});
