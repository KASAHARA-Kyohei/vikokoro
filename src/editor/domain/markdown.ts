import { computeTreePositions, getNodeSizes } from "../layout";
import type { Document, Node } from "../types";
import { sanitizeBranchTones } from "./branchDirections";
import { createInitialDocument } from "./documentFactory";
import { generateId } from "./id";

// Keep each label on one source line, including literal HTML and edge spaces.
function encode(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>").replace(/^ +| +$/g, spaces => "&#32;".repeat(spaces.length));
}

function decode(text: string): string {
  return text.replace(/<br\s*\/?>/gi, "\n").replace(/&#32;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

export function exportMarkdown(doc: Document): string {
  const lines: string[] = [];
  function visit(node: Node, depth: number) {
    const indent = "  ".repeat(depth);
    lines.push((depth ? indent.slice(2) + "- " : "# ") + encode(node.text));
    if (node.note) lines.push(indent + "> " + encode(node.note));
    if (!depth) lines.push("");
    for (const id of node.childrenIds) visit(doc.nodes[id], depth + 1);
  }
  visit(doc.nodes[doc.rootId], 0);
  return lines.join("\n") + "\n";
}

export function importMarkdown(source: string, fallbackTitle: string): Document {
  const lines = source.replace(/^\uFEFF/, "").split(/\r\n?|\n/).filter(line => line.trim());
  if (!lines.length || source.includes("\0")) throw new Error("Invalid Markdown");

  const heading = /^(#{1,6})(?:\s+|$)(.*)$/;
  const first = lines[0].trim().match(heading);
  const singleTitle = first?.[1] === "#" && !lines.slice(1).some(line => /^#(?:\s|$)/.test(line.trim()));
  const { doc } = createInitialDocument(singleTitle ? decode(first[2]) : fallbackTitle);
  if (singleTitle) lines.shift();
  const root = doc.nodes[doc.rootId];
  const sections = [{ level: 0, node: root }];
  const items: { indent: number; node: Node }[] = [];
  let current = root;

  function append(parent: Node, label: string) {
    const id = generateId();
    current = { id, parentId: parent.id, childrenIds: [], text: decode(label) };
    parent.childrenIds.push(id);
    doc.nodes[id] = current;
    doc.branchDirections[id] = "e";
  }

  for (const line of lines) {
    const trimmed = line.trim();
    const section = trimmed.match(heading);
    const item = trimmed.match(/^(?:[-+*]|\d+[.)])(?:\s+|$)(.*)$/);
    if (section) {
      items.length = 0;
      const level = section[1].length;
      while (sections[sections.length - 1].level >= level) sections.pop();
      append(sections[sections.length - 1].node, section[2]);
      sections.push({ level, node: current });
    } else if (item) {
      const indent = line.slice(0, line.length - line.trimStart().length).replace(/\t/g, "    ").length;
      while (items.length && items[items.length - 1].indent >= indent) items.pop();
      append(items[items.length - 1]?.node ?? sections[sections.length - 1].node, item[1]);
      items.push({ indent, node: current });
    } else {
      const note = decode(trimmed.replace(/^>\s?/, ""));
      current.note = current.note === undefined ? note : current.note + "\n" + note;
    }
  }

  doc.nodes = sanitizeBranchTones(doc);
  doc.cardSizes = getNodeSizes(doc.nodes);
  doc.nodePositions = computeTreePositions({ rootId: doc.rootId, nodes: doc.nodes });
  return doc;
}
