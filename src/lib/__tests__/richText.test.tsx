// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderRichSlideText, stripRichMarkup, markupToHtml, htmlToMarkup } from "../richText";

function mount(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

describe("richText [bg=] highlight markup", () => {
  it("strips [bg=] tags to plain text", () => {
    expect(stripRichMarkup("[bg=#FFD54A]grace[/bg] of God")).toBe("grace of God");
  });

  it("renders [bg=] as a background-coloured span", () => {
    const nodes = renderRichSlideText("[bg=#FFD54A]grace[/bg]");
    const el = nodes[0] as React.ReactElement<{ style?: React.CSSProperties }>;
    expect(el.props.style?.backgroundColor).toBe("#FFD54A");
  });

  it("ignores an unsafe bg colour", () => {
    const nodes = renderRichSlideText("[bg=javascript:alert(1)]grace[/bg]");
    const el = nodes[0] as React.ReactElement<{ style?: React.CSSProperties }>;
    expect(el.props.style).toBeUndefined();
  });
});

describe("markupToHtml", () => {
  it("converts markup to visual HTML without exposing tags", () => {
    const html = markupToHtml("[color=#FF0000]word[/color] [size=1.25]big[/size]");
    expect(html).toContain('<span style="color:#FF0000">word</span>');
    expect(html).toContain('<span style="font-size:1.25em">big</span>');
    expect(html).not.toContain("[color=");
    expect(html).not.toContain("[size=");
  });

  it("escapes foreign HTML", () => {
    const html = markupToHtml("<script>alert(1)</script>");
    expect(html).not.toContain("<script>");
  });

  it("renders newlines as line breaks", () => {
    expect(markupToHtml("one\ntwo")).toContain("one<br>two");
  });
});

describe("htmlToMarkup round trip", () => {
  it("restores markup from the editor's HTML", () => {
    const cases = [
      "[color=#FF0000]word[/color] rest",
      "[bg=#FFD54A]grace[/bg] of God",
      "**bold** and __underline__",
      "[size=1.25]big[/size]",
      "line one\nline two",
    ];
    for (const markup of cases) {
      expect(htmlToMarkup(mount(markupToHtml(markup)))).toBe(markup);
    }
  });

  it("serializes Chromium execCommand output (b, u, styled spans, rgb colours)", () => {
    expect(htmlToMarkup(mount("<b>hi</b> there"))).toBe("**hi** there");
    expect(htmlToMarkup(mount("<u>hi</u>"))).toBe("__hi__");
    expect(htmlToMarkup(mount('<span style="color: rgb(255, 0, 0)">word</span>'))).toBe(
      "[color=#FF0000]word[/color]"
    );
    expect(
      htmlToMarkup(mount('<span style="background-color: rgb(255, 213, 74)">word</span>'))
    ).toBe("[bg=#FFD54A]word[/bg]");
  });

  it("maps div and br to newlines", () => {
    expect(htmlToMarkup(mount("<div>one</div><div>two</div>"))).toBe("one\ntwo");
    expect(htmlToMarkup(mount("one<br>two"))).toBe("one\ntwo");
  });
});

describe("legacy uppercase markup from pre-B41 decks", () => {
  const LEGACY = "[SIZE=1.25][SIZE=0.8]OFFERING[/SIZE][/SIZE]";

  it("renderRichSlideText renders no literal tokens for uppercase nested markup", () => {
    const nodes = renderRichSlideText(LEGACY);
    const text = JSON.stringify(nodes);
    expect(text).not.toContain("SIZE=");
    expect(text).not.toContain("[/SIZE]");
  });

  it("markupToHtml renders uppercase nested markup as one clean span", () => {
    const html = markupToHtml(LEGACY);
    expect(html).toContain("OFFERING");
    expect(html).not.toContain("SIZE=");
    expect(html).not.toContain("[/SIZE]");
  });

  it("markupToHtml handles uppercase colour tokens", () => {
    const html = markupToHtml("[COLOR=#FF0000]word[/COLOR]");
    expect(html).toContain('color:#FF0000');
    expect(html).not.toContain("COLOR=");
  });

  it("stripRichMarkup strips uppercase tokens", () => {
    expect(stripRichMarkup(LEGACY)).toBe("OFFERING");
  });

  it("round-trips legacy markup through the editor without residue", () => {
    const html = markupToHtml(LEGACY);
    const back = htmlToMarkup(mount(html));
    expect(stripRichMarkup(back)).toBe("OFFERING");
    expect(back).not.toContain("[/SIZE][/SIZE]");
  });

  it("drops a stray closer with no opener", () => {
    expect(stripRichMarkup("done[/SIZE]")).toBe("done");
    const html = markupToHtml("hello [/COLOR] world");
    expect(html).not.toContain("[/COLOR]");
  });
});
