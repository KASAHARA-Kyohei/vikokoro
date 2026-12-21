const test = require("node:test");
const assert = require("node:assert/strict");
const { importMarkdown, exportMarkdown } = require("../../.tmp-tests/src/editor/domain/markdown.js");
const { createInitialAppState, editorReducer } = require("../../.tmp-tests/src/editor/state.js");

test("Markdown preserves collapsed descendants, labels, notes and order", () => {
  const doc = importMarkdown("# 中心\n> 説明\n- 開発\n  - 実装\n- 確認", "fallback");
  const [first, last] = doc.nodes[doc.rootId].childrenIds;
  assert.equal(doc.nodes[last].text, "確認");
  doc.collapsedNodeIds.push(first);
  doc.nodes[first].text = " <br> &amp;\n# a ";
  doc.nodes[first].note = "メモ\n- 箇条書き";
  const md = exportMarkdown(doc);
  assert.match(md, /^# 中心\n> 説明\n\n- /);
  const restored = importMarkdown(md, "fallback");
  const child = restored.nodes[restored.nodes[restored.rootId].childrenIds[0]];
  assert.equal(child.text, doc.nodes[first].text);
  assert.equal(child.note, doc.nodes[first].note);
  assert.equal(restored.nodes[child.childrenIds[0]].text, "実装");
  assert.equal(exportMarkdown(restored), md);
});

test("mixed headings, list markers, BOM and CRLF become a tree", () => {
  const doc = importMarkdown("\uFEFF# A\r\n## B\r\n1. C\r\n\t* D\r\n2. E\r\n## F\r\nnotes", "test");
  assert.equal(exportMarkdown(doc), "# A\n\n- B\n  - C\n    - D\n  - E\n- F\n  > notes\n");
  assert.equal(Object.keys(doc.nodePositions).length, 6);
  assert.equal(exportMarkdown(importMarkdown("# A\n# B", "topics")), "# topics\n\n- A\n- B\n");
  assert.throws(() => importMarkdown("  \n", "empty"));
});

test("import adds an active, editable tab without replacing the previous map", () => {
  const before = createInitialAppState();
  const imported = importMarkdown("- 1\n  + 2", "タイトル");
  const after = editorReducer(before, { type: "createDoc", imported });
  const oldId = before.workspace.activeDocId;
  assert.equal(after.workspace.documents[oldId], before.workspace.documents[oldId]);
  assert.equal(after.workspace.tabs.length, before.workspace.tabs.length + 1);
  assert.equal(after.workspace.activeDocId, imported.id);
  assert.equal(after.mode, "normal");
  assert.equal(imported.nodes[imported.rootId].text, "タイトル");
  assert.ok(after.saveRevision > before.saveRevision);
});
