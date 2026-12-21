const assert = require("node:assert/strict");
const test = require("node:test");
const {
  autoLayoutBranch,
  computeSnapAdjustment,
  findAvailablePosition,
  makeSpaceForNode,
  moveNodePositions,
} = require("../../.tmp-tests/src/editor/domain/freeLayout.js");
const {
  computeEdgePaths,
  computeLayout,
  computeTreePositions,
  getEdgeEndpoints,
  getNodeEditorPaddingY,
  getNodeSize,
  NODE_MAX_WIDTH,
  sanitizeNodePositions,
  svgPathForEdge,
  STICKY_NOTE_HEIGHT,
  STICKY_NOTE_WIDTH,
} = require("../../.tmp-tests/src/editor/layout.js");

function edgePathPoints(path) {
  return [...path.matchAll(/(-?[\d.]+(?:e[+-]?\d+)?) (-?[\d.]+(?:e[+-]?\d+)?)/gi)]
    .map(([, x, y]) => [Number(x), Number(y)]);
}

function makeDoc() {
  return {
    rootId: "root",
    cursorId: "a",
    nodes: {
      root: { id: "root", text: "root", parentId: null, childrenIds: ["a", "b"] },
      a: { id: "a", text: "a", parentId: "root", childrenIds: ["a1"] },
      a1: { id: "a1", text: "a1", parentId: "a", childrenIds: [] },
      b: { id: "b", text: "b", parentId: "root", childrenIds: [] },
    },
    nodePositions: {
      root: { x: -100, y: 20 },
      a: { x: 500, y: 400 },
      a1: { x: 700, y: 510 },
      b: { x: 260, y: 80 },
    },
    edgeAnchors: {},
    customLinks: {},
    stickyNotes: {},
  };
}

test("sanitizeNodePositions fills missing and removes unknown IDs", () => {
  const doc = makeDoc();
  const positions = sanitizeNodePositions(doc, {
    root: { x: -20, y: 4 },
    a: { x: Number.NaN, y: 0 },
    ghost: { x: 1, y: 2 },
  });

  assert.deepEqual(positions.root, { x: -20, y: 4 });
  assert.equal(Number.isFinite(positions.a.x), true);
  assert.equal(Boolean(positions.ghost), false);
  assert.deepEqual(Object.keys(positions).sort(), ["a", "a1", "b", "root"]);
});

test("computeLayout normalizes negative world coordinates without changing them", () => {
  const doc = makeDoc();
  const layout = computeLayout(doc);

  assert.equal(doc.nodePositions.root.x, -100);
  assert.equal(layout.positions.root.x - doc.nodePositions.root.x, layout.offset.x);
  assert.equal(layout.positions.root.y - doc.nodePositions.root.y, layout.offset.y);
  assert.equal(layout.positions.root.x > 0, true);
});

test("computeLayout keeps enough trailing canvas space to center nodes", () => {
  const doc = makeDoc();
  const layout = computeLayout(doc);
  const root = layout.positions.root;
  const viewport = { width: 1280, height: 720 };
  const desiredScroll = {
    x: root.x + 90 - viewport.width / 2,
    y: root.y + 17 - viewport.height / 2,
  };

  assert.equal(layout.contentWidth - viewport.width >= desiredScroll.x, true);
  assert.equal(layout.contentHeight - viewport.height >= desiredScroll.y, true);
});

test("computeLayout includes sticky notes in canvas bounds", () => {
  const doc = makeDoc();
  doc.stickyNotes = {
    "note-1": { id: "note-1", text: "memo", position: { x: 1600, y: 950 } },
  };
  const layout = computeLayout(doc);
  const note = doc.stickyNotes["note-1"];

  assert.equal(
    layout.contentWidth >= note.position.x + layout.offset.x + STICKY_NOTE_WIDTH + 360,
    true,
  );
  assert.equal(
    layout.contentHeight >= note.position.y + layout.offset.y + STICKY_NOTE_HEIGHT + 240,
    true,
  );
});

test("node size keeps short text compact and expands long or multiline text", () => {
  assert.deepEqual(getNodeSize({ text: "short" }), { width: 180, height: 34 });

  const long = getNodeSize({
    text: "This is a long node label that should wrap across multiple lines without truncation.",
  });
  assert.equal(long.width, NODE_MAX_WIDTH);
  assert.equal(long.height > 34, true);

  const multiline = getNodeSize({ text: "first line\nsecond line\nthird line" });
  assert.equal(multiline.height, 74);
});

test("root editor padding vertically centers its text in the rendered node", () => {
  assert.equal(getNodeEditorPaddingY({ text: "root" }, { width: 220, height: 46 }), 11);
  assert.equal(getNodeEditorPaddingY({ text: "root" }, { width: 320, height: 90 }), 33);
  assert.equal(
    getNodeEditorPaddingY({ text: "first line\nsecond line" }, { width: 220, height: 54 }),
    5,
  );
});

test("tree layout uses the widest node in each depth and variable node heights", () => {
  const doc = makeDoc();
  doc.nodes.root.text = "R".repeat(80);
  doc.nodes.a.text = "line 1\nline 2\nline 3";
  const positions = computeTreePositions(doc);

  assert.equal(positions.a.x, NODE_MAX_WIDTH + 80);
  assert.equal(positions.b.y >= positions.a.y + getNodeSize(doc.nodes.a).height + 16, true);
});

test("autoLayoutBranch keeps branch root anchored and recalculates descendants", () => {
  const doc = makeDoc();
  const next = autoLayoutBranch(doc, "a");

  assert.deepEqual(next.a, doc.nodePositions.a);
  assert.equal(next.a1.x, next.a.x + 260);
  assert.deepEqual(next.root, doc.nodePositions.root);
});

test("edge endpoints prefer horizontal sides for ordinary parent-child links", () => {
  const horizontal = getEdgeEndpoints({ x: 0, y: 0 }, { x: 300, y: 10 });
  assert.equal(horizontal.fromSide, "right");
  assert.equal(horizontal.toSide, "left");
  assert.deepEqual(horizontal.from, { x: 180, y: 20 });
  assert.deepEqual(horizontal.to, { x: 300, y: 24 });

  const left = getEdgeEndpoints({ x: 300, y: 0 }, { x: 0, y: 40 });
  assert.equal(left.fromSide, "left");
  assert.equal(left.toSide, "right");
  assert.deepEqual(left.from, { x: 300, y: 29 });
  assert.deepEqual(left.to, { x: 180, y: 45 });
});

test("edge endpoints only use vertical sides for clearly stacked nodes", () => {
  const vertical = getEdgeEndpoints({ x: 0, y: 0 }, { x: 10, y: 200 });
  assert.equal(vertical.fromSide, "bottom");
  assert.equal(vertical.toSide, "top");
  assert.deepEqual(vertical.from, { x: 90.85, y: 34 });
  assert.deepEqual(vertical.to, { x: 99.15, y: 200 });

  const diagonal = getEdgeEndpoints({ x: 0, y: 0 }, { x: 90, y: 220 });
  assert.equal(diagonal.fromSide, "bottom");
  assert.equal(diagonal.toSide, "top");
  assert.deepEqual(diagonal.from, { x: 96.95454545454545, y: 34 });
  assert.deepEqual(diagonal.to, { x: 173.04545454545453, y: 220 });

  const narrowHorizontalGap = getEdgeEndpoints({ x: 0, y: 0 }, { x: 184, y: 275 });
  assert.equal(narrowHorizontalGap.fromSide, "bottom");
  assert.equal(narrowHorizontalGap.toSide, "top");
});

test("manual edge anchors override automatic endpoint sides independently", () => {
  const endpoints = getEdgeEndpoints(
    { x: 0, y: 0 },
    { x: 300, y: 10 },
    { from: "top", to: "bottom" },
  );

  assert.equal(endpoints.fromSide, "top");
  assert.equal(endpoints.toSide, "bottom");
  assert.deepEqual(endpoints.from, { x: 90, y: 0 });
  assert.deepEqual(endpoints.to, { x: 390, y: 44 });
});

test("edge endpoints use each node's variable dimensions", () => {
  const endpoints = getEdgeEndpoints(
    { x: 0, y: 0 },
    { x: 500, y: 20 },
    undefined,
    { width: 320, height: 74 },
    { width: 220, height: 54 },
  );

  assert.deepEqual(endpoints.from, { x: 320, y: 40.55555555555556 });
  assert.deepEqual(endpoints.to, { x: 500, y: 44.55555555555556 });
});

test("connections fan out in target order on the same side of a node", () => {
  const paths = computeEdgePaths({
    positions: {
      root: { x: 0, y: 0, depth: 0 },
      upper: { x: 260, y: -80, depth: 1 },
      middle: { x: 260, y: 10, depth: 1 },
      lower: { x: 260, y: 440, depth: 1 },
    },
    sizes: { root: { width: 220, height: 46 } },
  }, [
    { fromId: "root", toId: "lower" },
    { fromId: "root", toId: "upper" },
    { fromId: "middle", toId: "root" },
  ]);
  const [lower, upper, incoming] = paths.map(edgePathPoints);
  const [lowerEndX] = lower.at(-1);
  const [upperEndX] = upper.at(-1);
  const [incomingEndX, incomingEndY] = incoming.at(-1);

  assert.ok(lowerEndX >= 260 && lowerEndX < 266);
  assert.ok(upperEndX >= 260 && upperEndX < 266);
  assert.ok(upper[0][1] < incomingEndY && incomingEndY < lower[0][1]);
  assert.equal(incomingEndX, 220);
});

test("manually anchored connections keep their shared anchor and branch apart", () => {
  const paths = computeEdgePaths({
    positions: {
      root: { x: 0, y: 0, depth: 0 },
      upper: { x: 260, y: -50, depth: 1 },
      lower: { x: 260, y: 50, depth: 1 },
    },
    sizes: {},
  }, [
    { fromId: "root", toId: "upper", anchor: { from: "right", to: "left" } },
    { fromId: "root", toId: "lower", anchor: { from: "right", to: "left" } },
  ]);
  const [upper, lower] = paths.map(edgePathPoints);

  assert.deepEqual(upper[0], [180, 17]);
  assert.deepEqual(lower[0], upper[0]);
  assert.ok(upper[2][1] < 17 && lower[2][1] > 17);
  assert.deepEqual(upper.at(-1), [260, -33]);
  assert.deepEqual(lower.at(-1), [260, 67]);
});

test("short connectors progress forward between facing anchors", () => {
  const path = svgPathForEdge({ x: 180, y: 17 }, { x: 190, y: 38 }, "right", "left");
  const points = edgePathPoints(path);

  assert.match(path, / L /);
  assert.ok(points.every(([x], index) => index === 0 || x >= points[index - 1][0]));
});

test("long connectors bend only near their anchors", () => {
  const path = svgPathForEdge({ x: 180, y: 17 }, { x: 1180, y: 517 });
  const [from, startControl, start, end, endControl, to] = edgePathPoints(path);
  const straightLength = Math.hypot(end[0] - start[0], end[1] - start[1]);

  assert.match(path, / Q .+ L .+ Q /);
  assert.deepEqual(startControl, [190, 17]);
  assert.deepEqual(endControl, [1170, 517]);
  assert.ok(straightLength > Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.95);
});

test("aligned anchors are joined by a straight line", () => {
  const path = svgPathForEdge(
    { x: 180, y: 17 },
    { x: 1180, y: 17 },
    "right",
    "left",
  );

  assert.equal(path, "M 180 17 L 1180 17");
});

test("moving, collision avoidance, and alignment snapping are deterministic", () => {
  const moved = moveNodePositions({ a: { x: 1, y: 2 } }, ["a"], 7, -2);
  assert.deepEqual(moved.a, { x: 8, y: 0 });

  const available = findAvailablePosition(
    { x: 0, y: 0 },
    { occupied: { x: 0, y: 0 } },
    { occupied: { width: 320, height: 74 } },
    { width: 220, height: 54 },
  );
  assert.deepEqual(available, { x: 0, y: -70 });

  const snap = computeSnapAdjustment(
    [{ x: 48, y: 28, width: 100, height: 40 }],
    [{ x: 100, y: 50, width: 200, height: 80 }],
    3,
  );
  assert.deepEqual({ dx: snap.dx, dy: snap.dy }, { dx: 2, dy: 2 });
  assert.equal(snap.guides.length, 2);
});

test("makeSpaceForNode moves a colliding branch with its descendants", () => {
  const doc = makeDoc();
  doc.nodePositions = {
    root: { x: 0, y: 0 },
    a: { x: 260, y: 0 },
    a1: { x: 520, y: 0 },
    b: { x: 260, y: 50 },
  };
  const sizes = {
    root: { width: 180, height: 34 },
    a: { width: 180, height: 34 },
    a1: { width: 180, height: 34 },
    b: { width: 320, height: 34 },
  };
  const next = makeSpaceForNode(
    doc,
    { x: 260, y: 50 },
    sizes,
    { width: 180, height: 34 },
    ["root", "a"],
  );

  assert.deepEqual(next.root, doc.nodePositions.root);
  assert.deepEqual(next.a, doc.nodePositions.a);
  assert.deepEqual(next.a1, doc.nodePositions.a1);
  assert.deepEqual(next.b, { x: 260, y: 96 });
});

test("makeSpaceForNode cascades displacement into a lower branch", () => {
  const doc = makeDoc();
  doc.nodes.b.childrenIds = ["b1"];
  doc.nodes.b1 = { id: "b1", text: "b1", parentId: "b", childrenIds: [] };
  doc.nodes.c = { id: "c", text: "c", parentId: "root", childrenIds: [] };
  doc.nodes.root.childrenIds.push("c");
  doc.nodePositions = {
    root: { x: 0, y: 0 },
    a: { x: 260, y: 0 },
    a1: { x: 520, y: 0 },
    b: { x: 260, y: 50 },
    b1: { x: 520, y: 50 },
    c: { x: 260, y: 100 },
  };
  const sizes = Object.fromEntries(
    Object.keys(doc.nodes).map((id) => [id, { width: 180, height: 34 }]),
  );
  const next = makeSpaceForNode(
    doc,
    { x: 260, y: 50 },
    sizes,
    { width: 180, height: 34 },
    ["root", "a"],
  );

  assert.equal(next.b.y, 96);
  assert.equal(next.b1.y, 96);
  assert.equal(next.c.y, 142);
  assert.deepEqual(next.root, doc.nodePositions.root);
});

test("fit bounds include sticky notes in the same canvas coordinates as cards", () => {
  const doc = makeDoc();
  doc.stickyNotes = { note: { id: "note", position: { x: -480, y: 900 }, text: "memo" } };
  const { bounds, offset } = computeLayout(doc);
  assert.deepEqual(bounds, {
    x: offset.x - 480,
    y: offset.y + 20,
    width: 700 + 180 + 480,
    height: 900 + STICKY_NOTE_HEIGHT - 20,
  });
});
