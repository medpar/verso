import type { Range as TextRange } from "../lib/text";

/** Marks parts of a text without touching the DOM. The colours are in style.css under ::highlight(). */
export type Mark = "pick" | "new" | "hover" | "change" | "said" | "dim-result" | "dim-source" | "said-source";

export function mark(name: Mark, ranges: globalThis.Range[]): void {
  if (!("highlights" in CSS)) return;
  if (!ranges.length) return void CSS.highlights.delete(name);
  const highlight = new Highlight(...ranges);
  // The new words lie inside the chosen ones, and their line goes over the other.
  highlight.priority = name === "new" ? 1 : 0;
  CSS.highlights.set(name, highlight);
}

/** A DOM range for an offset range over consecutive text nodes. */
export function domRange(nodes: Text[], { start, end }: TextRange): globalThis.Range {
  const range = document.createRange();
  const at = (offset: number): [Text, number] => {
    let rest = offset;
    for (const node of nodes) {
      if (rest <= node.length) return [node, rest];
      rest -= node.length;
    }
    const last = nodes[nodes.length - 1];
    return [last, last.length];
  };
  range.setStart(...at(start));
  range.setEnd(...at(end));
  return range;
}

/** The same with a range for each node, to mark the text and not what is between the nodes. */
export function domRanges(nodes: Text[], { start, end }: TextRange): globalThis.Range[] {
  const out: globalThis.Range[] = [];
  let before = 0;
  for (const node of nodes) {
    const part = { start: Math.max(0, start - before), end: Math.min(node.length, end - before) };
    if (part.end > part.start) out.push(domRange([node], part));
    before += node.length;
  }
  return out;
}

/** The node and offset under a point, in all browsers. */
export function pointAt(x: number, y: number): { node: Node; offset: number } | undefined {
  const position = document.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = (
    document as { caretRangeFromPoint?: (x: number, y: number) => globalThis.Range | null }
  ).caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : undefined;
}
