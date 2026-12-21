const assert = require("node:assert/strict");
const test = require("node:test");
const { createInitialAppState, editorReducer } = require("../../.tmp-tests/src/editor/state.js");

function makeReadyState() {
  const initial = createInitialAppState();
  return {
    ...initial,
    hydrated: true,
  };
}

test("note edit commits as a single undo step", () => {
  let state = makeReadyState();

  state = editorReducer(state, { type: "beginNoteEdit" });
  state = editorReducer(state, { type: "setCursorNote", note: "first" });
  state = editorReducer(state, { type: "setCursorNote", note: "first\nsecond" });

  assert.equal(state.workspace.documents[state.workspace.activeDocId].undoStack.length, 0);

  state = editorReducer(state, { type: "commitNoteEdit" });

  const doc = state.workspace.documents[state.workspace.activeDocId];
  assert.equal(doc.nodes[doc.cursorId].note, "first\nsecond");
  assert.equal(doc.undoStack.length, 1);
  assert.equal(state.noteEditOrigin, null);
});

test("note edit without changes does not add undo entry", () => {
  let state = makeReadyState();
  state = editorReducer(state, { type: "beginNoteEdit" });
  state = editorReducer(state, { type: "commitNoteEdit" });

  const doc = state.workspace.documents[state.workspace.activeDocId];
  assert.equal(doc.undoStack.length, 0);
  assert.equal(state.noteEditOrigin, null);
});

test("blank note is normalized away", () => {
  let state = makeReadyState();

  state = editorReducer(state, { type: "beginNoteEdit" });
  state = editorReducer(state, { type: "setCursorNote", note: "memo" });
  state = editorReducer(state, { type: "commitNoteEdit" });

  state = editorReducer(state, { type: "beginNoteEdit" });
  state = editorReducer(state, { type: "setCursorNote", note: "   " });
  state = editorReducer(state, { type: "commitNoteEdit" });

  const doc = state.workspace.documents[state.workspace.activeDocId];
  assert.equal(doc.nodes[doc.cursorId].note, undefined);
});

function withTree(state) {
  const docId = state.workspace.activeDocId;
  return {
    ...state,
    workspace: {
      ...state.workspace,
      documents: {
        ...state.workspace.documents,
        [docId]: {
          id: docId,
          rootId: "root",
          cursorId: "a",
          collapsedNodeIds: [],
          nodePositions: {
            root: { x: 0, y: 25 },
            a: { x: 260, y: 0 },
            a1: { x: 520, y: 0 },
            b: { x: 260, y: 50 },
          },
          branchDirections: { a: "e", a1: "e", b: "e" },
          edgeAnchors: {},
          customLinks: {},
          stickyNotes: {},
          cardSizes: {
            root: { width: 180, height: 34 },
            a: { width: 180, height: 34 },
            a1: { width: 180, height: 34 },
            b: { width: 180, height: 34 },
          },
          nodes: {
            root: { id: "root", text: "root", parentId: null, childrenIds: ["a", "b"] },
            a: { id: "a", text: "a", parentId: "root", childrenIds: ["a1"], branchTone: "sky" },
            a1: { id: "a1", text: "a1", parentId: "a", childrenIds: [] },
            b: { id: "b", text: "b", parentId: "root", childrenIds: [], branchTone: "teal" },
          },
          undoStack: [],
          redoStack: [],
          viewport: { x: 0, y: 0, zoom: 1 },
          selection: { cardIds: ["a"], lastEditedCardId: "a" },
        },
      },
    },
  };
}

test("collapse state is saved but does not create an undo entry", () => {
  let state = withTree(makeReadyState());
  state = editorReducer(state, { type: "collapseNode" });
  const doc = state.workspace.documents[state.workspace.activeDocId];

  assert.deepEqual(doc.collapsedNodeIds, ["a"]);
  assert.equal(doc.undoStack.length, 0);
  assert.equal(state.saveRevision, 1);
});

test("collapsing an ancestor moves cursor to the collapsed node", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].cursorId = "a1";
  state = editorReducer(state, { type: "collapseNode", nodeId: "a" });

  assert.equal(state.workspace.documents[docId].cursorId, "a");
});

test("search reveal expands ancestors and exits unrelated focus", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].collapsedNodeIds = ["a"];
  state = { ...state, focusRootId: "b" };

  state = editorReducer(state, { type: "selectNodeReveal", nodeId: "a1" });

  assert.equal(state.focusRootId, null);
  assert.equal(state.workspace.documents[docId].cursorId, "a1");
  assert.deepEqual(state.workspace.documents[docId].collapsedNodeIds, []);
});

test("legacy hydration defaults and sanitizes collapsed node IDs", () => {
  const initial = createInitialAppState();
  const legacy = withTree(makeReadyState()).workspace;
  const docId = legacy.activeDocId;
  delete legacy.documents[docId].collapsedNodeIds;
  delete legacy.documents[docId].edgeAnchors;
  delete legacy.documents[docId].customLinks;
  delete legacy.documents[docId].stickyNotes;
  delete legacy.documents[docId].branchDirections;
  legacy.schemaVersion = 2;
  legacy.documents[docId].groups = {
    old: { id: "old", title: "old", cardIds: ["a"], position: { x: 0, y: 0 }, size: { width: 1, height: 1 } },
  };
  legacy.documents[docId].undoStack = [{
    ...legacy.documents[docId],
    groups: legacy.documents[docId].groups,
  }];

  const state = editorReducer(initial, {
    type: "finishHydration",
    workspace: legacy,
  });

  assert.deepEqual(state.workspace.documents[docId].collapsedNodeIds, []);
  assert.deepEqual(state.workspace.documents[docId].edgeAnchors, {});
  assert.deepEqual(state.workspace.documents[docId].customLinks, {});
  assert.deepEqual(state.workspace.documents[docId].stickyNotes, {});
  assert.equal(state.workspace.schemaVersion, 3);
  assert.deepEqual(state.workspace.documents[docId].branchDirections, {
    a: "e",
    a1: "e",
    b: "e",
  });
  assert.deepEqual(state.workspace.documents[docId].viewport, {
    x: 0,
    y: 0,
    zoom: 1,
    initialized: false,
  });
  assert.equal(Object.hasOwn(state.workspace.documents[docId], "groups"), false);
  assert.equal(Object.hasOwn(state.workspace.documents[docId].undoStack[0], "groups"), false);
});

test("adding a sibling outside the focused branch exits focus", () => {
  let state = { ...withTree(makeReadyState()), focusRootId: "a" };
  state = editorReducer(state, { type: "addSiblingAndInsert" });

  assert.equal(state.focusRootId, null);
});

test("outdenting the cursor outside the focused branch exits focus", () => {
  let state = { ...withTree(makeReadyState()), focusRootId: "a" };
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].cursorId = "a1";

  state = editorReducer(state, { type: "reparentNode", direction: "left" });

  assert.equal(state.focusRootId, null);
  assert.equal(state.workspace.documents[docId].nodes.a1.parentId, "root");
});

test("親変更は1回のUndo/Redoで戻せる", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].cursorId = "a1";

  state = editorReducer(state, { type: "reparentNode", direction: "left" });
  assert.equal(state.workspace.documents[docId].nodes.a1.parentId, "root");
  assert.equal(state.workspace.documents[docId].undoStack.length, 1);

  state = editorReducer(state, { type: "undo" });
  assert.equal(state.workspace.documents[docId].nodes.a1.parentId, "a");
  state = editorReducer(state, { type: "redo" });
  assert.equal(state.workspace.documents[docId].nodes.a1.parentId, "root");
});

test("入力途中の本文変更も保存revisionを進める", () => {
  let state = makeReadyState();
  state = editorReducer(state, { type: "enterInsert" });
  state = editorReducer(state, { type: "setCursorText", text: "draft" });
  assert.equal(state.saveRevision, 1);
});

test("履歴は文書ごとに100件へ制限される", () => {
  let state = withTree(makeReadyState());
  for (let index = 0; index < 110; index += 1) {
    state = editorReducer(state, { type: "moveNodes", nodeIds: ["a"], dx: 1, dy: 0 });
  }
  const doc = state.workspace.documents[state.workspace.activeDocId];
  assert.equal(doc.undoStack.length, 100);
});

test("構造不正後の新規開始は空ルートの入力モードへ戻る", () => {
  let state = withTree(makeReadyState());
  state = editorReducer(state, { type: "startFreshWorkspace" });
  const doc = state.workspace.documents[state.workspace.activeDocId];
  assert.equal(state.mode, "insert");
  assert.equal(Object.keys(doc.nodes).length, 1);
  assert.equal(doc.nodes[doc.rootId].text, "");
});

test("moving multiple nodes is one undo step and undo restores positions", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, {
    type: "moveNodes",
    nodeIds: ["a", "a1"],
    dx: -12,
    dy: 24,
  });

  let doc = state.workspace.documents[docId];
  assert.deepEqual(doc.nodePositions.a, { x: 248, y: 24 });
  assert.deepEqual(doc.nodePositions.a1, { x: 508, y: 24 });
  assert.equal(doc.undoStack.length, 1);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.nodePositions.a, { x: 260, y: 0 });
  assert.deepEqual(doc.nodePositions.a1, { x: 520, y: 0 });
});

test("方向付き子作成は指定方向・枝色・Insertモードを一度に設定する", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].cursorId = "root";

  state = editorReducer(state, {
    type: "addChildInDirectionAndInsert",
    parentId: "root",
    direction: "nw",
  });

  const doc = state.workspace.documents[docId];
  const child = doc.nodes[doc.cursorId];
  assert.equal(state.mode, "insert");
  assert.equal(child.parentId, "root");
  assert.equal(doc.branchDirections[child.id], "nw");
  assert.equal(child.branchTone, "fern");
  assert.equal(doc.nodePositions[child.id].x < doc.nodePositions.root.x, true);
  assert.equal(doc.nodePositions[child.id].y < doc.nodePositions.root.y, true);
});

test("単独ドラッグは枝方向を更新し、Undoで座標と方向を同時に戻す", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, { type: "moveNodes", nodeIds: ["a"], dx: -350, dy: -180 });
  let doc = state.workspace.documents[docId];
  assert.equal(doc.branchDirections.a, "nw");
  assert.equal(doc.undoStack.length, 1);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.nodePositions.a, { x: 260, y: 0 });
  assert.equal(doc.branchDirections.a, "e");
});

test("親子を同時ドラッグした場合は子の枝方向を変更しない", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].branchDirections.a1 = "se";

  state = editorReducer(state, {
    type: "moveNodes",
    nodeIds: ["a", "a1"],
    dx: -300,
    dy: 280,
  });

  const doc = state.workspace.documents[docId];
  assert.equal(doc.branchDirections.a1, "se");
  assert.equal(doc.branchDirections.a, "s");
});

test("複製と削除は枝方向を複製・除去する", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].branchDirections.a = "nw";
  state = editorReducer(state, { type: "duplicateNodes", nodeIds: ["a"] });
  let doc = state.workspace.documents[docId];
  const duplicateId = doc.nodes.root.childrenIds.find((id) => id !== "a" && id !== "b");
  assert.ok(duplicateId);
  assert.equal(doc.branchDirections[duplicateId], "nw");
  state = editorReducer(state, { type: "deleteNodes", nodeIds: [duplicateId] });
  doc = state.workspace.documents[docId];
  assert.equal(doc.branchDirections[duplicateId], undefined);
});

test("タブ作成・削除後もworkspace schema version 3を維持する", () => {
  let state = makeReadyState();
  state = editorReducer(state, { type: "createDoc" });
  assert.equal(state.workspace.schemaVersion, 3);
  assert.equal(state.workspace.tabs.length, 2);

  state = editorReducer(state, { type: "commitInsert" });
  state = editorReducer(state, { type: "closeActiveDoc" });
  assert.equal(state.workspace.schemaVersion, 3);
  assert.equal(state.workspace.tabs.length, 1);
});

test("branch auto-layout keeps branch root position", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].nodePositions.a1 = { x: -300, y: 900 };

  state = editorReducer(state, { type: "autoLayout", scope: "branch" });

  const doc = state.workspace.documents[docId];
  assert.deepEqual(doc.nodePositions.a, { x: 260, y: 0 });
  assert.deepEqual(doc.nodePositions.a1, { x: 520, y: 0 });
  assert.equal(doc.undoStack.length, 1);
});

test("insert text growth pushes down a colliding lower branch", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, { type: "enterInsert" });
  state = editorReducer(state, {
    type: "setCursorText",
    text: "line 1\nline 2\nline 3",
  });

  let doc = state.workspace.documents[docId];
  assert.equal(state.mode, "insert");
  assert.deepEqual(doc.nodePositions.a, { x: 260, y: 0 });
  assert.deepEqual(doc.nodePositions.b, { x: 260, y: 86 });
  assert.equal(doc.undoStack.length, 0);

  state = editorReducer(state, { type: "commitInsert" });
  doc = state.workspace.documents[docId];
  assert.equal(state.mode, "normal");
  assert.equal(doc.undoStack.length, 1);
});

test("blank-canvas child creation stores the requested position", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, {
    type: "addChildAtPosition",
    point: { x: -140, y: 330 },
  });

  const doc = state.workspace.documents[docId];
  assert.equal(state.mode, "insert");
  assert.deepEqual(doc.nodePositions[doc.cursorId], { x: -140, y: 330 });
  assert.equal(doc.nodes[doc.cursorId].parentId, "a");
});

test("legacy hydration fills node positions and drops unknown positions", () => {
  const initial = createInitialAppState();
  const workspace = withTree(makeReadyState()).workspace;
  const docId = workspace.activeDocId;
  workspace.documents[docId].nodePositions = {
    root: { x: -10, y: 20 },
    ghost: { x: 1, y: 2 },
  };

  const state = editorReducer(initial, {
    type: "finishHydration",
    workspace,
  });
  const positions = state.workspace.documents[docId].nodePositions;

  assert.deepEqual(positions.root, { x: -10, y: 20 });
  assert.equal(Boolean(positions.a), true);
  assert.equal(Boolean(positions.ghost), false);
});

test("manual connector anchors are undoable and redoable", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, {
    type: "setEdgeAnchor",
    edgeKey: "root->a",
    endpoint: "from",
    side: "bottom",
  });
  state = editorReducer(state, {
    type: "setEdgeAnchor",
    edgeKey: "root->a",
    endpoint: "to",
    side: "top",
  });

  let doc = state.workspace.documents[docId];
  assert.deepEqual(doc.edgeAnchors["root->a"], { from: "bottom", to: "top" });
  assert.equal(doc.undoStack.length, 2);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.edgeAnchors["root->a"], { from: "bottom", to: null });

  state = editorReducer(state, { type: "redo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.edgeAnchors["root->a"], { from: "bottom", to: "top" });
});

test("resetting connector anchors creates one undo step", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].edgeAnchors = {
    "root->a": { from: "right", to: "left" },
  };

  state = editorReducer(state, { type: "resetEdgeAnchors", edgeKey: "root->a" });

  let doc = state.workspace.documents[docId];
  assert.deepEqual(doc.edgeAnchors, {});
  assert.equal(doc.undoStack.length, 1);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.edgeAnchors["root->a"], { from: "right", to: "left" });
});

test("node deletion removes invalid connector anchors", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].edgeAnchors = {
    "root->a": { from: "right", to: "left" },
    "a->a1": { from: "bottom", to: "top" },
  };
  state.workspace.documents[docId].cursorId = "a";

  state = editorReducer(state, { type: "deleteNode" });

  const doc = state.workspace.documents[docId];
  assert.deepEqual(doc.edgeAnchors, {});
});

test("custom links are undoable and redoable", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, { type: "addCustomLink", fromId: "a1", toId: "b" });

  let doc = state.workspace.documents[docId];
  assert.deepEqual(doc.customLinks["a1<->b"], {
    id: "a1<->b",
    fromId: "a1",
    toId: "b",
  });
  assert.equal(doc.undoStack.length, 1);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.customLinks, {});

  state = editorReducer(state, { type: "redo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.customLinks["a1<->b"], {
    id: "a1<->b",
    fromId: "a1",
    toId: "b",
  });
});

test("custom links reject self, parent-child, and duplicate pairs", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, { type: "addCustomLink", fromId: "a", toId: "a" });
  state = editorReducer(state, { type: "addCustomLink", fromId: "root", toId: "a" });
  state = editorReducer(state, { type: "addCustomLink", fromId: "b", toId: "a1" });
  state = editorReducer(state, { type: "addCustomLink", fromId: "a1", toId: "b" });

  const doc = state.workspace.documents[docId];
  assert.deepEqual(Object.keys(doc.customLinks), ["a1<->b"]);
  assert.equal(doc.undoStack.length, 1);
});

test("node deletion removes invalid custom links", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].customLinks = {
    "a1<->b": { id: "a1<->b", fromId: "a1", toId: "b" },
  };
  state.workspace.documents[docId].cursorId = "a1";

  state = editorReducer(state, { type: "deleteNode" });

  const doc = state.workspace.documents[docId];
  assert.deepEqual(doc.customLinks, {});
});

test("sticky notes are undoable and redoable", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, {
    type: "addStickyNote",
    note: { id: "note-1", text: "memo", position: { x: -20, y: 40 } },
  });

  let doc = state.workspace.documents[docId];
  assert.deepEqual(doc.stickyNotes["note-1"], {
    id: "note-1",
    text: "memo",
    position: { x: -20, y: 40 },
  });
  assert.equal(doc.undoStack.length, 1);

  state = editorReducer(state, { type: "moveStickyNote", noteId: "note-1", dx: 30, dy: -10 });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.stickyNotes["note-1"].position, { x: 10, y: 30 });
  assert.equal(doc.undoStack.length, 2);

  state = editorReducer(state, { type: "deleteStickyNote", noteId: "note-1" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.stickyNotes, {});
  assert.equal(doc.undoStack.length, 3);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.stickyNotes["note-1"].position, { x: 10, y: 30 });

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.stickyNotes["note-1"].position, { x: -20, y: 40 });

  state = editorReducer(state, { type: "redo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.stickyNotes["note-1"].position, { x: 10, y: 30 });
});

test("sticky text edit commits as one undo step and removes blank notes", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].stickyNotes = {
    "note-1": { id: "note-1", text: "memo", position: { x: 10, y: 20 } },
  };

  state = editorReducer(state, { type: "beginStickyEdit" });
  state = editorReducer(state, { type: "setStickyNoteText", noteId: "note-1", text: "memo 1" });
  state = editorReducer(state, { type: "setStickyNoteText", noteId: "note-1", text: "memo 2" });
  assert.equal(state.workspace.documents[docId].undoStack.length, 0);

  state = editorReducer(state, { type: "commitStickyEdit", noteId: "note-1" });
  let doc = state.workspace.documents[docId];
  assert.equal(doc.stickyNotes["note-1"].text, "memo 2");
  assert.equal(doc.undoStack.length, 1);

  state = editorReducer(state, { type: "beginStickyEdit" });
  state = editorReducer(state, { type: "setStickyNoteText", noteId: "note-1", text: "   " });
  state = editorReducer(state, { type: "commitStickyEdit", noteId: "note-1" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.stickyNotes, {});
  assert.equal(doc.undoStack.length, 2);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.equal(doc.stickyNotes["note-1"].text, "memo 2");
});

test("sticky text edit without changes does not add undo entry", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].stickyNotes = {
    "note-1": { id: "note-1", text: "memo", position: { x: 10, y: 20 } },
  };

  state = editorReducer(state, { type: "beginStickyEdit" });
  state = editorReducer(state, { type: "commitStickyEdit", noteId: "note-1" });

  const doc = state.workspace.documents[docId];
  assert.equal(doc.undoStack.length, 0);
  assert.equal(state.stickyEditOrigin, null);
});

test("reparent removes connector anchors for edges that no longer exist", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  state.workspace.documents[docId].edgeAnchors = {
    "a->a1": { from: "right", to: "left" },
  };
  state.workspace.documents[docId].cursorId = "a1";

  state = editorReducer(state, { type: "reparentNode", direction: "left" });

  const doc = state.workspace.documents[docId];
  assert.equal(doc.nodes.a1.parentId, "root");
  assert.deepEqual(doc.edgeAnchors, {});
});

test("sibling branch swap is visible and undoable", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;

  state = editorReducer(state, { type: "swapSibling", direction: "down" });
  let doc = state.workspace.documents[docId];
  assert.deepEqual(doc.nodes.root.childrenIds, ["b", "a"]);
  assert.deepEqual(doc.nodePositions.a, { x: 260, y: 50 });
  assert.deepEqual(doc.nodePositions.a1, { x: 520, y: 50 });
  assert.deepEqual(doc.nodePositions.b, { x: 260, y: 0 });
  assert.equal(doc.undoStack.length, 1);

  state = editorReducer(state, { type: "undo" });
  doc = state.workspace.documents[docId];
  assert.deepEqual(doc.nodes.root.childrenIds, ["a", "b"]);
  assert.deepEqual(doc.nodePositions.a, { x: 260, y: 0 });
  assert.deepEqual(doc.nodePositions.a1, { x: 520, y: 0 });
  assert.deepEqual(doc.nodePositions.b, { x: 260, y: 50 });
});

test("Escape-style cancel restores the document before a new card edit", () => {
  let state = withTree(makeReadyState());
  const docId = state.workspace.activeDocId;
  const beforeIds = Object.keys(state.workspace.documents[docId].nodes);
  state = editorReducer(state, { type: "addChildAtPosition", point: { x: 100, y: 200 } });
  state = editorReducer(state, { type: "setCursorText", text: "取り消す" });
  state = editorReducer(state, { type: "cancelInsert" });
  assert.deepEqual(Object.keys(state.workspace.documents[docId].nodes), beforeIds);
  assert.equal(state.mode, "normal");
});

test("a new east branch starts on the visible centerline of the root", () => {
  const { computeLayout } = require("../../.tmp-tests/src/editor/layout.js");
  const state = editorReducer(makeReadyState(), { type: "addChildAndInsert" });
  const doc = state.workspace.documents[state.workspace.activeDocId];
  const layout = computeLayout(doc);
  const centerY = id => layout.positions[id].y + layout.sizes[id].height / 2;
  assert.equal(centerY(doc.cursorId), centerY(doc.rootId));
  assert.equal(layout.positions[doc.cursorId].x - layout.positions[doc.rootId].x - layout.sizes[doc.rootId].width, 80);
});

test("growing a northwest branch keeps its near corner fixed and Escape restores selection", () => {
  const { computeLayout } = require("../../.tmp-tests/src/editor/layout.js");
  let state = makeReadyState();
  const id = state.workspace.activeDocId;
  const rootId = state.workspace.documents[id].rootId;
  state = editorReducer(state, { type: "addChildInDirectionAndInsert", parentId: rootId, direction: "nw" });
  const childId = state.workspace.documents[id].cursorId;
  const corner = () => {
    const { positions, sizes } = computeLayout(state.workspace.documents[id]);
    return [positions[childId].x + sizes[childId].width, positions[childId].y + sizes[childId].height];
  };
  const before = corner();
  state = editorReducer(state, { type: "setCursorText", text: "長い日本語の見出しを入力する\n2行目" });
  assert.deepEqual(corner(), before);
  state = editorReducer(state, { type: "cancelInsert" });
  assert.deepEqual(state.workspace.documents[id].selection.cardIds, [rootId]);
});

test("keyboard navigation and search move the selection to their destination", () => {
  let state = withTree(makeReadyState());
  const id = state.workspace.activeDocId;
  state = editorReducer(state, { type: "moveCursor", direction: "parent" });
  assert.deepEqual(state.workspace.documents[id].selection.cardIds, ["root"]);
  state = editorReducer(state, { type: "selectNodeReveal", nodeId: "a1" });
  assert.deepEqual(state.workspace.documents[id].selection.cardIds, ["a1"]);
});
