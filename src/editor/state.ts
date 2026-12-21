import type {
  DocId,
  Document,
  DocumentState,
  Mode,
  AnchorSide,
  BranchDirection,
  CanvasPoint,
  NodeColor,
  NodeId,
  StickyNote,
  Selection,
  Viewport,
  Workspace,
} from "./types";
import { createInitialDocument } from "./domain/documentFactory";
import {
  canCreateCustomLink,
  makeCustomLinkId,
  sanitizeCustomLinks,
} from "./domain/customLinks";
import { sanitizeEdgeAnchors } from "./domain/edgeAnchors";
import {
  inferBranchDirection,
  sanitizeBranchDirections,
  sanitizeBranchTones,
} from "./domain/branchDirections";
import { sanitizeStickyNotes } from "./domain/stickyNotes";
import { generateId } from "./domain/id";
import { cloneDocumentState, documentStateEquals } from "./domain/snapshot";
import {
  autoLayoutBranch,
  collectSubtreeNodeIds,
  makeSpaceForNode,
  moveNodePositions,
} from "./domain/freeLayout";
import {
  addChild,
  addSibling,
  deleteCursorNodeAndPromoteChildren,
  moveCursor,
  reparentNode,
  swapSibling,
} from "./domain/treeOps";
import {
  buildVisibleTreeProjection,
  collectBranchNodeIds,
  getAncestorIds,
  isDescendantOrSelf,
  sanitizeCollapsedNodeIds,
} from "./domain/visibleTree";
import { getDocumentNodeSize, getDocumentNodeSizes, getNodeSize, sanitizeNodePositions } from "./layout";

export type EditorAppState = {
  workspace: Workspace;
  mode: Mode;
  insertOrigin: { docId: DocId; snapshot: DocumentState } | null;
  noteEditOrigin: { docId: DocId; snapshot: DocumentState } | null;
  stickyEditOrigin: { docId: DocId; snapshot: DocumentState } | null;
  hydrated: boolean;
  saveRevision: number;
  closeConfirmDocId: DocId | null;
  focusRootId: NodeId | null;
};

export type EditorAction =
  | { type: "finishHydration"; workspace: Workspace | null }
  | { type: "startFreshWorkspace" }
  | { type: "setActiveDoc"; docId: DocId }
  | { type: "switchDocNext" }
  | { type: "switchDocPrev" }
  | { type: "createDoc"; imported?: Document }
  | { type: "requestCloseActiveDoc" }
  | { type: "requestCloseDoc"; docId: DocId }
  | { type: "cancelCloseConfirm" }
  | { type: "closeActiveDoc" }
  | { type: "deleteNode" }
  | { type: "deleteNodes"; nodeIds: NodeId[] }
  | { type: "duplicateNodes"; nodeIds: NodeId[] }
  | { type: "selectNode"; nodeId: NodeId }
  | { type: "selectNodeReveal"; nodeId: NodeId }
  | {
      type: "moveCursor";
      direction: "parent" | "child" | "nextSibling" | "prevSibling";
    }
  | { type: "swapSibling"; direction: "up" | "down" }
  | { type: "reparentNode"; direction: "left" | "right" }
  | { type: "enterInsert" }
  | { type: "addChildAndInsert" }
  | {
      type: "addChildInDirectionAndInsert";
      parentId: NodeId;
      direction: BranchDirection;
    }
  | { type: "addChildAtPosition"; point: CanvasPoint }
  | { type: "addSiblingAndInsert" }
  | { type: "setCursorText"; text: string }
  | { type: "beginNoteEdit" }
  | { type: "setCursorNote"; note: string }
  | { type: "commitNoteEdit" }
  | { type: "beginStickyEdit" }
  | { type: "setStickyNoteText"; noteId: string; text: string }
  | { type: "commitStickyEdit"; noteId: string }
  | { type: "setCursorColor"; color: NodeColor | null }
  | { type: "toggleNodeCollapsed"; nodeId?: NodeId }
  | { type: "collapseNode"; nodeId?: NodeId }
  | { type: "expandNode"; nodeId?: NodeId }
  | { type: "collapseAllVisible" }
  | { type: "expandAllVisible" }
  | { type: "enterFocus" }
  | { type: "setFocusRoot"; nodeId: NodeId }
  | { type: "exitFocus" }
  | { type: "focusParent" }
  | { type: "moveNodes"; nodeIds: NodeId[]; dx: number; dy: number }
  | { type: "setSelection"; selection: Selection }
  | { type: "setViewport"; viewport: Viewport }
  | { type: "addStickyNote"; note: StickyNote }
  | { type: "moveStickyNote"; noteId: string; dx: number; dy: number }
  | { type: "deleteStickyNote"; noteId: string }
  | { type: "addCustomLink"; fromId: NodeId; toId: NodeId }
  | { type: "deleteCustomLink"; linkId: string }
  | { type: "autoLayout"; scope: "branch" | "all" }
  | {
      type: "setEdgeAnchor";
      edgeKey: string;
      endpoint: "from" | "to";
      side: AnchorSide | null;
    }
  | { type: "resetEdgeAnchors"; edgeKey: string }
  | { type: "commitInsertAndContinue" }
  | { type: "commitInsert" }
  | { type: "cancelInsert" }
  | { type: "applyDocumentState"; docId: DocId; nextState: DocumentState }
  | { type: "undo" }
  | { type: "redo" };

export const HISTORY_LIMIT = 100;

export function createInitialAppState(): EditorAppState {
  const doc1 = createInitialDocument("");
  const workspace: Workspace = {
    schemaVersion: 3,
    tabs: [{ docId: doc1.docId }],
    activeDocId: doc1.docId,
    documents: {
      [doc1.docId]: doc1.doc,
    },
  };

  return {
    workspace,
    mode: "normal",
    insertOrigin: null,
    noteEditOrigin: null,
    stickyEditOrigin: null,
    hydrated: false,
    saveRevision: 0,
    closeConfirmDocId: null,
    focusRootId: null,
  };
}

function normalizeNote(note: string): string | undefined {
  return note.trim() === "" ? undefined : note;
}

function bumpSaveRevision(state: EditorAppState): EditorAppState {
  return { ...state, saveRevision: state.saveRevision + 1 };
}

function trimHistory<T>(history: T[]): T[] {
  return history.length <= HISTORY_LIMIT ? history : history.slice(-HISTORY_LIMIT);
}

function withoutLegacyGroups<T extends object>(value: T): T {
  const copy = { ...value } as T & { groups?: unknown };
  delete copy.groups;
  return copy;
}

function edgeAnchorRecordsEqual(
  a: DocumentState["edgeAnchors"] | undefined,
  b: DocumentState["edgeAnchors"] | undefined,
): boolean {
  const aKeys = Object.keys(a ?? {}).sort();
  const bKeys = Object.keys(b ?? {}).sort();
  if (aKeys.length !== bKeys.length) return false;
  for (let i = 0; i < aKeys.length; i += 1) {
    const key = aKeys[i];
    if (key !== bKeys[i]) return false;
    if (a?.[key]?.from !== b?.[key]?.from) return false;
    if (a?.[key]?.to !== b?.[key]?.to) return false;
  }
  return true;
}

function sanitizeHistorySnapshot(snapshot: DocumentState): DocumentState {
  const withoutGroups = withoutLegacyGroups(snapshot);
  const rawNodes = snapshot.nodes ?? {};
  const nodes = sanitizeBranchTones({ rootId: snapshot.rootId, nodes: rawNodes });
  const nodePositions = sanitizeNodePositions(
    { rootId: snapshot.rootId, nodes, branchDirections: snapshot.branchDirections },
    snapshot.nodePositions,
  );
  const cardSizes = Object.fromEntries(
    Object.entries(nodes).map(([id, node]) => [
      id,
      snapshot.cardSizes?.[id] ?? getNodeSize(node),
    ]),
  );
  return {
    ...withoutGroups,
    nodes,
    nodePositions,
    branchDirections: sanitizeBranchDirections(
      { rootId: snapshot.rootId, nodes, nodePositions, cardSizes },
      snapshot.branchDirections,
    ),
    edgeAnchors: sanitizeEdgeAnchors({ nodes }, snapshot.edgeAnchors),
    customLinks: sanitizeCustomLinks({ nodes }, snapshot.customLinks),
    stickyNotes: sanitizeStickyNotes(snapshot.stickyNotes),
    cardSizes,
  };
}

function sanitizeWorkspace(workspace: Workspace): Workspace {
  const documents: Record<DocId, Document> = {};
  for (const [docId, doc] of Object.entries(workspace.documents)) {
    const nodes = doc.nodes ?? {};
    const rootId = doc.rootId;
    documents[docId] = sanitizeDocumentViewState({
      ...doc,
      nodes,
      nodePositions: sanitizeNodePositions(
        { rootId, nodes, branchDirections: doc.branchDirections },
        doc.nodePositions,
      ),
      edgeAnchors: sanitizeEdgeAnchors({ nodes }, doc.edgeAnchors),
      customLinks: sanitizeCustomLinks({ nodes }, doc.customLinks),
      stickyNotes: sanitizeStickyNotes(doc.stickyNotes),
      cardSizes: Object.fromEntries(
        Object.entries(nodes).map(([id, node]) => {
          const saved = doc.cardSizes?.[id];
          return [id, saved ?? getNodeSize(node)];
        }),
      ),
      undoStack: trimHistory((doc.undoStack ?? []).map(sanitizeHistorySnapshot)),
      redoStack: trimHistory((doc.redoStack ?? []).map(sanitizeHistorySnapshot)),
      collapsedNodeIds: sanitizeCollapsedNodeIds(doc, doc.collapsedNodeIds),
      viewport: sanitizeViewport(doc.viewport),
      selection: sanitizeSelection(doc.selection, nodes, doc.cursorId),
    });
  }
  const tabs = workspace.tabs.filter(
    (tab) => Boolean(tab.docId) && Boolean(documents[tab.docId]),
  );
  if (tabs.length === 0) {
    const created = createInitialDocument("");
    return {
      schemaVersion: 3,
      tabs: [{ docId: created.docId }],
      activeDocId: created.docId,
      documents: { [created.docId]: created.doc },
    };
  }

  const activeDocId = documents[workspace.activeDocId]
    ? workspace.activeDocId
    : tabs[0].docId;

  return {
    ...workspace,
    schemaVersion: 3,
    documents,
    tabs,
    activeDocId,
  };
}

function sanitizeViewport(viewport: Viewport | undefined): Viewport {
  const x = Number.isFinite(viewport?.x) ? viewport!.x : 0;
  const y = Number.isFinite(viewport?.y) ? viewport!.y : 0;
  const zoom = Math.min(2, Math.max(0.5, Number.isFinite(viewport?.zoom) ? viewport!.zoom : 1));
  return {
    x,
    y,
    zoom,
    initialized: viewport?.initialized ?? (x !== 0 || y !== 0 || zoom !== 1),
  };
}

function sanitizeSelection(
  selection: Selection | undefined,
  nodes: Document["nodes"],
  fallbackId: NodeId,
): Selection {
  const cardIds = [...new Set(selection?.cardIds ?? [fallbackId])].filter((id) => nodes[id]);
  const lastEditedCardId = selection?.lastEditedCardId;
  return {
    cardIds,
    lastEditedCardId: lastEditedCardId && nodes[lastEditedCardId] ? lastEditedCardId : fallbackId,
  };
}

function sanitizeDocumentViewState(doc: Document): Document {
  const hasLegacyGroups = Object.prototype.hasOwnProperty.call(doc, "groups");
  const nodes = sanitizeBranchTones(doc);
  const normalizedDoc = { ...doc, nodes };
  const nodePositions = sanitizeNodePositions(normalizedDoc, doc.nodePositions);
  const edgeAnchors = sanitizeEdgeAnchors(normalizedDoc, doc.edgeAnchors);
  const customLinks = sanitizeCustomLinks(normalizedDoc, doc.customLinks);
  const stickyNotes = sanitizeStickyNotes(doc.stickyNotes);
  const cardSizes = Object.fromEntries(
    Object.entries(nodes).map(([id, node]) => [id, doc.cardSizes?.[id] ?? getNodeSize(node)]),
  );
  const branchDirections = sanitizeBranchDirections(
    { rootId: doc.rootId, nodes, nodePositions, cardSizes },
    doc.branchDirections,
  );
  const cursorAncestors = new Set(getAncestorIds(normalizedDoc, doc.cursorId));
  const collapsedNodeIds = sanitizeCollapsedNodeIds(
    normalizedDoc,
    doc.collapsedNodeIds,
  ).filter((id) => !cursorAncestors.has(id));
  if (
    collapsedNodeIds.length === doc.collapsedNodeIds.length &&
    collapsedNodeIds.every((id, index) => id === doc.collapsedNodeIds[index])
  ) {
    const positionIds = Object.keys(nodePositions);
    const currentPositionIds = Object.keys(doc.nodePositions ?? {});
    const directionIds = Object.keys(branchDirections).sort();
    const currentDirectionIds = Object.keys(doc.branchDirections ?? {}).sort();
    const edgeAnchorIds = Object.keys(edgeAnchors);
    const currentEdgeAnchorIds = Object.keys(doc.edgeAnchors ?? {});
    const customLinkIds = Object.keys(customLinks);
    const currentCustomLinkIds = Object.keys(doc.customLinks ?? {});
    const stickyNoteIds = Object.keys(stickyNotes);
    const currentStickyNoteIds = Object.keys(doc.stickyNotes ?? {});
    const positionsEqual =
      positionIds.length === currentPositionIds.length &&
      positionIds.every((id) => {
        const current = doc.nodePositions?.[id];
        const next = nodePositions[id];
        return current?.x === next.x && current?.y === next.y;
      });
    const directionsEqual =
      directionIds.length === currentDirectionIds.length &&
      directionIds.every(
        (id, index) =>
          id === currentDirectionIds[index] && branchDirections[id] === doc.branchDirections?.[id],
      );
    const edgeAnchorsEqual =
      edgeAnchorIds.length === currentEdgeAnchorIds.length &&
      edgeAnchorIds.every((id) => {
        const current = doc.edgeAnchors?.[id];
        const next = edgeAnchors[id];
        return current?.from === next.from && current?.to === next.to;
      });
    const customLinksEqual =
      customLinkIds.length === currentCustomLinkIds.length &&
      customLinkIds.every((id) => {
        const current = doc.customLinks?.[id];
        const next = customLinks[id];
        return (
          current?.id === next.id &&
          current?.fromId === next.fromId &&
          current?.toId === next.toId
        );
      });
    const stickyNotesEqual =
      stickyNoteIds.length === currentStickyNoteIds.length &&
      stickyNoteIds.every((id) => {
        const current = doc.stickyNotes?.[id];
        const next = stickyNotes[id];
        return (
          current?.id === next.id &&
          current?.text === next.text &&
          current?.position.x === next.position.x &&
          current?.position.y === next.position.y
        );
      });
    const sizesEqual = JSON.stringify(cardSizes) === JSON.stringify(doc.cardSizes ?? {});
    if (
      !hasLegacyGroups &&
      positionsEqual &&
      directionsEqual &&
      nodes === doc.nodes &&
      edgeAnchorsEqual &&
      customLinksEqual &&
      stickyNotesEqual &&
      sizesEqual
    ) return doc;
  }
  return {
    ...withoutLegacyGroups(doc),
    collapsedNodeIds,
    nodes,
    nodePositions,
    branchDirections,
    edgeAnchors,
    customLinks,
    stickyNotes,
    cardSizes,
    viewport: sanitizeViewport(doc.viewport),
    selection: sanitizeSelection(doc.selection, nodes, doc.cursorId),
  };
}

function normalizeFocusRoot(state: EditorAppState): EditorAppState {
  if (!state.focusRootId) return state;
  const doc = state.workspace.documents[state.workspace.activeDocId];
  if (
    doc?.nodes[state.focusRootId] &&
    isDescendantOrSelf(doc, doc.cursorId, state.focusRootId)
  ) {
    return state;
  }
  return { ...state, focusRootId: null };
}

function updateDocById(
  state: EditorAppState,
  docId: DocId,
  updater: (doc: Document) => Document,
): EditorAppState {
  const current = state.workspace.documents[docId];
  if (!current) return state;
  const updated = updater(current);
  if (updated === current) {
    return state;
  }
  const historyNormalized = {
    ...updated,
    undoStack: trimHistory(updated.undoStack),
    redoStack: trimHistory(updated.redoStack),
  };
  return {
    ...state,
    workspace: {
      ...state.workspace,
      documents: {
        ...state.workspace.documents,
        [docId]: historyNormalized,
      },
    },
  };
}

function updateActiveDoc(state: EditorAppState, updater: (doc: Document) => Document): EditorAppState {
  return updateDocById(state, state.workspace.activeDocId, updater);
}

function collectProtectedNodeIds(doc: Document, nodeId: NodeId): NodeId[] {
  const protectedIds: NodeId[] = [];
  let currentId: NodeId | null = nodeId;
  while (currentId) {
    protectedIds.push(currentId);
    currentId = doc.nodes[currentId]?.parentId ?? null;
  }
  return protectedIds;
}

export function editorReducer(state: EditorAppState, action: EditorAction): EditorAppState {
  switch (action.type) {
    case "finishHydration": {
      if (state.hydrated) return state;
      if (!action.workspace) {
        const docId = state.workspace.activeDocId;
        const doc = state.workspace.documents[docId];
        return {
          ...state,
          hydrated: true,
          mode: "insert",
          insertOrigin: { docId, snapshot: cloneDocumentState(doc) },
        };
      }
      return {
        ...state,
        hydrated: true,
        mode: "normal",
        insertOrigin: null,
        noteEditOrigin: null,
        closeConfirmDocId: null,
        focusRootId: null,
        workspace: sanitizeWorkspace(action.workspace),
      };
    }
    case "startFreshWorkspace": {
      const created = createInitialDocument("");
      return {
        ...state,
        workspace: {
          schemaVersion: 3,
          tabs: [{ docId: created.docId }],
          activeDocId: created.docId,
          documents: { [created.docId]: created.doc },
        },
        mode: "insert",
        insertOrigin: { docId: created.docId, snapshot: cloneDocumentState(created.doc) },
        noteEditOrigin: null,
        stickyEditOrigin: null,
        closeConfirmDocId: null,
        focusRootId: null,
        hydrated: true,
        saveRevision: state.saveRevision + 1,
      };
    }
    case "setActiveDoc": {
      if (state.mode === "insert") return state;
      if (!state.workspace.documents[action.docId]) return state;
      if (action.docId === state.workspace.activeDocId) return state;
      return bumpSaveRevision({
        ...state,
        focusRootId: null,
        workspace: {
          ...state.workspace,
          activeDocId: action.docId,
        },
      });
    }
    case "switchDocNext": {
      if (state.mode === "insert") return state;
      const index = state.workspace.tabs.findIndex(
        (tab) => tab.docId === state.workspace.activeDocId,
      );
      if (index === -1) return state;
      const next = state.workspace.tabs[(index + 1) % state.workspace.tabs.length];
      if (next.docId === state.workspace.activeDocId) return state;
      return bumpSaveRevision({
        ...state,
        focusRootId: null,
        workspace: { ...state.workspace, activeDocId: next.docId },
      });
    }
    case "switchDocPrev": {
      if (state.mode === "insert") return state;
      const index = state.workspace.tabs.findIndex(
        (tab) => tab.docId === state.workspace.activeDocId,
      );
      if (index === -1) return state;
      const nextIndex = (index - 1 + state.workspace.tabs.length) % state.workspace.tabs.length;
      const prev = state.workspace.tabs[nextIndex];
      if (prev.docId === state.workspace.activeDocId) return state;
      return bumpSaveRevision({
        ...state,
        focusRootId: null,
        workspace: { ...state.workspace, activeDocId: prev.docId },
      });
    }
    case "createDoc": {
      if (state.mode === "insert") return state;
      const created = action.imported
        ? { docId: action.imported.id, doc: action.imported }
        : createInitialDocument("");
      return bumpSaveRevision({
        ...state,
        focusRootId: null,
        mode: action.imported ? "normal" : "insert",
        insertOrigin: action.imported ? null : { docId: created.docId, snapshot: cloneDocumentState(created.doc) },
        noteEditOrigin: null,
        stickyEditOrigin: null,
        workspace: {
          ...state.workspace,
          schemaVersion: 3,
          tabs: [...state.workspace.tabs, { docId: created.docId }],
          activeDocId: created.docId,
          documents: {
            ...state.workspace.documents,
            [created.docId]: created.doc,
          },
        },
      });
    }
    case "requestCloseActiveDoc": {
      return editorReducer(state, { type: "requestCloseDoc", docId: state.workspace.activeDocId });
    }
    case "requestCloseDoc": {
      if (state.mode === "insert") return state;
      if (state.workspace.tabs.length <= 1) return state;
      if (state.closeConfirmDocId) return state;
      if (!state.workspace.documents[action.docId]) return state;
      return { ...state, closeConfirmDocId: action.docId };
    }
    case "cancelCloseConfirm": {
      if (!state.closeConfirmDocId) return state;
      return { ...state, closeConfirmDocId: null };
    }
    case "closeActiveDoc": {
      if (state.mode === "insert") return state;
      if (state.workspace.tabs.length <= 1) return state;

      const closingDocId = state.closeConfirmDocId ?? state.workspace.activeDocId;
      const closingIndex = state.workspace.tabs.findIndex(
        (tab) => tab.docId === closingDocId,
      );
      if (closingIndex === -1) return state;

      const nextTabs = state.workspace.tabs.filter((tab) => tab.docId !== closingDocId);
      const nextActiveTab = nextTabs[Math.min(closingIndex, nextTabs.length - 1)];
      const { [closingDocId]: _, ...restDocuments } = state.workspace.documents;

      return bumpSaveRevision({
        ...state,
        closeConfirmDocId: null,
        focusRootId: null,
        workspace: {
          ...state.workspace,
          schemaVersion: 3,
          tabs: nextTabs,
          activeDocId:
            closingDocId === state.workspace.activeDocId
              ? nextActiveTab.docId
              : state.workspace.activeDocId,
          documents: restDocuments,
        },
      });
    }
    case "applyDocumentState": {
      if (state.mode === "insert") return state;

      const next = updateDocById(state, action.docId, (doc) => {
        const rootNode = action.nextState.nodes[action.nextState.rootId];
        if (!rootNode || rootNode.parentId !== null) return doc;

        const cursorId = action.nextState.nodes[action.nextState.cursorId]
          ? action.nextState.cursorId
          : action.nextState.rootId;
        if (!action.nextState.nodes[cursorId]) return doc;

        const normalizedNext: DocumentState = cloneDocumentState({
          rootId: action.nextState.rootId,
          cursorId,
          nodes: action.nextState.nodes,
          nodePositions: sanitizeNodePositions(action.nextState, action.nextState.nodePositions),
          branchDirections: action.nextState.branchDirections ?? doc.branchDirections,
          edgeAnchors: sanitizeEdgeAnchors(action.nextState, {
            ...doc.edgeAnchors,
            ...(action.nextState.edgeAnchors ?? {}),
          }),
          customLinks: sanitizeCustomLinks(action.nextState, action.nextState.customLinks),
          stickyNotes: sanitizeStickyNotes(action.nextState.stickyNotes),
          cardSizes: action.nextState.cardSizes ?? doc.cardSizes,
        });
        const currentSnapshot = cloneDocumentState(doc);
        if (documentStateEquals(currentSnapshot, normalizedNext)) return doc;

        return sanitizeDocumentViewState({
          ...doc,
          ...normalizedNext,
          collapsedNodeIds: sanitizeCollapsedNodeIds(
            normalizedNext,
            doc.collapsedNodeIds,
          ),
          undoStack: [...doc.undoStack, currentSnapshot],
          redoStack: [],
        });
      });

      if (next === state) return state;
      return bumpSaveRevision(normalizeFocusRoot(next));
    }
    case "deleteNode": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        if (doc.cursorId === doc.rootId) return doc;
        const snapshot = cloneDocumentState(doc);
        const updated = deleteCursorNodeAndPromoteChildren(doc);
        if (updated === doc) return doc;
        return sanitizeDocumentViewState({
          ...updated,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        });
      });
      if (next === state) return state;
      return bumpSaveRevision(normalizeFocusRoot(next));
    }
    case "deleteNodes": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const ids = [...new Set(action.nodeIds)].filter((id) => id !== doc.rootId && doc.nodes[id]);
        if (ids.length === 0) return doc;
        const snapshot = cloneDocumentState(doc);
        let updated = doc;
        for (const nodeId of ids) {
          if (!updated.nodes[nodeId]) continue;
          updated = deleteCursorNodeAndPromoteChildren({ ...updated, cursorId: nodeId });
        }
        return sanitizeDocumentViewState({
          ...updated,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
          selection: { ...doc.selection, cardIds: [updated.cursorId] },
        });
      });
      return next === state ? state : bumpSaveRevision(normalizeFocusRoot(next));
    }
    case "duplicateNodes": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const sourceIds = [...new Set(action.nodeIds)].filter((id) => doc.nodes[id]);
        if (sourceIds.length === 0) return doc;
        const snapshot = cloneDocumentState(doc);
        const nodes = { ...doc.nodes };
        const nodePositions = { ...doc.nodePositions };
        const branchDirections = { ...doc.branchDirections };
        const cardSizes = { ...doc.cardSizes };
        const createdIds: NodeId[] = [];
        for (const sourceId of sourceIds) {
          const source = doc.nodes[sourceId];
          const id = generateId();
          const parentId = source.parentId ?? doc.rootId;
          nodes[id] = {
            ...source,
            id,
            parentId,
            childrenIds: [],
            branchTone: parentId === doc.rootId ? undefined : source.branchTone,
          };
          const parent = nodes[parentId];
          if (parent) nodes[parentId] = { ...parent, childrenIds: [...parent.childrenIds, id] };
          const position = doc.nodePositions[sourceId] ?? { x: 0, y: 0 };
          nodePositions[id] = { x: position.x + 24, y: position.y + 24 };
          branchDirections[id] = doc.branchDirections[sourceId] ?? "e";
          cardSizes[id] = { ...(doc.cardSizes[sourceId] ?? getNodeSize(source)) };
          createdIds.push(id);
        }
        const cursorId = createdIds[0];
        return sanitizeDocumentViewState({
          ...doc,
          nodes,
          nodePositions,
          branchDirections,
          cardSizes,
          cursorId,
          selection: { cardIds: createdIds, lastEditedCardId: cursorId },
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        });
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "selectNode": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        if (!doc.nodes[action.nodeId]) return doc;
        if (doc.cursorId === action.nodeId) return doc;
        return { ...doc, cursorId: action.nodeId, selection: { ...doc.selection, cardIds: [action.nodeId] } };
      });
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "selectNodeReveal": {
      if (state.mode === "insert") return state;
      const doc = state.workspace.documents[state.workspace.activeDocId];
      if (!doc.nodes[action.nodeId]) return state;

      const ancestors = new Set(getAncestorIds(doc, action.nodeId));
      const collapsedNodeIds = doc.collapsedNodeIds.filter((id) => !ancestors.has(id));
      const focusRootId =
        state.focusRootId &&
        isDescendantOrSelf(doc, action.nodeId, state.focusRootId)
          ? state.focusRootId
          : null;
      const next = updateActiveDoc(
        { ...state, focusRootId },
        (current) => ({
          ...current,
          cursorId: action.nodeId,
          selection: { ...current.selection, cardIds: [action.nodeId] },
          collapsedNodeIds,
        }),
      );
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "moveCursor": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const projection = buildVisibleTreeProjection(doc, state.focusRootId);
        const visibleDoc: Document = { ...doc, ...projection.state };
        const moved = moveCursor(visibleDoc, action.direction);
        if (moved.cursorId === doc.cursorId) return doc;
        return { ...doc, cursorId: moved.cursorId, selection: { ...doc.selection, cardIds: [moved.cursorId] } };
      });
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "toggleNodeCollapsed":
    case "collapseNode":
    case "expandNode": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const nodeId = action.nodeId ?? doc.cursorId;
        const node = doc.nodes[nodeId];
        if (!node || node.childrenIds.length === 0) return doc;
        const collapsed = new Set(doc.collapsedNodeIds);
        const isCollapsed = collapsed.has(nodeId);
        const shouldCollapse =
          action.type === "collapseNode" ||
          (action.type === "toggleNodeCollapsed" && !isCollapsed);
        if (shouldCollapse) {
          collapsed.add(nodeId);
        } else {
          collapsed.delete(nodeId);
        }
        const cursorId =
          shouldCollapse &&
          doc.cursorId !== nodeId &&
          isDescendantOrSelf(doc, doc.cursorId, nodeId)
            ? nodeId
            : doc.cursorId;
        return { ...doc, cursorId, collapsedNodeIds: [...collapsed] };
      });
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "collapseAllVisible": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const rootId = state.focusRootId ?? doc.rootId;
        const collapsed = new Set(doc.collapsedNodeIds);
        for (const nodeId of collectBranchNodeIds(doc, rootId)) {
          collapsed.add(nodeId);
        }
        return { ...doc, cursorId: rootId, collapsedNodeIds: [...collapsed] };
      });
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "expandAllVisible": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const rootId = state.focusRootId ?? doc.rootId;
        const branchIds = new Set(collectBranchNodeIds(doc, rootId));
        const collapsedNodeIds = doc.collapsedNodeIds.filter((id) => !branchIds.has(id));
        if (collapsedNodeIds.length === doc.collapsedNodeIds.length) return doc;
        return { ...doc, collapsedNodeIds };
      });
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "enterFocus": {
      if (state.mode === "insert") return state;
      const doc = state.workspace.documents[state.workspace.activeDocId];
      if (!doc.nodes[doc.cursorId] || state.focusRootId === doc.cursorId) return state;
      if (!doc.collapsedNodeIds.includes(doc.cursorId)) {
        return { ...state, focusRootId: doc.cursorId };
      }
      const next = updateActiveDoc(
        { ...state, focusRootId: doc.cursorId },
        (current) => ({
          ...current,
          collapsedNodeIds: current.collapsedNodeIds.filter(
            (nodeId) => nodeId !== current.cursorId,
          ),
        }),
      );
      return next === state ? state : bumpSaveRevision(next);
    }
    case "setFocusRoot": {
      if (state.mode === "insert") return state;
      const doc = state.workspace.documents[state.workspace.activeDocId];
      if (!doc.nodes[action.nodeId]) return state;
      const next = updateActiveDoc(
        { ...state, focusRootId: action.nodeId },
        (current) => ({
          ...current,
          cursorId: action.nodeId,
          collapsedNodeIds: current.collapsedNodeIds.filter(
            (nodeId) => nodeId !== action.nodeId,
          ),
        }),
      );
      return bumpSaveRevision(next);
    }
    case "exitFocus": {
      if (!state.focusRootId) return state;
      return { ...state, focusRootId: null };
    }
    case "focusParent": {
      if (state.mode === "insert" || !state.focusRootId) return state;
      const doc = state.workspace.documents[state.workspace.activeDocId];
      const parentId = doc.nodes[state.focusRootId]?.parentId;
      if (!parentId) {
        return bumpSaveRevision({
          ...state,
          focusRootId: null,
          workspace: {
            ...state.workspace,
            documents: {
              ...state.workspace.documents,
              [doc.id]: { ...doc, cursorId: doc.rootId },
            },
          },
        });
      }
      const next = updateActiveDoc(
        { ...state, focusRootId: parentId },
        (current) => ({
          ...current,
          cursorId: parentId,
          collapsedNodeIds: current.collapsedNodeIds.filter(
            (nodeId) => nodeId !== parentId,
          ),
        }),
      );
      return bumpSaveRevision(next);
    }
    case "swapSibling": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const snapshot = cloneDocumentState(doc);
        const updated = swapSibling(doc, action.direction);
        if (updated === doc) return doc;
        return {
          ...updated,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "reparentNode": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const snapshot = cloneDocumentState(doc);
        const updated = sanitizeDocumentViewState(reparentNode(doc, action.direction));
        if (updated === doc) return doc;
        return { ...updated, undoStack: [...doc.undoStack, snapshot], redoStack: [] };
      });
      if (next === state) return state;
      return bumpSaveRevision(normalizeFocusRoot(next));
    }
    case "enterInsert": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      const doc = state.workspace.documents[docId];
      const snapshot = cloneDocumentState(doc);
      return {
        ...state,
        mode: "insert",
        insertOrigin: { docId, snapshot },
        noteEditOrigin: null,
        stickyEditOrigin: null,
      };
    }
    case "addChildAndInsert": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      const before = cloneDocumentState(state.workspace.documents[docId]);
      const nextState = updateActiveDoc(state, (doc) => {
        const result = addChild(doc);
        return sanitizeDocumentViewState({
          ...result.updated,
          selection: { cardIds: [result.newNodeId], lastEditedCardId: result.newNodeId },
        });
      });
      return bumpSaveRevision({
        ...nextState,
        mode: "insert",
        insertOrigin: { docId, snapshot: before },
        noteEditOrigin: null,
        stickyEditOrigin: null,
      });
    }
    case "addChildInDirectionAndInsert": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      const before = cloneDocumentState(state.workspace.documents[docId]);
      const nextState = updateActiveDoc(state, (doc) => {
        if (!doc.nodes[action.parentId]) return doc;
        const result = addChild(
          { ...doc, cursorId: action.parentId },
          action.direction,
        );
        return sanitizeDocumentViewState({
          ...result.updated,
          selection: { cardIds: [result.newNodeId], lastEditedCardId: result.newNodeId },
        });
      });
      if (nextState === state) return state;
      return bumpSaveRevision({
        ...nextState,
        mode: "insert",
        insertOrigin: { docId, snapshot: before },
        noteEditOrigin: null,
        stickyEditOrigin: null,
      });
    }
    case "addChildAtPosition": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      const before = cloneDocumentState(state.workspace.documents[docId]);
      const nextState = updateActiveDoc(state, (doc) => {
        const parentId = doc.cursorId;
        const result = addChild(doc);
        const parentPoint = doc.nodePositions[parentId] ?? { x: 0, y: 0 };
        const direction = inferBranchDirection(
          parentPoint,
          action.point,
          doc.cardSizes[parentId],
          result.updated.cardSizes?.[result.newNodeId] ?? getNodeSize(result.updated.nodes[result.newNodeId]),
          result.updated.branchDirections[result.newNodeId] ?? "e",
        );
        return sanitizeDocumentViewState({
          ...result.updated,
          nodePositions: {
            ...result.updated.nodePositions,
            [result.newNodeId]: { ...action.point },
          },
          branchDirections: {
            ...result.updated.branchDirections,
            [result.newNodeId]: direction,
          },
          selection: { cardIds: [result.newNodeId], lastEditedCardId: result.newNodeId },
        });
      });
      return bumpSaveRevision({
        ...nextState,
        mode: "insert",
        insertOrigin: { docId, snapshot: before },
        noteEditOrigin: null,
        stickyEditOrigin: null,
      });
    }
    case "addSiblingAndInsert": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      const before = cloneDocumentState(state.workspace.documents[docId]);
      const nextState = updateActiveDoc(state, (doc) => {
        const result = addSibling(doc);
        return {
          ...result.updated,
          selection: { cardIds: [result.newNodeId], lastEditedCardId: result.newNodeId },
        };
      });
      return bumpSaveRevision({
        ...normalizeFocusRoot(nextState),
        mode: "insert",
        insertOrigin: { docId, snapshot: before },
        noteEditOrigin: null,
        stickyEditOrigin: null,
      });
    }
    case "setCursorText": {
      if (state.mode !== "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const cursor = doc.nodes[doc.cursorId];
        if (!cursor) return doc;
        if (cursor.text === action.text) return doc;
        const previousSize = getDocumentNodeSize(doc, cursor.id);
        const nextCursor = { ...cursor, text: action.text };
        const nodes = {
          ...doc.nodes,
          [cursor.id]: nextCursor,
        };
        const nextDoc = {
          ...doc,
          nodes,
          cardSizes: { ...doc.cardSizes, [cursor.id]: getNodeSize(nextCursor) },
          selection: { ...doc.selection, lastEditedCardId: cursor.id },
        };
        const nextSize = getDocumentNodeSize(nextDoc, cursor.id);
        if (nextSize.width === previousSize.width && nextSize.height === previousSize.height) {
          return nextDoc;
        }
        const nodePositions = sanitizeNodePositions(doc, doc.nodePositions);
        const point = nodePositions[cursor.id];
        if (!point) return { ...nextDoc, nodePositions };
        // Keep the edge facing the parent fixed when a west or north branch grows.
        const direction = doc.branchDirections[cursor.id];
        const preferred = {
          x: point.x + (direction?.includes("w") ? previousSize.width - nextSize.width : 0),
          y: point.y + (direction?.includes("n") ? previousSize.height - nextSize.height : 0),
        };
        nodePositions[cursor.id] = preferred;
        if (nextSize.width <= previousSize.width && nextSize.height <= previousSize.height) {
          return { ...nextDoc, nodePositions };
        }
        return {
          ...nextDoc,
          nodePositions: makeSpaceForNode(
            {
              ...nextDoc,
              nodePositions,
            },
            preferred,
            getDocumentNodeSizes(nextDoc),
            nextSize,
            collectProtectedNodeIds(doc, cursor.id),
          ),
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "beginNoteEdit": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      const doc = state.workspace.documents[docId];
      return {
        ...state,
        noteEditOrigin: { docId, snapshot: cloneDocumentState(doc) },
      };
    }
    case "setCursorNote": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const cursor = doc.nodes[doc.cursorId];
        if (!cursor) return doc;
        const nextNote = normalizeNote(action.note);
        if (cursor.note === nextNote) return doc;
        return {
          ...doc,
          nodes: {
            ...doc.nodes,
            [cursor.id]: { ...cursor, note: nextNote },
          },
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "commitNoteEdit": {
      if (state.mode === "insert") return state;
      const origin = state.noteEditOrigin;
      const docId = state.workspace.activeDocId;
      const currentDoc = state.workspace.documents[docId];
      if (!origin || origin.docId !== docId) {
        return { ...state, noteEditOrigin: null };
      }
      if (documentStateEquals(origin.snapshot, currentDoc)) {
        return { ...state, noteEditOrigin: null };
      }

      const next = updateActiveDoc({ ...state, noteEditOrigin: null }, (doc) => ({
        ...doc,
        undoStack: [...doc.undoStack, origin.snapshot],
        redoStack: [],
      }));
      return bumpSaveRevision(next);
    }
    case "beginStickyEdit": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      const doc = state.workspace.documents[docId];
      return {
        ...state,
        stickyEditOrigin: { docId, snapshot: cloneDocumentState(doc) },
      };
    }
    case "setStickyNoteText": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const note = doc.stickyNotes[action.noteId];
        if (!note || note.text === action.text) return doc;
        return {
          ...doc,
          stickyNotes: {
            ...doc.stickyNotes,
            [note.id]: { ...note, text: action.text },
          },
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "commitStickyEdit": {
      if (state.mode === "insert") return state;
      const origin = state.stickyEditOrigin;
      const docId = state.workspace.activeDocId;
      if (!origin || origin.docId !== docId) {
        return { ...state, stickyEditOrigin: null };
      }

      const currentDoc = state.workspace.documents[docId];
      const note = currentDoc.stickyNotes[action.noteId];
      let stickyNotes = currentDoc.stickyNotes;
      if (note && note.text.trim() === "") {
        const { [action.noteId]: _, ...rest } = stickyNotes;
        stickyNotes = rest;
      }
      const updatedDoc =
        stickyNotes === currentDoc.stickyNotes
          ? currentDoc
          : { ...currentDoc, stickyNotes };
      if (documentStateEquals(origin.snapshot, updatedDoc)) {
        return { ...state, stickyEditOrigin: null };
      }

      const next = updateActiveDoc({ ...state, stickyEditOrigin: null }, (doc) => {
        return {
          ...updatedDoc,
          undoStack: [...doc.undoStack, origin.snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "setCursorColor": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const cursor = doc.nodes[doc.cursorId];
        if (!cursor) return doc;
        const nextColor = action.color ?? undefined;
        if (cursor.color === nextColor) return doc;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          nodes: {
            ...doc.nodes,
            [cursor.id]: {
              ...cursor,
              color: nextColor,
            },
          },
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      if (next === state) return state;
      return bumpSaveRevision(next);
    }
    case "moveNodes": {
      if (state.mode === "insert") return state;
      if (!Number.isFinite(action.dx) || !Number.isFinite(action.dy)) return state;
      if (action.dx === 0 && action.dy === 0) return state;
      const next = updateActiveDoc(state, (doc) => {
        const nodeIds = [...new Set(action.nodeIds)].filter((id) => Boolean(doc.nodes[id]));
        if (nodeIds.length === 0) return doc;
        const snapshot = cloneDocumentState(doc);
        const nodePositions = moveNodePositions(
          sanitizeNodePositions(doc, doc.nodePositions),
          nodeIds,
          action.dx,
          action.dy,
        );
        const movedIds = new Set(nodeIds);
        const branchDirections = { ...doc.branchDirections };
        for (const nodeId of nodeIds) {
          const node = doc.nodes[nodeId];
          if (!node?.parentId || movedIds.has(node.parentId)) continue;
          const parentPoint = nodePositions[node.parentId];
          const childPoint = nodePositions[nodeId];
          if (!parentPoint || !childPoint) continue;
          branchDirections[nodeId] = inferBranchDirection(
            parentPoint,
            childPoint,
            doc.cardSizes[node.parentId],
            doc.cardSizes[nodeId],
            branchDirections[nodeId] ?? "e",
          );
        }
        return {
          ...doc,
          nodePositions,
          branchDirections,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "setSelection": {
      const next = updateActiveDoc(state, (doc) => {
        const selection = sanitizeSelection(action.selection, doc.nodes, doc.cursorId);
        const same =
          selection.lastEditedCardId === doc.selection.lastEditedCardId &&
          selection.cardIds.length === doc.selection.cardIds.length &&
          selection.cardIds.every((id, index) => id === doc.selection.cardIds[index]);
        return same ? doc : { ...doc, selection };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "setViewport": {
      const next = updateActiveDoc(state, (doc) => {
        const viewport = sanitizeViewport(action.viewport);
        const same =
          viewport.x === doc.viewport.x &&
          viewport.y === doc.viewport.y &&
          viewport.zoom === doc.viewport.zoom &&
          viewport.initialized === doc.viewport.initialized;
        return same ? doc : { ...doc, viewport };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "addStickyNote": {
      if (state.mode === "insert") return state;
      if (action.note.text.trim() === "") return state;
      if (!Number.isFinite(action.note.position.x) || !Number.isFinite(action.note.position.y)) {
        return state;
      }
      const next = updateActiveDoc(state, (doc) => {
        if (doc.stickyNotes[action.note.id]) return doc;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          stickyNotes: {
            ...doc.stickyNotes,
            [action.note.id]: {
              id: action.note.id,
              text: action.note.text,
              position: { ...action.note.position },
            },
          },
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "moveStickyNote": {
      if (state.mode === "insert") return state;
      if (!Number.isFinite(action.dx) || !Number.isFinite(action.dy)) return state;
      if (action.dx === 0 && action.dy === 0) return state;
      const next = updateActiveDoc(state, (doc) => {
        const note = doc.stickyNotes[action.noteId];
        if (!note) return doc;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          stickyNotes: {
            ...doc.stickyNotes,
            [note.id]: {
              ...note,
              position: {
                x: note.position.x + action.dx,
                y: note.position.y + action.dy,
              },
            },
          },
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "deleteStickyNote": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        if (!doc.stickyNotes[action.noteId]) return doc;
        const { [action.noteId]: _, ...stickyNotes } = doc.stickyNotes;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          stickyNotes,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "addCustomLink": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const customLinks = sanitizeCustomLinks(doc, doc.customLinks);
        if (!canCreateCustomLink({ ...doc, customLinks }, action.fromId, action.toId)) {
          return doc;
        }
        const id = makeCustomLinkId(action.fromId, action.toId);
        const [fromId, toId] = [action.fromId, action.toId].sort();
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          customLinks: {
            ...customLinks,
            [id]: { id, fromId, toId },
          },
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "deleteCustomLink": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const customLinks = sanitizeCustomLinks(doc, doc.customLinks);
        if (!customLinks[action.linkId]) return doc;
        const { [action.linkId]: _, ...rest } = customLinks;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          customLinks: rest,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "autoLayout": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const rootId = action.scope === "all" ? doc.rootId : doc.cursorId;
        if (!doc.nodes[rootId]) return doc;
        const nodePositions = autoLayoutBranch(doc, rootId);
        const branchIds = collectSubtreeNodeIds(doc, rootId);
        const changed = branchIds.some((id) => {
          const before = doc.nodePositions[id];
          const after = nodePositions[id];
          return before?.x !== after?.x || before?.y !== after?.y;
        });
        if (!changed) return doc;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          nodePositions,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "setEdgeAnchor": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const currentAnchors = sanitizeEdgeAnchors(doc, doc.edgeAnchors);
        const current = currentAnchors[action.edgeKey] ?? { from: null, to: null };
        const updated = {
          ...current,
          [action.endpoint]: action.side,
        };
        const candidate = { ...currentAnchors };
        if (updated.from === null && updated.to === null) {
          delete candidate[action.edgeKey];
        } else {
          candidate[action.edgeKey] = updated;
        }
        const edgeAnchors = sanitizeEdgeAnchors(doc, candidate);
        if (edgeAnchorRecordsEqual(currentAnchors, edgeAnchors)) return doc;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          edgeAnchors,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "resetEdgeAnchors": {
      if (state.mode === "insert") return state;
      const next = updateActiveDoc(state, (doc) => {
        const currentAnchors = sanitizeEdgeAnchors(doc, doc.edgeAnchors);
        if (!currentAnchors[action.edgeKey]) return doc;
        const { [action.edgeKey]: _, ...edgeAnchors } = currentAnchors;
        const snapshot = cloneDocumentState(doc);
        return {
          ...doc,
          edgeAnchors,
          undoStack: [...doc.undoStack, snapshot],
          redoStack: [],
        };
      });
      return next === state ? state : bumpSaveRevision(next);
    }
    case "commitInsert": {
      if (state.mode !== "insert") return state;
      const origin = state.insertOrigin;
      const docId = state.workspace.activeDocId;
      const currentDoc = state.workspace.documents[docId];
      if (!origin || origin.docId !== docId) {
        return { ...state, mode: "normal", insertOrigin: null, noteEditOrigin: null };
      }

      if (documentStateEquals(origin.snapshot, currentDoc)) {
        return { ...state, mode: "normal", insertOrigin: null, noteEditOrigin: null };
      }

      const next = updateActiveDoc(
        { ...state, mode: "normal", insertOrigin: null, noteEditOrigin: null },
        (doc) => ({
          ...doc,
          undoStack: [...doc.undoStack, origin.snapshot],
          redoStack: [],
        }),
      );

      return bumpSaveRevision(next);
    }
    case "cancelInsert": {
      if (state.mode !== "insert") return state;
      const origin = state.insertOrigin;
      const docId = state.workspace.activeDocId;
      if (!origin || origin.docId !== docId) {
        return { ...state, mode: "normal", insertOrigin: null };
      }
      const next = updateActiveDoc(
        { ...state, mode: "normal", insertOrigin: null },
        (doc) => ({
          ...doc,
          ...cloneDocumentState(origin.snapshot),
          selection: { cardIds: [origin.snapshot.cursorId], lastEditedCardId: origin.snapshot.cursorId },
        }),
      );
      return bumpSaveRevision(next);
    }
    case "commitInsertAndContinue": {
      if (state.mode !== "insert") return state;
      const docId = state.workspace.activeDocId;
      const currentDoc = state.workspace.documents[docId];

      const origin = state.insertOrigin;
      if (!origin || origin.docId !== docId) {
        return {
          ...state,
          insertOrigin: { docId, snapshot: cloneDocumentState(currentDoc) },
          noteEditOrigin: null,
        };
      }

      if (documentStateEquals(origin.snapshot, currentDoc)) {
        return { ...state, mode: "normal", insertOrigin: null };
      }

      const next = updateActiveDoc(state, (doc) => ({
        ...doc,
        undoStack: [...doc.undoStack, origin.snapshot],
        redoStack: [],
      }));

      const nextDoc = next.workspace.documents[docId];
      return bumpSaveRevision({
        ...next,
        mode: "insert",
        insertOrigin: { docId, snapshot: cloneDocumentState(nextDoc) },
        noteEditOrigin: null,
      });
    }
    case "undo": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      if (state.workspace.documents[docId].undoStack.length === 0) return state;
      const next = updateActiveDoc(state, (doc) => {
        const prev = doc.undoStack[doc.undoStack.length - 1];
        if (!prev) return doc;
        const nextUndo = doc.undoStack.slice(0, -1);
        const currentSnapshot = cloneDocumentState(doc);
        return sanitizeDocumentViewState({
          ...doc,
          ...cloneDocumentState(prev),
          undoStack: nextUndo,
          redoStack: [...doc.redoStack, currentSnapshot],
        });
      });
      return bumpSaveRevision(normalizeFocusRoot(next));
    }
    case "redo": {
      if (state.mode === "insert") return state;
      const docId = state.workspace.activeDocId;
      if (state.workspace.documents[docId].redoStack.length === 0) return state;
      const next = updateActiveDoc(state, (doc) => {
        const redoSnapshot = doc.redoStack[doc.redoStack.length - 1];
        if (!redoSnapshot) return doc;
        const nextRedo = doc.redoStack.slice(0, -1);
        const currentSnapshot = cloneDocumentState(doc);
        return sanitizeDocumentViewState({
          ...doc,
          ...cloneDocumentState(redoSnapshot),
          redoStack: nextRedo,
          undoStack: [...doc.undoStack, currentSnapshot],
        });
      });
      return bumpSaveRevision(normalizeFocusRoot(next));
    }
    default:
      return state;
  }
}
