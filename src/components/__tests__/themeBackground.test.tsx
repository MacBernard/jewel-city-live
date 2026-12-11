import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ThemeEditorModal } from "../ThemeEditorModal";
import { JEWEL_CITY_ROYAL_THEME } from "../../lib/storage";
import { MediaAsset } from "../../types/domain";

const imageAsset: MediaAsset = {
  id: "m-img-1",
  name: "Altar Glow.jpg",
  folder: "images",
  kind: "image",
  src: "data:image/png;base64,AAAA",
  createdAt: "2026-12-11T00:00:00.000Z",
};

const videoAsset: MediaAsset = {
  id: "m-vid-1",
  name: "Worship Loop.mp4",
  folder: "videos",
  kind: "video",
  src: "https://example.com/loop.mp4",
  createdAt: "2026-12-11T00:00:00.000Z",
};

const baseTheme = JEWEL_CITY_ROYAL_THEME;

const renderEditor = (background: typeof baseTheme.background, media: MediaAsset[] = []) =>
  renderToString(
    <ThemeEditorModal
      theme={{ ...baseTheme, background }}
      kind="song"
      media={media}
      libraryPath={null}
      onChangeTheme={() => {}}
      onChangeKind={() => {}}
      onClose={() => {}}
      onSave={() => {}}
    />
  );

describe("Theme background media (image / video)", () => {
  it("shows the four background kinds with the active one marked", () => {
    const html = renderEditor({ ...baseTheme.background, kind: "solid" });
    for (const label of ["Solid", "Gradient", "Image", "Video"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("Background Start");
  });

  it("renders the image background in the live preview with the resolved media URL", () => {
    const html = renderEditor(
      { ...baseTheme.background, kind: "image", mediaSrc: imageAsset.src },
      [imageAsset]
    );
    expect(html).toContain("Background Image (Media library)");
    expect(html).toContain(`src="${imageAsset.src}"`);
    expect(html).toContain("object-cover");
    expect(html).toContain('value="m-img-1"');
  });

  it("renders a looping muted video layer for video backgrounds", () => {
    const html = renderEditor(
      { ...baseTheme.background, kind: "video", mediaSrc: videoAsset.src },
      [videoAsset]
    );
    expect(html).toContain("Background Video (Media library)");
    expect(html).toContain("<video");
    expect(html).toContain("loop");
    expect(html).toContain('value="m-vid-1"');
  });

  it("offers the media picker with an empty-library message when nothing is available", () => {
    const html = renderEditor({ ...baseTheme.background, kind: "image", mediaSrc: "" });
    expect(html).toContain("Media library is empty");
  });

  it("exposes the background dim (scrim) control", () => {
    const html = renderEditor({ ...baseTheme.background, scrimOpacity: 0.25 });
    expect(html).toContain("Background Dim (");
    expect(html).toContain('type="range" min="0" max="85" value="25"');
  });
});
