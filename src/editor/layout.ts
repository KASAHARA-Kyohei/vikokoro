import { directionTangent, directionVector } from "./domain/branchDirections";
import type {
  AnchorSide,
  BranchDirection,
  CanvasPoint,
  DocumentState,
  EdgeAnchor,
  Node,
  NodeId,
} from "./types";

export const NODE_WIDTH = 180;
export const NODE_HEIGHT = 34;
export const NODE_MAX_WIDTH = 320;
export const STICKY_NOTE_WIDTH = 180;
export const STICKY_NOTE_HEIGHT = 120;
export const H_GAP = 80;
export const V_GAP = 16;
export const PADDING_X = 48;
export const PADDING_Y = 48;
export const CANVAS_ORIGIN_X = 2048;
export const CANVAS_ORIGIN_Y = 2048;
// Match .node and .nodeInput horizontal insets, including their borders.
const NODE_PADDING_X = 50;
const NODE_RADIUS = 10;
const NODE_PADDING_Y = 14;
const NODE_LINE_HEIGHT = 20;

export type NodePosition = CanvasPoint & { depth: number };
export type NodeSize = { width: number; height: number };

export type LayoutResult = {
  bounds: (CanvasPoint & NodeSize) | null;
  positions: Record<NodeId, NodePosition>;
  sizes: Record<NodeId, NodeSize>;
  contentWidth: number;
  contentHeight: number;
  offset: CanvasPoint;
};

const DEFAULT_NODE_SIZE: NodeSize = { width: NODE_WIDTH, height: NODE_HEIGHT };
const ROOT_MIN_SIZE: NodeSize = { width: 220, height: 46 };

function estimateCharacterWidth(character: string): number {
  if (character === "\t") return 28;
  if (character === " ") return 4;
  if (/[\u0000-\u007f]/.test(character)) {
    if (/[Wm@%]/.test(character)) return 14;
    if (/[A-Zw#&]/.test(character)) return 10;
    if (/[ijl.,:;'!|]/.test(character)) return 5;
    return 8;
  }
  return 14;
}

function estimateTextWidth(text: string): number {
  return Array.from(text).reduce(
    (width, character) => width + estimateCharacterWidth(character),
    0,
  );
}

function countWrappedLine(line: string, contentWidth: number): number {
  if (line.length === 0) return 1;
  let lines = 1;
  let currentWidth = 0;
  const tokens = line.match(/\s+|[^\s]+/gu) ?? [];
  for (const token of tokens) {
    const tokenWidth = estimateTextWidth(token);
    const isWhitespace = /^\s+$/u.test(token);
    if (isWhitespace && currentWidth === 0) continue;
    if (currentWidth + tokenWidth <= contentWidth) {
      currentWidth += tokenWidth;
      continue;
    }
    if (tokenWidth <= contentWidth) {
      lines += 1;
      currentWidth = isWhitespace ? 0 : tokenWidth;
      continue;
    }
    if (currentWidth > 0) {
      lines += 1;
      currentWidth = 0;
    }
    for (const character of Array.from(token)) {
      const characterWidth = estimateCharacterWidth(character);
      if (currentWidth > 0 && currentWidth + characterWidth > contentWidth) {
        lines += 1;
        currentWidth = characterWidth;
      } else {
        currentWidth += characterWidth;
      }
    }
  }
  return lines;
}

function countWrappedLines(text: string, contentWidth: number): number {
  return text
    .split("\n")
    .reduce((total, line) => total + countWrappedLine(line, contentWidth), 0);
}

export function getNodeSize(node: Pick<Node, "text">): NodeSize {
  const lines = node.text.split("\n");
  const longestLineWidth = Math.max(0, ...lines.map(estimateTextWidth));
  const width = Math.min(
    NODE_MAX_WIDTH,
    Math.max(NODE_WIDTH, Math.ceil(longestLineWidth + NODE_PADDING_X)),
  );
  const lineCount = countWrappedLines(node.text, width - NODE_PADDING_X);
  const height = Math.max(NODE_HEIGHT, lineCount * NODE_LINE_HEIGHT + NODE_PADDING_Y);
  return { width, height };
}

export function getNodeEditorPaddingY(
  node: Pick<Node, "text">,
  renderedSize: NodeSize,
): number {
  const contentWidth = Math.max(1, renderedSize.width - NODE_PADDING_X);
  const textHeight = countWrappedLines(node.text, contentWidth) * NODE_LINE_HEIGHT;
  const borderHeight = 4;
  return Math.max(5, Math.floor((renderedSize.height - textHeight - borderHeight) / 2));
}

export function getNodeSizes(
  nodes: Record<NodeId, Pick<Node, "text">>,
): Record<NodeId, NodeSize> {
  return Object.fromEntries(
    Object.entries(nodes).map(([nodeId, node]) => [nodeId, getNodeSize(node)]),
  );
}

type SizedDocument = Pick<DocumentState, "rootId" | "nodes"> & { cardSizes?: DocumentState["cardSizes"] };

export function getDocumentNodeSize(doc: SizedDocument, id: NodeId): NodeSize {
  const measured = getNodeSize(doc.nodes[id]);
  const saved = doc.cardSizes?.[id];
  const minimum = id === doc.rootId ? ROOT_MIN_SIZE : DEFAULT_NODE_SIZE;
  return {
    width: Math.max(minimum.width, measured.width, saved?.width ?? 0),
    height: Math.max(minimum.height, measured.height, saved?.height ?? 0),
  };
}

export function getDocumentNodeSizes(doc: SizedDocument): Record<NodeId, NodeSize> {
  return Object.fromEntries(Object.keys(doc.nodes).map(id => [id, getDocumentNodeSize(doc, id)]));
}

function collectDepths(
  doc: Pick<DocumentState, "rootId" | "nodes">,
  rootId: NodeId = doc.rootId,
): Record<NodeId, number> {
  const depths: Record<NodeId, number> = {};
  const stack: Array<{ id: NodeId; depth: number }> = [{ id: rootId, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (depths[current.id] !== undefined) continue;
    const node = doc.nodes[current.id];
    if (!node) continue;
    depths[current.id] = current.depth;
    for (let index = node.childrenIds.length - 1; index >= 0; index -= 1) {
      stack.push({ id: node.childrenIds[index], depth: current.depth + 1 });
    }
  }
  return depths;
}

function computeLegacyTreePositions(
  doc: Pick<DocumentState, "rootId" | "nodes">,
  rootId: NodeId = doc.rootId,
): Record<NodeId, CanvasPoint> {
  const positions: Record<NodeId, CanvasPoint> = {};
  const sizes = getDocumentNodeSizes(doc);
  const depths = collectDepths(doc, rootId);
  const maxWidthByDepth: Record<number, number> = {};
  for (const [nodeId, depth] of Object.entries(depths)) {
    maxWidthByDepth[depth] = Math.max(
      maxWidthByDepth[depth] ?? NODE_WIDTH,
      sizes[nodeId]?.width ?? NODE_WIDTH,
    );
  }
  const xByDepth: Record<number, number> = { 0: 0 };
  const maxDepth = Math.max(0, ...Object.values(depths));
  for (let depth = 1; depth <= maxDepth; depth += 1) {
    xByDepth[depth] =
      xByDepth[depth - 1] + (maxWidthByDepth[depth - 1] ?? NODE_WIDTH) + H_GAP;
  }
  type SubtreeLayout = {
    centerY: number;
    maxY: number;
    nodeIds: NodeId[];
  };

  const visit = (nodeId: NodeId, depth: number, startY: number): SubtreeLayout => {
    const node = doc.nodes[nodeId];
    if (!node) return { centerY: startY, maxY: startY, nodeIds: [] };
    const size = sizes[nodeId] ?? DEFAULT_NODE_SIZE;
    const children = node.childrenIds.filter((id) => Boolean(doc.nodes[id]));
    if (children.length === 0) {
      positions[nodeId] = { x: xByDepth[depth] ?? 0, y: startY };
      return {
        centerY: startY + size.height / 2,
        maxY: startY + size.height,
        nodeIds: [nodeId],
      };
    }

    const childLayouts: SubtreeLayout[] = [];
    let childStartY = startY;
    for (const childId of children) {
      const childLayout = visit(childId, depth + 1, childStartY);
      childLayouts.push(childLayout);
      childStartY = childLayout.maxY + V_GAP;
    }

    let centerY =
      (childLayouts[0].centerY + childLayouts[childLayouts.length - 1].centerY) / 2;
    const nodeY = centerY - size.height / 2;
    const nodeIds = [nodeId, ...childLayouts.flatMap((layout) => layout.nodeIds)];
    positions[nodeId] = { x: xByDepth[depth] ?? 0, y: nodeY };

    const minY = Math.min(nodeY, startY);
    let maxY = Math.max(
      nodeY + size.height,
      ...childLayouts.map((layout) => layout.maxY),
    );
    if (minY < startY) {
      const delta = startY - minY;
      for (const id of nodeIds) {
        positions[id].y += delta;
      }
      centerY += delta;
      maxY += delta;
    }

    return { centerY, maxY, nodeIds };
  };

  visit(rootId, 0, 0);
  return positions;
}

type DirectionalLayoutDocument = Pick<DocumentState, "rootId" | "nodes"> &
  Partial<Pick<DocumentState, "branchDirections" | "cardSizes">>;

function directionalPosition(
  parentPoint: CanvasPoint,
  parentSize: NodeSize,
  childSize: NodeSize,
  direction: BranchDirection,
  tangentOffset: number,
  outwardOffset = 0,
): CanvasPoint {
  const vector = directionVector(direction);
  const tangent = directionTangent(direction);
  const horizontalClearance = parentSize.width / 2 + childSize.width / 2 + H_GAP;
  const verticalClearance = parentSize.height / 2 + childSize.height / 2 + 58;
  const distance = Math.max(
    vector.x === 0 ? 0 : horizontalClearance / Math.abs(vector.x),
    vector.y === 0 ? 0 : verticalClearance / Math.abs(vector.y),
  ) + outwardOffset;
  const parentCenter = {
    x: parentPoint.x + parentSize.width / 2,
    y: parentPoint.y + parentSize.height / 2,
  };
  return {
    x:
      parentCenter.x +
      vector.x * distance +
      tangent.x * tangentOffset -
      childSize.width / 2,
    y:
      parentCenter.y +
      vector.y * distance +
      tangent.y * tangentOffset -
      childSize.height / 2,
  };
}

function layoutRectsOverlap(
  aPoint: CanvasPoint,
  aSize: NodeSize,
  bPoint: CanvasPoint,
  bSize: NodeSize,
): boolean {
  const gap = 18;
  return (
    aPoint.x < bPoint.x + bSize.width + gap &&
    aPoint.x + aSize.width + gap > bPoint.x &&
    aPoint.y < bPoint.y + bSize.height + gap &&
    aPoint.y + aSize.height + gap > bPoint.y
  );
}

function computeDirectionalTreePositions(
  doc: DirectionalLayoutDocument,
  rootId: NodeId,
): Record<NodeId, CanvasPoint> {
  const positions: Record<NodeId, CanvasPoint> = { [rootId]: { x: 0, y: 0 } };
  const sizes = getDocumentNodeSizes(doc);
  const placed = new Set<NodeId>([rootId]);
  const visited = new Set<NodeId>();

  const visit = (parentId: NodeId) => {
    if (visited.has(parentId)) return;
    visited.add(parentId);
    const parent = doc.nodes[parentId];
    const parentPoint = positions[parentId];
    if (!parent || !parentPoint) return;
    const parentSize = sizes[parentId] ?? DEFAULT_NODE_SIZE;
    const groups = new Map<BranchDirection, NodeId[]>();
    for (const childId of parent.childrenIds.filter((id) => Boolean(doc.nodes[id]))) {
      const direction = doc.branchDirections?.[childId] ?? "e";
      groups.set(direction, [...(groups.get(direction) ?? []), childId]);
    }

    for (const [direction, childIds] of groups) {
      const tangent = directionTangent(direction);
      const tangentUsesWidth = Math.abs(tangent.x) >= Math.abs(tangent.y);
      const slots = childIds.map((childId) => {
        const size = sizes[childId] ?? DEFAULT_NODE_SIZE;
        return (tangentUsesWidth ? size.width : size.height) + 26;
      });
      const totalSpan = slots.reduce((sum, value) => sum + value, 0);
      let cursor = -totalSpan / 2;
      for (let index = 0; index < childIds.length; index += 1) {
        const childId = childIds[index];
        const childSize = sizes[childId] ?? DEFAULT_NODE_SIZE;
        const tangentOffset = cursor + slots[index] / 2;
        cursor += slots[index];
        let outwardOffset = 0;
        let candidate = directionalPosition(
          parentPoint,
          parentSize,
          childSize,
          direction,
          tangentOffset,
        );
        for (let attempt = 0; attempt < 40; attempt += 1) {
          const collides = [...placed].some((otherId) => {
            if (otherId === parentId) return false;
            const otherPoint = positions[otherId];
            const otherSize = sizes[otherId] ?? DEFAULT_NODE_SIZE;
            return otherPoint
              ? layoutRectsOverlap(candidate, childSize, otherPoint, otherSize)
              : false;
          });
          if (!collides) break;
          outwardOffset += 32;
          candidate = directionalPosition(
            parentPoint,
            parentSize,
            childSize,
            direction,
            tangentOffset,
            outwardOffset,
          );
        }
        positions[childId] = candidate;
        placed.add(childId);
      }
    }

    for (const childId of parent.childrenIds) visit(childId);
  };

  visit(rootId);
  return positions;
}

export function computeTreePositions(
  doc: DirectionalLayoutDocument,
  rootId: NodeId = doc.rootId,
): Record<NodeId, CanvasPoint> {
  if (doc.branchDirections === undefined) return computeLegacyTreePositions(doc, rootId);
  return computeDirectionalTreePositions(doc, rootId);
}

export function isFiniteCanvasPoint(value: unknown): value is CanvasPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as CanvasPoint;
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function sanitizeNodePositions(
  doc: DirectionalLayoutDocument,
  input: Record<NodeId, CanvasPoint> | undefined,
): Record<NodeId, CanvasPoint> {
  let fallback: Record<NodeId, CanvasPoint> | undefined;
  const result: Record<NodeId, CanvasPoint> = {};
  for (const nodeId of Object.keys(doc.nodes)) {
    const point = input?.[nodeId];
    const resolved = isFiniteCanvasPoint(point)
      ? point
      : (fallback ??= computeTreePositions(doc))[nodeId] ?? { x: 0, y: 0 };
    result[nodeId] = { x: resolved.x, y: resolved.y };
  }
  return result;
}

export function computeLayout(doc: DocumentState): LayoutResult {
  const depths = collectDepths(doc);
  const sizes = getDocumentNodeSizes(doc);
  const source = sanitizeNodePositions(doc, doc.nodePositions);
  const ids = Object.keys(doc.nodes).filter((id) => source[id]);
  if (ids.length === 0) {
    return {
      bounds: null,
      positions: {},
      sizes: {},
      contentWidth: PADDING_X * 2,
      contentHeight: PADDING_Y * 2,
      offset: { x: PADDING_X, y: PADDING_Y },
    };
  }

  const stickyNotes = Object.values(doc.stickyNotes ?? {});
  const minX = Math.min(
    ...ids.map((id) => source[id].x),
    ...stickyNotes.map((note) => note.position.x),
  );
  const minY = Math.min(
    ...ids.map((id) => source[id].y),
    ...stickyNotes.map((note) => note.position.y),
  );
  const maxX = Math.max(
    ...ids.map((id) => source[id].x + (sizes[id]?.width ?? NODE_WIDTH)),
    ...stickyNotes.map((note) => note.position.x + STICKY_NOTE_WIDTH),
  );
  const maxY = Math.max(
    ...ids.map((id) => source[id].y + (sizes[id]?.height ?? NODE_HEIGHT)),
    ...stickyNotes.map((note) => note.position.y + STICKY_NOTE_HEIGHT),
  );
  const offset = {
    x: Math.max(CANVAS_ORIGIN_X, PADDING_X - minX),
    y: Math.max(CANVAS_ORIGIN_Y, PADDING_Y - minY),
  };
  const positions: Record<NodeId, NodePosition> = {};
  for (const id of ids) {
    positions[id] = {
      x: source[id].x + offset.x,
      y: source[id].y + offset.y,
      depth: depths[id] ?? 0,
    };
  }

  return {
    bounds: { x: minX + offset.x, y: minY + offset.y, width: maxX - minX, height: maxY - minY },
    positions,
    sizes,
    contentWidth: Math.max(
      PADDING_X * 2 + Math.max(...ids.map((id) => sizes[id]?.width ?? NODE_WIDTH)),
      maxX + offset.x + CANVAS_ORIGIN_X,
    ),
    contentHeight: Math.max(
      PADDING_Y * 2 + Math.max(...ids.map((id) => sizes[id]?.height ?? NODE_HEIGHT)),
      maxY + offset.y + CANVAS_ORIGIN_Y,
    ),
    offset,
  };
}

export function getEdgeEndpoints(
  from: CanvasPoint,
  to: CanvasPoint,
  anchor?: EdgeAnchor,
  fromSize: NodeSize = DEFAULT_NODE_SIZE,
  toSize: NodeSize = DEFAULT_NODE_SIZE,
): {
  from: CanvasPoint;
  to: CanvasPoint;
  fromSide: AnchorSide;
  toSide: AnchorSide;
} {
  const fromCenter = {
    x: from.x + fromSize.width / 2,
    y: from.y + fromSize.height / 2,
  };
  const toCenter = { x: to.x + toSize.width / 2, y: to.y + toSize.height / 2 };
  const dx = Math.abs(toCenter.x - fromCenter.x);
  const dy = Math.abs(toCenter.y - fromCenter.y);
  const horizontalGap = dx - (fromSize.width + toSize.width) / 2;
  const verticalGap = dy - (fromSize.height + toSize.height) / 2;
  // Favor the corridor between columns for fanned-out branches, even on wide cards.
  const useHorizontal = horizontalGap > 0
    ? verticalGap <= 0 || (horizontalGap >= Math.min(16, verticalGap) && dx * 2 >= dy)
    : verticalGap > 0 ? false : undefined;
  const automaticBoundaryPoint = (
    center: CanvasPoint,
    size: NodeSize,
    toward: CanvasPoint,
  ): { point: CanvasPoint; side: AnchorSide } => {
    const dx = toward.x - center.x;
    const dy = toward.y - center.y;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
      return { point: { x: center.x + size.width / 2, y: center.y }, side: "right" };
    }
    const xRatio = Math.abs(dx) / (size.width / 2);
    const yRatio = Math.abs(dy) / (size.height / 2);
    const horizontal = useHorizontal ?? xRatio >= yRatio;
    const scale = 1 / (horizontal ? xRatio : yRatio);
    const side: AnchorSide = horizontal
      ? dx >= 0 ? "right" : "left"
      : dy >= 0 ? "bottom" : "top";
    return {
      point: {
        x: center.x + Math.max(-size.width / 2, Math.min(size.width / 2, dx * scale)),
        y: center.y + Math.max(-size.height / 2, Math.min(size.height / 2, dy * scale)),
      },
      side,
    };
  };
  const automaticFrom = automaticBoundaryPoint(fromCenter, fromSize, toCenter);
  const automaticTo = automaticBoundaryPoint(toCenter, toSize, fromCenter);
  const fromSide = anchor?.from ?? automaticFrom.side;
  const toSide = anchor?.to ?? automaticTo.side;
  return {
    from: anchor?.from ? getAnchorPoint(from, anchor.from, fromSize) : automaticFrom.point,
    to: anchor?.to ? getAnchorPoint(to, anchor.to, toSize) : automaticTo.point,
    fromSide,
    toSide,
  };
}

export function getAnchorPoint(
  node: CanvasPoint,
  side: AnchorSide,
  size: NodeSize = DEFAULT_NODE_SIZE,
): CanvasPoint {
  switch (side) {
    case "top":
      return { x: node.x + size.width / 2, y: node.y };
    case "right":
      return { x: node.x + size.width, y: node.y + size.height / 2 };
    case "bottom":
      return { x: node.x + size.width / 2, y: node.y + size.height };
    case "left":
      return { x: node.x, y: node.y + size.height / 2 };
  }
}

function anchorVector(side: AnchorSide): CanvasPoint {
  switch (side) {
    case "top":
      return { x: 0, y: -1 };
    case "right":
      return { x: 1, y: 0 };
    case "bottom":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
  }
}

export function svgPathForEdge(
  from: CanvasPoint,
  to: CanvasPoint,
  fromSide: AnchorSide = "right",
  toSide: AnchorSide = "left",
): string {
  const fromVector = anchorVector(fromSide);
  const toVector = anchorVector(toSide);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const fromGap = dx * fromVector.x + dy * fromVector.y;
  const toGap = -dx * toVector.x - dy * toVector.y;
  if (length === 0 || (fromGap === length && toGap === length)) {
    return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
  }

  const bend = Math.min(10, length / 5);
  const fromLead = fromGap > 0 ? Math.min(bend, fromGap / 3) : bend;
  const toLead = toGap > 0 ? Math.min(bend, toGap / 3) : bend;
  const startBend = {
    x: from.x + fromVector.x * fromLead,
    y: from.y + fromVector.y * fromLead,
  };
  const endBend = {
    x: to.x + toVector.x * toLead,
    y: to.y + toVector.y * toLead,
  };
  const lineX = endBend.x - startBend.x;
  const lineY = endBend.y - startBend.y;
  const trim = Math.min(0.25, bend / Math.hypot(lineX, lineY));
  const start = { x: startBend.x + lineX * trim, y: startBend.y + lineY * trim };
  const end = { x: endBend.x - lineX * trim, y: endBend.y - lineY * trim };
  return [
    `M ${from.x} ${from.y}`,
    `Q ${startBend.x} ${startBend.y}, ${start.x} ${start.y}`,
    `L ${end.x} ${end.y}`,
    `Q ${endBend.x} ${endBend.y}, ${to.x} ${to.y}`,
  ].join(" ");
}

type EdgeConnection = { fromId: NodeId; toId: NodeId; anchor?: EdgeAnchor };
type EdgePort = {
  point: CanvasPoint;
  side: AnchorSide;
  fixed: boolean;
  target: CanvasPoint;
};

export function computeEdgePaths(
  layout: Pick<LayoutResult, "positions" | "sizes">,
  connections: readonly EdgeConnection[],
): Array<string | null> {
  const portsByNode = new Map<NodeId, Map<AnchorSide, EdgePort[]>>();
  const addPort = (id: NodeId, port: EdgePort) => {
    const sides = portsByNode.get(id) ?? new Map<AnchorSide, EdgePort[]>();
    const ports = sides.get(port.side) ?? [];
    ports.push(port);
    sides.set(port.side, ports);
    portsByNode.set(id, sides);
    return port;
  };
  const routes = connections.map(({ fromId, toId, anchor }) => {
    const from = layout.positions[fromId];
    const to = layout.positions[toId];
    if (!from || !to) return null;
    const fromSize = layout.sizes[fromId] ?? DEFAULT_NODE_SIZE;
    const toSize = layout.sizes[toId] ?? DEFAULT_NODE_SIZE;
    const endpoints = getEdgeEndpoints(from, to, anchor, fromSize, toSize);
    return {
      from: addPort(fromId, {
        point: endpoints.from,
        side: endpoints.fromSide,
        fixed: Boolean(anchor?.from),
        target: { x: to.x + toSize.width / 2, y: to.y + toSize.height / 2 },
      }),
      to: addPort(toId, {
        point: endpoints.to,
        side: endpoints.toSide,
        fixed: Boolean(anchor?.to),
        target: { x: from.x + fromSize.width / 2, y: from.y + fromSize.height / 2 },
      }),
    };
  });

  for (const [id, sides] of portsByNode) {
    const node = layout.positions[id];
    const size = layout.sizes[id] ?? DEFAULT_NODE_SIZE;
    const radius = Math.min(NODE_RADIUS, size.width / 2, size.height / 2);
    for (const [side, ports] of sides) {
      const normal = anchorVector(side);
      const axis = normal.x === 0 ? "x" : "y";
      const length = axis === "x" ? size.width : size.height;
      const center = getAnchorPoint(node, side, size)[axis];
      ports.sort((a, b) => a.target[axis] - b.target[axis]);
      const step = Math.min(16, length * 0.72 / Math.max(1, ports.length - 1));

      for (const [index, port] of ports.entries()) {
        if (port.fixed) continue;
        const offset = ports.length > 1
          ? (index - (ports.length - 1) / 2) * step
          : Math.max(-length * 0.36, Math.min(length * 0.36, port.point[axis] - center));
        // Move the port onto the corner arc of the rounded node.
        const cap = Math.max(0, Math.abs(offset) - (length / 2 - radius));
        const inset = radius - Math.sqrt(Math.max(0, radius ** 2 - cap ** 2));
        port.point[axis] = center + offset;
        port.point.x -= normal.x * inset;
        port.point.y -= normal.y * inset;
      }
    }
  }

  return routes.map((route) => route && svgPathForEdge(
    route.from.point, route.to.point, route.from.side, route.to.side,
  ));
}
