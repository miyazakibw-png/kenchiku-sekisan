import { describe, expect, it } from "vitest";
import {
  calculatePickListBox,
  pickListHeight,
  type PickListBox,
} from "../../src/renderer/src/components/pickListSize";

interface PreviousPickListOptions {
  rect: Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width">;
  viewportWidth: number;
  viewportHeight: number;
  width: number;
  popupHeightScale: number;
  popupSide?: "right";
  popupAnchorRight?: number;
  popupColumns: boolean;
  popupBesideInput: boolean;
  nextColumnWidth: number;
}

interface FactorOneCase {
  name: string;
  rect: PreviousPickListOptions["rect"];
  width: number;
  popupSide?: "right";
  popupAnchorRight?: number;
  popupColumns?: boolean;
  popupBesideInput?: boolean;
  nextColumnWidth?: number;
}

function previousPickListBox({
  rect,
  viewportWidth,
  viewportHeight,
  width,
  popupHeightScale,
  popupSide,
  popupAnchorRight,
  popupColumns,
  popupBesideInput,
  nextColumnWidth,
}: PreviousPickListOptions): PickListBox {
  if (popupSide === "right") {
    const height = pickListHeight(popupHeightScale, viewportHeight - 16);
    let left: number | null = null;
    if (popupAnchorRight !== undefined) {
      const anchoredLeft = popupAnchorRight + 4;
      if (anchoredLeft + width <= viewportWidth - 4) {
        left = anchoredLeft;
      }
    }
    if (left === null) {
      left =
        rect.right + nextColumnWidth + 4 + width <= viewportWidth - 4
          ? rect.right + nextColumnWidth + 4
          : Math.max(4, rect.left - width - 4);
    }
    const top = Math.max(4, Math.min(rect.top, viewportHeight - height - 4));
    return { left, top, width, height };
  }

  const below = viewportHeight - rect.bottom - 8;
  const above = rect.top - 8;
  const up = below < 160 && above > below;
  const height = pickListHeight(popupHeightScale, up ? above : below);
  return {
    left: popupBesideInput
      ? Math.max(4, Math.min(rect.right + 2, viewportWidth - width - 4))
      : popupColumns
        ? Math.min(rect.left, viewportWidth - width - 4)
        : Math.min(rect.left, viewportWidth - 240),
    top: up ? rect.top - height : rect.bottom,
    width,
    height,
  };
}

describe("候補一覧の高さ", () => {
  it("基本の高さを使う", () => {
    expect(pickListHeight(1, 1000)).toBe(320);
  });

  it("部位ID候補を3倍にする", () => {
    expect(pickListHeight(3, 1000)).toBe(960);
  });

  it("科目ID候補を2倍にする", () => {
    expect(pickListHeight(2, 1000)).toBe(640);
  });

  it("3倍の高さを画面に収める", () => {
    expect(pickListHeight(3, 700)).toBe(700);
  });

  it("2倍の高さを画面に収める", () => {
    expect(pickListHeight(2, 500)).toBe(500);
  });
});

describe("候補一覧の表示位置", () => {
  it.each([0.75, 1, 1.25])("表示倍率%fでも入力欄に合わせる", (zoomFactor) => {
    const box = calculatePickListBox({
      rect: {
        left: 300,
        right: 480,
        top: 100,
        bottom: 120,
        width: 180,
      },
      zoomFactor,
      viewportWidth: 800,
      viewportHeight: 600,
      desiredWidth: 220,
      popupHeightScale: 1,
      popupColumns: false,
      popupBesideInput: false,
      nextColumnWidth: 0,
    });

    expect(box.left).toBeCloseTo(300 * zoomFactor);
    expect(box.top).toBeCloseTo(120 * zoomFactor);
    expect(box.width).toBe(220);
    expect(box.height).toBe(320);
  });

  it("倍率変更時は右側候補を画面内に収める", () => {
    const box = calculatePickListBox({
      rect: {
        left: 650,
        right: 700,
        top: 550,
        bottom: 570,
        width: 50,
      },
      zoomFactor: 0.75,
      viewportWidth: 800,
      viewportHeight: 600,
      desiredWidth: 900,
      popupHeightScale: 1,
      popupSide: "right",
      popupColumns: false,
      popupBesideInput: false,
      nextColumnWidth: 0,
    });

    expect(box.left).toBe(3);
    expect(box.top).toBe(277);
    expect(box.width).toBe(794);
    expect(box.height).toBe(320);
  });

  it.each([
    {
      name: "通常位置",
      rect: { left: 300, right: 480, top: 100, bottom: 120, width: 180 },
      width: 220,
    },
    {
      name: "右端付近で幅を制限しない",
      rect: { left: 750, right: 780, top: 180, bottom: 200, width: 30 },
      width: 500,
    },
    {
      name: "下端付近では上に出す",
      rect: { left: 300, right: 480, top: 530, bottom: 550, width: 180 },
      width: 220,
    },
    {
      name: "右側候補はアンカー位置を使う",
      rect: { left: 300, right: 350, top: 100, bottom: 120, width: 50 },
      width: 220,
      popupSide: "right" as const,
      popupAnchorRight: 500,
    },
    {
      name: "右側候補はアンカーなしで列幅を空ける",
      rect: { left: 650, right: 700, top: 550, bottom: 570, width: 50 },
      width: 220,
      popupSide: "right" as const,
      nextColumnWidth: 40,
    },
    {
      name: "入力欄の右に表示する",
      rect: { left: 300, right: 480, top: 100, bottom: 120, width: 180 },
      width: 220,
      popupBesideInput: true,
    },
    {
      name: "列候補の位置を維持する",
      rect: { left: 750, right: 780, top: 100, bottom: 120, width: 30 },
      width: 300,
      popupColumns: true,
    },
  ] as FactorOneCase[])("倍率100%は変更前の式と一致する: $name", (testCase) => {
    const options = {
      rect: testCase.rect,
      viewportWidth: 800,
      viewportHeight: 600,
      popupHeightScale: 1,
      popupColumns: testCase.popupColumns ?? false,
      popupBesideInput: testCase.popupBesideInput ?? false,
      popupAnchorRight: testCase.popupAnchorRight,
      popupSide: testCase.popupSide,
      nextColumnWidth: testCase.nextColumnWidth ?? 0,
    };

    expect(
      calculatePickListBox({
        ...options,
        zoomFactor: 1,
        desiredWidth: testCase.width,
      }),
    ).toEqual(
      previousPickListBox({
        ...options,
        width: testCase.width,
      }),
    );
  });
});
