import { describe, expect, it } from "vitest";
import type { Fitting } from "../../src/shared/types";
import {
  FITTING_PICK_COLUMNS,
  fittingPickEntries,
} from "../../src/renderer/src/features/estimate/fittingPickColumns";

function fitting(overrides: Partial<Fitting> = {}): Fitting {
  return {
    id: 1,
    projectId: 1,
    symbol: "AW1",
    name: "片開き窓",
    width: 0.9,
    height: 2.1,
    sillHeight: 0.45,
    widthFormula: "",
    heightFormula: "",
    sillHeightFormula: "",
    areaFormula: "",
    baseboardFormula: "",
    reinforcementFormula: "",
    note: "",
    fromEstimate: 0,
    fromFurniture: 0,
    furnitureKey: "",
    sourceEstimateRowId: null,
    displayOrder: 0,
    ...overrides,
  };
}

describe("建具記号候補の列", () => {
  it("指定した列幅と数値列を使う", () => {
    expect(FITTING_PICK_COLUMNS).toEqual([
      { label: "記号", width: 60, className: "no" },
      { label: "名称", width: 140 },
      { label: "W", width: 52, className: "num" },
      { label: "H", width: 52, className: "num" },
      { label: "腰高", width: 52, className: "num" },
    ]);
  });

  it("建具表の順を保ち、記号が空の行を除く", () => {
    const entries = fittingPickEntries([
      fitting({ symbol: "AW1", name: "引違い" }),
      fitting({ id: 2, symbol: "  ", name: "記号なし" }),
      fitting({ id: 3, symbol: "AW2", name: "片開き" }),
    ]);

    expect(entries.map(({ value, label }) => [value, label])).toEqual([
      ["AW1", "AW1 引違い"],
      ["AW2", "AW2 片開き"],
    ]);
  });

  it("W・H・腰高を小数2桁で表示し、nullは空欄にする", () => {
    const [entry] = fittingPickEntries([
      fitting({ width: 0.9, height: 2.1, sillHeight: 0.45 }),
    ]);
    expect(entry?.cells).toEqual([
      { upper: "AW1" },
      { upper: "片開き窓" },
      { upper: "0.90" },
      { upper: "2.10" },
      { upper: "0.45" },
    ]);

    const [withoutDimensions] = fittingPickEntries([
      fitting({ width: null, height: 0, sillHeight: null }),
    ]);
    expect(withoutDimensions?.cells?.slice(2)).toEqual([
      { upper: "" },
      { upper: "0.00" },
      { upper: "" },
    ]);
  });
});
