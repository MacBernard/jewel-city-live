/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { markupToHtml, splitEditableAtCaret } from "../richText";

function caretRangeInTextNode(el: HTMLElement, text: string, offset: number): Range {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null = null;
  while (walker.nextNode()) {
    if (walker.currentNode.textContent === text) {
      node = walker.currentNode;
      break;
    }
  }
  expect(node).not.toBeNull();
  const range = document.createRange();
  range.setStart(node as Node, offset);
  range.collapse(true);
  return range;
}

describe("B53d splitEditableAtCaret", () => {
  it("splits plain text at the caret into before and after", () => {
    const el = document.createElement("div");
    el.innerHTML = "line one words<br>line two words";
    const range = caretRangeInTextNode(el, "line two words", 4);
    const parts = splitEditableAtCaret(el, range);
    expect(parts).toEqual({ before: "line one words\nline", after: "two words" });
  });

  it("keeps formatting markup on both halves", () => {
    const el = document.createElement("div");
    el.innerHTML = markupToHtml("**bold** text\nrest of slide");
    const range = caretRangeInTextNode(el, "rest of slide", 5);
    const parts = splitEditableAtCaret(el, range);
    expect(parts).not.toBeNull();
    expect(parts!.before).toContain("**bold**");
    expect(parts!.before.trimEnd().endsWith("rest")).toBe(true);
    expect(parts!.after).toBe("of slide");
  });

  it("moves everything to the new slide when the caret sits at the start", () => {
    const el = document.createElement("div");
    el.innerHTML = "alpha<br>beta";
    const range = caretRangeInTextNode(el, "alpha", 0);
    const parts = splitEditableAtCaret(el, range);
    expect(parts).toEqual({ before: "", after: "alpha\nbeta" });
  });

  it("returns null when no selection exists inside the editor", () => {
    const el = document.createElement("div");
    el.innerHTML = "words here";
    window.getSelection()?.removeAllRanges();
    expect(splitEditableAtCaret(el)).toBeNull();
  });
});
