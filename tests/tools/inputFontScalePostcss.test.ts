import { describe, expect, it } from "vitest";
import { transformInputFontScale } from "../../tools/inputFontScalePostcss";

const SCALE = "var(--input-font-scale, 1)";

describe("input font scale PostCSS transform", () => {
  it("scales form-control tag selectors", () => {
    const result = transformInputFontScale(
      "input, select, textarea { font-size: 12px; }",
    );

    expect(result).toContain(`font-size: calc(12px * ${SCALE})`);
  });

  it("scales a compound selector ending in an input", () => {
    const result = transformInputFontScale(
      "td > input.num:focus { font-size: 11px; }",
    );

    expect(result).toContain(`font-size: calc(11px * ${SCALE})`);
  });

  it("keeps non-input selectors in a mixed list at their original size", () => {
    const result = transformInputFontScale(
      "input.num, .plain-label { font-size: 12px; color: red; }",
    );

    expect(result).toContain(
      "input.num { font-size: calc(12px * var(--input-font-scale, 1)); color: red; }",
    );
    expect(result).toContain(".plain-label { font-size: 12px; color: red; }");
  });

  it("scales input-only class selectors", () => {
    const result = transformInputFontScale(
      ".mark-label, .title-text { font-size: 12px; }",
    );

    expect(result).toContain(
      `.mark-label, .title-text { font-size: calc(12px * ${SCALE})`,
    );
  });

  it("adds a scaled font size after font: inherit", () => {
    const result = transformInputFontScale("select { font: inherit; }");

    expect(result).toContain(`font-size: calc(1em * ${SCALE})`);
  });

  it("keeps inherited text-control line height adjustable only when scaled", () => {
    const result = transformInputFontScale(
      "input { font: inherit; } select { font: inherit; } .mark-label { font: inherit; }",
    );

    expect(result).toContain(
      "input { font: inherit; font-size: calc(1em * var(--input-font-scale, 1)); line-height: var(--input-inherited-line-height, inherit); }",
    );
    expect(result).toContain(
      "select { font: inherit; font-size: calc(1em * var(--input-font-scale, 1)); }",
    );
    expect(result).toContain(
      ".mark-label { font: inherit; font-size: calc(1em * var(--input-font-scale, 1)); line-height: var(--input-inherited-line-height, inherit); }",
    );
  });

  it("preserves an explicit line-height after font: inherit", () => {
    const result = transformInputFontScale(
      "input { font: inherit; line-height: 18px; }",
    );

    expect(result).toContain(
      "font-size: calc(1em * var(--input-font-scale, 1)); line-height: 18px;",
    );
    expect(result).not.toContain("--input-inherited-line-height");
  });

  it("scales the size in a font shorthand", () => {
    const result = transformInputFontScale(
      "input { font: italic 700 12px/1.25 Arial, sans-serif; }",
    );

    expect(result).toContain("font: italic 700 12px/1.25 Arial, sans-serif");
    expect(result).toContain(`font-size: calc(12px * ${SCALE})`);
  });

  it("leaves already-scaled values and inherited font sizes alone", () => {
    const result = transformInputFontScale(
      `input { font-size: calc(12px * ${SCALE}); } select { font-size: inherit; }`,
    );

    expect(result.match(/--input-font-scale/g)).toHaveLength(1);
    expect(result).toContain("select { font-size: inherit; }");
  });

  it("does not transform rules inside print media", () => {
    const css = "@media print { input { font-size: 12px; } }";

    expect(transformInputFontScale(css)).toBe(css);
  });

  it("does not transform non-input rules", () => {
    const css = "button, .table-text { font-size: 12px; }";

    expect(transformInputFontScale(css)).toBe(css);
  });
});
