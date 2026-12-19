import { describe, expect, it } from "vitest";
import {
  BREAKDOWN_LAYOUT,
  DEFAULT_BREAKDOWN_SETTINGS,
  NAME_PATTERN,
  applyTextSettingsToRows,
  applyReplacements,
  buildBreakdownRows,
  buildGroupedBreakdownRows,
  collectSubjectOrder,
  collectUnits,
  mergeSubjectOrder,
  reorderBySubjectOrder,
  relayoutBreakdownRows,
  roundQuantity,
  splitDescription,
  textWidth,
  toFullWidth,
  toHalfWidth,
  unwrapBreakdownRows,
  withSubjectSubtotals,
} from "../../src/core/breakdown/breakdown";
import { toBcsCsv } from "../../src/core/breakdown/bcs";
import { compareBreakdown, moveRow } from "../../src/core/breakdown/compare";
import {
  compareBlocksBySubject,
  toCompareBlocks,
} from "../../src/core/breakdown/compareBlocks";
import {
  splitBySubject,
  toSpreadsheetSheets,
  toSpreadsheetWorkbook,
} from "../../src/core/breakdown/spreadsheet";
import type { BreakdownSourceItem } from "../../src/core/breakdown/breakdown";

const subjects = [
  { id: 1, name: "コンクリート工事", displayOrder: 1 },
  { id: 2, name: "型枠工事", displayOrder: 2 },
];

function item(patch: Partial<BreakdownSourceItem>): BreakdownSourceItem {
  return {
    id: 1,
    masterKey: "k1",
    subjectId: 1,
    part1: "",
    partNumber: null,
    partName: "基礎",
    name: "普通コンクリート",
    descriptionUpper: "FC21*18",
    descriptionLower: "呼び強度21",
    quantity: 12.345,
    unit: "m3",
    remarksUpper: "上段備考",
    remarksLower: "下段備考",
    ...patch,
  };
}

type SubjectOrderRow = {
  rowKind: string;
  subjectId: number | null;
  label: string;
};

describe("科目の見出しごとの並べ替え", () => {
  it("科目IDが一意なら従来どおり指定順へ並べ替える", () => {
    const rows: SubjectOrderRow[] = [
      { rowKind: "subject", subjectId: 1, label: "科目1" },
      { rowKind: "detail", subjectId: 1, label: "明細1" },
      { rowKind: "subject", subjectId: 2, label: "科目2" },
      { rowKind: "detail", subjectId: 2, label: "明細2" },
    ];

    expect(reorderBySubjectOrder(rows, [2, 1]).map((row) => row.label)).toEqual(
      ["科目2", "明細2", "科目1", "明細1"],
    );
  });

  it("重複IDの見出しも別々に保ち、同じ順位では元の順を保つ", () => {
    const rows: SubjectOrderRow[] = [
      { rowKind: "subject", subjectId: 1, label: "科目1" },
      { rowKind: "detail", subjectId: 1, label: "明細1" },
      { rowKind: "subject", subjectId: 2, label: "科目2-A" },
      { rowKind: "detail", subjectId: 2, label: "明細2-A" },
      { rowKind: "subject", subjectId: 2, label: "科目2-B" },
      { rowKind: "detail", subjectId: 2, label: "明細2-B" },
      { rowKind: "subject", subjectId: 99, label: "未登録科目" },
      { rowKind: "detail", subjectId: 99, label: "未登録明細" },
      { rowKind: "subject", subjectId: null, label: "番号なし科目" },
      { rowKind: "detail", subjectId: null, label: "番号なし明細" },
    ];

    expect(reorderBySubjectOrder(rows, [2, 1]).map((row) => row.label)).toEqual(
      [
        "科目2-A",
        "明細2-A",
        "科目2-B",
        "明細2-B",
        "科目1",
        "明細1",
        "未登録科目",
        "未登録明細",
        "番号なし科目",
        "番号なし明細",
      ],
    );
  });

  it("最初の科目見出しより前の行は先頭に残す", () => {
    const rows: SubjectOrderRow[] = [
      { rowKind: "title", subjectId: null, label: "前置き" },
      { rowKind: "note", subjectId: null, label: "前置き注記" },
      { rowKind: "subject", subjectId: 1, label: "科目1" },
      { rowKind: "detail", subjectId: 1, label: "明細1" },
      { rowKind: "subject", subjectId: 2, label: "科目2" },
      { rowKind: "detail", subjectId: 2, label: "明細2" },
    ];

    expect(reorderBySubjectOrder(rows, [2, 1]).map((row) => row.label)).toEqual(
      ["前置き", "前置き注記", "科目2", "明細2", "科目1", "明細1"],
    );
  });
});

describe("摘要の文字幅と折り返し", () => {
  it("全角・半角・半角カナを文字幅に換算する", () => {
    expect(textWidth("A1ｶ")).toBe(3);
    expect(textWidth("床・壁")).toBe(6);
    expect(textWidth("😀")).toBe(2);
  });

  it("幅内の最後の半角・全角スペースで分割し、接着文字を保持する", () => {
    expect(splitDescription("ABC DE FG", 6)).toEqual([
      { text: "ABC DE", glue: "" },
      { text: "FG", glue: " " },
    ]);
    expect(splitDescription("ABC　DEF", 3)).toEqual([
      { text: "ABC", glue: "" },
      { text: "DEF", glue: "　" },
    ]);
  });

  it("スペースが無ければ幅位置で分割し、収まる文字列や幅0はそのまま返す", () => {
    expect(splitDescription("ABCDE", 2)).toEqual([
      { text: "AB", glue: "" },
      { text: "CD", glue: "" },
      { text: "E", glue: "" },
    ]);
    expect(splitDescription("床A", 4)).toEqual([{ text: "床A", glue: "" }]);
    expect(splitDescription("ABCDE", 0)).toEqual([
      { text: "ABCDE", glue: "" },
    ]);
  });

  it("上段と下段が幅内なら元の2行のまま返す", () => {
    const rows = buildBreakdownRows(
      [item({ descriptionUpper: "AB", descriptionLower: "CD" })],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 2,
      },
    );
    expect(rows.slice(1).map((row) => row.descriptionLower)).toEqual([
      "AB",
      "CD",
    ]);
    expect(rows.some((row) => row.wrap !== undefined && row.wrap !== "")).toBe(
      false,
    );
  });

  it("上段が折り返されると数量行の後へ上段を移す", () => {
    const rows = buildBreakdownRows(
      [item({ descriptionUpper: "ABCD", descriptionLower: "X" })],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 2,
      },
    );
    expect(
      rows.slice(1).map((row) => [row.rowKind, row.descriptionLower]),
    ).toEqual([
      ["note", ""],
      ["detail", "X"],
      ["note", "AB"],
      ["detail", "CD"],
    ]);
    expect(rows.slice(3).map((row) => row.wrap)).toEqual(["upper", "upper"]);
  });

  it("下段が折り返されると数量行に先頭を残し、奇数行をfillで補う", () => {
    const rows = buildBreakdownRows(
      [item({ descriptionUpper: "X", descriptionLower: "ABCDE" })],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 2,
      },
    );
    expect(
      rows
        .slice(1)
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([
      ["note", "X", undefined],
      ["detail", "AB", "lower"],
      ["note", "CD", "lower"],
      ["detail", "E", "lower"],
    ]);
  });

  it("下段が空なら上段の2つ目を数量行へ移して継続行をペアにする", () => {
    const rows = buildBreakdownRows(
      [item({ descriptionUpper: "ABCDE", descriptionLower: "" })],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 2,
      },
    );
    expect(
      rows
        .slice(1)
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([
      ["note", "AB", undefined],
      ["detail", "CD", "upper"],
      ["note", "E", "upper"],
      ["detail", "", "fill"],
    ]);
  });

  it("上段を1文字幅に分けても数量行を保持し、継続行を交互に並べる", () => {
    const rows = buildBreakdownRows(
      [item({ descriptionUpper: "ABCDEF", descriptionLower: "Q" })],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 1,
      },
    );
    expect(rows.slice(1).map((row) => [row.rowKind, row.descriptionLower])).toEqual([
      ["note", ""],
      ["detail", "Q"],
      ["note", "A"],
      ["detail", "B"],
      ["note", "C"],
      ["detail", "D"],
      ["note", "E"],
      ["detail", "F"],
    ]);
  });

  it("数量明細と続く説明明細を詰め、fillをブロック末尾だけに置く", () => {
    const rows = buildBreakdownRows(
      [
        item({
          id: 1,
          masterKey: "quantity",
          descriptionUpper: "ABCDE",
          descriptionLower: "Q",
        }),
        item({
          id: 2,
          masterKey: "description",
          descriptionUpper: "FG",
          descriptionLower: "",
          name: "",
          partName: "",
          remarksUpper: "",
          remarksLower: "",
          unit: "",
        }),
      ],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 1,
      },
    );
    const details = rows.slice(1);
    expect(
      details.map((row) => [row.rowKind, row.descriptionLower]),
    ).toEqual([
      ["note", ""],
      ["detail", "Q"],
      ["note", "A"],
      ["detail", "B"],
      ["note", "C"],
      ["detail", "D"],
      ["note", "E"],
      ["detail", "F"],
      ["note", "G"],
      ["detail", ""],
    ]);
    expect(details.map((row) => row.wrap)).toEqual([
      undefined,
      undefined,
      "upper",
      "upper",
      "upper",
      "upper",
      "upper",
      "keepUpper",
      "upper",
      "fill",
    ]);
  });

  it("上段・下段を持つ説明明細を上段から詰め、名称行をブロックに含めない", () => {
    const descriptionUpper =
      "1テスト用摘要上 30文字超え⑤ 30文字超え⑥ 30文字超え⑦ 30文字超え⑧";
    const descriptionLower =
      "1テスト用摘要上 30文字超え⑨ 30文字超え⑩";
    const rows = buildBreakdownRows(
      [
        item({
          id: 1,
          masterKey: "quantity",
          subjectId: 2,
          partName: "",
          name: "打放型枠",
          descriptionUpper:
            "1テスト用摘要上 30文字超え① 30文字超え② 30文字超え③ 30文字超え④",
          descriptionLower:
            "1テスト用摘要下 30文字超えA 30文字超えB 30文字超えC 30文字超えD",
          quantity: 100,
          unit: "m2",
        }),
        item({
          id: 2,
          masterKey: "description",
          subjectId: 2,
          partName: "",
          name: "",
          descriptionUpper,
          descriptionLower,
          quantity: 0,
          unit: "",
        }),
        item({
          id: 3,
          masterKey: "title",
          subjectId: 2,
          partName: "",
          name: "テストタイトル",
          descriptionUpper: "",
          descriptionLower: "",
          quantity: 0,
          unit: "",
        }),
      ],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 30,
      },
    );
    const descriptionRows = rows.filter(
      (row) => row.aggregateItemId === 2 && row.wrap !== "fill",
    );
    expect(descriptionRows.map((row) => row.descriptionLower)).toEqual([
      ...splitDescription(descriptionUpper, 30).map((chunk) => chunk.text),
      ...splitDescription(descriptionLower, 30).map((chunk) => chunk.text),
    ]);
    expect(descriptionRows.map((row) => row.wrap)).toEqual([
      "keepUpper",
      "upper",
      "upper",
      "lower",
      "lower",
    ]);
    expect(descriptionRows[0].remarksLower).toBe("上段備考");
    expect(descriptionRows[3].remarksLower).toBe("下段備考");
    const titleIndex = rows.findIndex((row) => row.aggregateItemId === 3);
    const blockRows = rows.slice(1, titleIndex);
    const fills = blockRows.filter((row) => row.wrap === "fill");
    expect(fills.length).toBeLessThanOrEqual(1);
    expect((blockRows.length - fills.length) % 2).toBe(0);
    if (fills.length === 1) {
      expect(blockRows.at(-1)?.wrap).toBe("fill");
      expect(fills[0].aggregateItemId).toBe(2);
      expect(rows[titleIndex].aggregateItemId).toBe(3);
    }
    expect(
      rows
        .filter((row) => row.aggregateItemId === 3)
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([
      ["note", "", undefined],
      ["detail", "", undefined],
    ]);
  });

  it("後続する説明明細のうち2つ目だけが折り返されてもブロック末尾で埋める", () => {
    const rows = buildBreakdownRows(
      [
        item({
          id: 1,
          masterKey: "quantity",
          descriptionUpper: "ABCDE",
          descriptionLower: "Q",
        }),
        item({
          id: 2,
          masterKey: "description-1",
          descriptionUpper: "X",
          descriptionLower: "",
          name: "",
          partName: "",
          remarksUpper: "",
          remarksLower: "",
          unit: "",
        }),
        item({
          id: 3,
          masterKey: "description-2",
          descriptionUpper: "YZ",
          descriptionLower: "",
          name: "",
          partName: "",
          remarksUpper: "",
          remarksLower: "",
          unit: "",
        }),
      ],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 1,
      },
    );
    const details = rows.slice(1);
    expect(
      details
        .filter((row) => row.aggregateItemId === 2)
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([["detail", "X", "keepUpper"]]);
    expect(
      details
        .filter((row) => row.aggregateItemId === 3)
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([
      ["note", "Y", "keepUpper"],
      ["detail", "Z", "upper"],
    ]);
    expect(details.filter((row) => row.wrap === "fill")).toHaveLength(0);
  });

  it("折り返した数量明細の後にずれた説明明細をwidth 0で元に戻す", () => {
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        descriptionUpper: "ABCDE",
        descriptionLower: "Q",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 2,
        masterKey: "description",
        descriptionUpper: "F",
        descriptionLower: "",
        name: "",
        partName: "",
        remarksUpper: "",
        remarksLower: "",
        unit: "",
      }),
    ];
    const original = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
    });
    const wrapped = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      descriptionWidth: 1,
    });
    expect(
      wrapped
        .filter((row) => row.aggregateItemId === 2)
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([["detail", "F", "keepUpper"]]);
    expect(unwrapBreakdownRows(wrapped)).toEqual(original);
    expect(
      relayoutBreakdownRows(wrapped, {
        layout: BREAKDOWN_LAYOUT.twoRow,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 0,
      }),
    ).toEqual(original);
  });

  it("下段だけの説明明細は空行を作らず先頭をkeepLowerで残す", () => {
    const lower = "下段の説明明細 30文字超えA 30文字超えB 30文字超えC";
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        descriptionUpper: "ABCDEFGHIJK",
        descriptionLower: "Q",
      }),
      item({
        id: 2,
        masterKey: "description",
        descriptionUpper: "",
        descriptionLower: lower,
        quantity: 0,
        unit: "",
        name: "",
        partName: "",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const original = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
    });
    const rowsWithZeroQuantity = original.map((row) =>
      row.aggregateItemId === 2 && row.rowKind === "detail"
        ? { ...row, quantity: 0 }
        : row,
    );
    const rows = relayoutBreakdownRows(rowsWithZeroQuantity, {
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.asIs,
      descriptionWidth: 10,
    });
    const descriptionRows = rows.filter(
      (row) => row.aggregateItemId === 2 && row.wrap !== "fill",
    );
    expect(descriptionRows.map((row) => row.descriptionLower)).toEqual(
      splitDescription(lower, 10).map((chunk) => chunk.text),
    );
    expect(descriptionRows[0].wrap).toBe("keepLower");
    expect(descriptionRows.slice(1).every((row) => row.wrap === "lower")).toBe(
      true,
    );
    expect(descriptionRows.every((row) => row.descriptionLower !== "")).toBe(
      true,
    );
  });

  it("legacy pair marker remains readable when restoring a shifted unit", () => {
    const original = buildBreakdownRows(
      [
        item({
          id: 2,
          masterKey: "description",
          descriptionUpper: "F",
          descriptionLower: "",
          name: "",
          partName: "",
          unit: "",
        }),
      ],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
      },
    );
    const legacy = [
      original[0],
      ...original.slice(1).map((row, index) => ({
        ...row,
        rowKind: index === 0 ? "detail" : "note",
        wrap: "pair" as const,
        wrapGlue: "",
      })),
    ];
    expect(unwrapBreakdownRows(legacy)).toEqual(original);
  });

  it("上下段を持つ説明明細を幅0へ戻すと元の2行へ復元する", () => {
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        subjectId: 2,
        partName: "",
        name: "打放型枠",
        descriptionUpper:
          "1テスト用摘要上 30文字超え① 30文字超え② 30文字超え③ 30文字超え④",
        descriptionLower:
          "1テスト用摘要下 30文字超えA 30文字超えB 30文字超えC 30文字超えD",
        quantity: 100,
        unit: "m2",
      }),
      item({
        id: 2,
        masterKey: "description",
        subjectId: 2,
        partName: "",
        name: "",
        descriptionUpper:
          "1テスト用摘要上 30文字超え⑤ 30文字超え⑥ 30文字超え⑦ 30文字超え⑧",
        descriptionLower: "1テスト用摘要上 30文字超え⑨ 30文字超え⑩",
        quantity: 0,
        unit: "",
      }),
    ];
    const original = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
    });
    const wrapped = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      descriptionWidth: 30,
    });
    expect(unwrapBreakdownRows(wrapped)).toEqual(original);
    expect(
      relayoutBreakdownRows(wrapped, {
        layout: BREAKDOWN_LAYOUT.twoRow,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 0,
      }),
    ).toEqual(original);
  });

  it("次の数量明細は別ブロックとして独立して対にする", () => {
    const rows = buildBreakdownRows(
      [
        item({
          id: 1,
          masterKey: "quantity-1",
          descriptionUpper: "ABCDE",
          descriptionLower: "Q",
        }),
        item({
          id: 2,
          masterKey: "description",
          descriptionUpper: "F",
          descriptionLower: "",
          name: "",
          partName: "",
          unit: "",
        }),
        item({
          id: 3,
          masterKey: "quantity-2",
          descriptionUpper: "UV",
          descriptionLower: "R",
        }),
      ],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 1,
      },
    );
    expect(
      rows
        .filter((row) => row.aggregateItemId === 3)
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([
      ["note", "", undefined],
      ["detail", "R", undefined],
      ["note", "U", "upper"],
      ["detail", "V", "upper"],
    ]);
  });

  it("20文字から10文字へ再分割してから0に戻す", () => {
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        descriptionUpper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        descriptionLower: "Q",
      }),
      item({
        id: 2,
        masterKey: "description",
        descriptionUpper: "R",
        descriptionLower: "",
        name: "",
        partName: "",
        remarksUpper: "",
        remarksLower: "",
        unit: "",
      }),
    ];
    const original = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
    });
    const width20 = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      descriptionWidth: 20,
    });
    const width10 = relayoutBreakdownRows(width20, {
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.asIs,
      descriptionWidth: 10,
    });
    expect(width10.some((row) => row.wrap === "keepUpper")).toBe(true);
    expect(
      relayoutBreakdownRows(width10, {
        layout: BREAKDOWN_LAYOUT.twoRow,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 0,
      }),
    ).toEqual(original);
  });

  it("書式②は折り返しても数量明細と説明明細の順を保つ", () => {
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        descriptionUpper: "ABCDE",
        descriptionLower: "Q",
      }),
      item({
        id: 2,
        masterKey: "description",
        descriptionUpper: "FG",
        descriptionLower: "",
        unit: "",
      }),
    ];
    const width0 = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.oneLine,
      descriptionWidth: 0,
    });
    const width1 = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.oneLine,
      descriptionWidth: 1,
    });
    expect(
      width1.find((row) => row.masterKey === "quantity")?.rowKind,
    ).toBe("detail");
    expect(
      width1.findIndex((row) => row.masterKey === "description"),
    ).toBeGreaterThan(width1.findIndex((row) => row.masterKey === "quantity"));
    expect(width1.some((row) => row.wrap !== undefined && row.wrap !== "")).toBe(
      true,
    );
  });

  it("部屋別のまとめから作る行にもブロック単位の詰めを適用する", () => {
    const rows = buildGroupedBreakdownRows(
      [
        {
          name: "洋室",
          items: [
            item({
              id: 1,
              masterKey: "quantity",
              descriptionUpper: "ABCDE",
              descriptionLower: "Q",
            }),
            item({
              id: 2,
              masterKey: "description",
              descriptionUpper: "F",
              descriptionLower: "",
              name: "",
              partName: "",
              remarksUpper: "",
              remarksLower: "",
              unit: "",
            }),
          ],
        },
      ],
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 1,
      },
    );
    const details = rows.slice(1);
    expect(details.filter((row) => row.wrap === "fill")).toHaveLength(0);
    expect(details.some((row) => row.wrap === "keepUpper")).toBe(true);
  });

  it("折り返しを解除して原文へ戻し、幅変更で再分割する", () => {
    const source = [item({ descriptionUpper: "ABCDE", descriptionLower: "FGHIJ" })];
    const original = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
    });
    const wrapped = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      descriptionWidth: 2,
    });
    expect(unwrapBreakdownRows(wrapped)).toEqual(original);
    expect(
      relayoutBreakdownRows(wrapped, {
        layout: BREAKDOWN_LAYOUT.twoRow,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 0,
      }),
    ).toEqual(original);
    const wider = relayoutBreakdownRows(wrapped, {
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.asIs,
      descriptionWidth: 4,
    });
    expect(wider.filter((row) => row.wrap === "upper")).toHaveLength(2);
    expect(wider.filter((row) => row.wrap === "lower")).toHaveLength(2);
    const oneLine = relayoutBreakdownRows(wrapped, {
      layout: BREAKDOWN_LAYOUT.oneLine,
      namePattern: NAME_PATTERN.asIs,
      descriptionWidth: 2,
    });
    expect(
      oneLine.some(
        (row) =>
          row.wrap === "upper" || row.wrap === "lower" || row.wrap === "fill",
      ),
    ).toBe(true);
    expect(
      relayoutBreakdownRows(oneLine, {
        layout: BREAKDOWN_LAYOUT.oneLine,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 0,
      }),
    ).toEqual(
      buildBreakdownRows(source, subjects, {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.oneLine,
      }),
    );
  });

  it("書式②は数量行を先頭にし、続く摘要明細を④の順で並べる", () => {
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        descriptionUpper: "ABCDE",
        descriptionLower: "Q",
      }),
      item({
        id: 2,
        masterKey: "description",
        descriptionUpper: "FG",
        descriptionLower: "",
        quantity: 0,
        unit: "",
        name: "",
        partName: "",
      }),
    ];
    const width0 = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.oneLine,
      descriptionWidth: 0,
    });
    expect(
      width0
        .filter((row) => row.rowKind === "detail" || row.rowKind === "note")
        .filter((row) => row.descriptionLower !== "")
        .map((row) => [row.rowKind, row.descriptionLower]),
    ).toEqual([
      ["detail", "Q"],
      ["note", "ABCDE"],
      ["detail", "FG"],
    ]);

    const wrapped = buildBreakdownRows(source, subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.oneLine,
      descriptionWidth: 1,
    });
    expect(
      wrapped
        .filter((row) => row.rowKind === "detail" || row.rowKind === "note")
        .filter((row) => row.descriptionLower !== "")
        .map((row) => [
          row.rowKind,
          row.descriptionLower,
          row.wrap,
          row.quantity,
          row.unit,
        ]),
    ).toEqual([
      ["detail", "Q", "keepLower", 12.3, "m3"],
      ["note", "A", "upper", null, ""],
      ["note", "B", "upper", null, ""],
      ["note", "C", "upper", null, ""],
      ["note", "D", "upper", null, ""],
      ["note", "E", "upper", null, ""],
      ["detail", "F", "keepUpper", null, ""],
      ["note", "G", "upper", null, ""],
    ]);
  });

  it("書式③は摘要の折り返しと詰めを④と同じ行列で出す", () => {
    const rows = buildBreakdownRows(
      [item({ descriptionUpper: "ABCDE", descriptionLower: "FGHIJ" })],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.excel,
        descriptionWidth: 1,
      },
    );
    const twoRow = buildBreakdownRows(
      [item({ descriptionUpper: "ABCDE", descriptionLower: "FGHIJ" })],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionWidth: 1,
      },
    );
    expect(rows).toEqual(twoRow);
  });

  it("書式①②③へ④のABCDE/固定＋FGブロックを折り直す", () => {
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        descriptionUpper: "ABCDE",
        descriptionLower: "固定",
        quantity: 100,
        unit: "m2",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 2,
        masterKey: "description",
        descriptionUpper: "FG",
        descriptionLower: "",
        quantity: 0,
        unit: "",
        name: "",
        partName: "",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const settings = (layout: number) => ({
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout,
      descriptionWidth: 1,
    });
    const rows1 = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.twoLine),
    ).filter((row) => row.rowKind === "detail" || row.rowKind === "note");
    const oneLineReference = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.oneLine),
    ).filter((row) => row.rowKind === "detail" || row.rowKind === "note");
    expect(rows1.every((row) => row.descriptionUpper === "")).toBe(true);
    expect(
      rows1.map((row) => [
        row.rowKind,
        row.descriptionUpper,
        row.descriptionLower,
        row.quantity,
        row.unit,
        row.remarksLower,
        row.wrap,
        row.masterKey,
      ]),
    ).toEqual(
      oneLineReference.map((row) => [
        row.rowKind,
        row.descriptionUpper,
        row.descriptionLower,
        row.quantity,
        row.unit,
        row.remarksLower,
        row.wrap,
        row.masterKey,
      ]),
    );

    const rows2 = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.oneLine),
    ).filter((row) => row.rowKind === "detail" || row.rowKind === "note");
    expect(
      rows2.map((row) => [
        row.rowKind,
        row.descriptionLower,
        row.wrap,
        row.masterKey,
      ]),
    ).toEqual([
      ["detail", "固", "lower", "quantity"],
      ["note", "定", "lower", "quantity"],
      ["note", "A", "upper", "quantity"],
      ["note", "B", "upper", "quantity"],
      ["note", "C", "upper", "quantity"],
      ["note", "D", "upper", "quantity"],
      ["note", "E", "upper", "quantity"],
      ["detail", "F", "keepUpper", "description"],
      ["note", "G", "upper", "description"],
    ]);

    const rows3 = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.excel),
    );
    const rows4 = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.twoRow),
    );
    expect(rows3).toEqual(rows4);
    expect(
      rows3
        .filter((row) => row.rowKind === "detail" || row.rowKind === "note")
        .map((row) => [row.rowKind, row.descriptionLower, row.wrap]),
    ).toEqual([
      ["note", "", undefined],
      ["detail", "固", "lower"],
      ["note", "定", "lower"],
      ["detail", "A", "upper"],
      ["note", "B", "upper"],
      ["detail", "C", "upper"],
      ["note", "D", "upper"],
      ["detail", "E", "upper"],
      ["note", "F", "keepUpper"],
      ["detail", "G", "upper"],
    ]);
  });

  it("書式①②③の長い明細を④のラップ結果から折り直し、幅0で原文へ戻す", () => {
    const source = [
      item({
        id: 1,
        masterKey: "quantity",
        subjectId: 2,
        partName: "",
        name: "打放型枠",
        descriptionUpper:
          "1テスト用摘要上 30文字超え① 30文字超え② 30文字超え③ 30文字超え④",
        descriptionLower:
          "1テスト用摘要下 30文字超えA 30文字超えB 30文字超えC 30文字超えD",
        quantity: 100,
        unit: "m2",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 2,
        masterKey: "description",
        subjectId: 2,
        partName: "",
        name: "",
        descriptionUpper:
          "1テスト用摘要上 30文字超え⑤ 30文字超え⑥ 30文字超え⑦ 30文字超え⑧",
        descriptionLower: "1テスト用摘要上 30文字超え⑨ 30文字超え⑩",
        quantity: 0,
        unit: "",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 3,
        masterKey: "title",
        subjectId: 2,
        partName: "",
        name: "テストタイトル",
        descriptionUpper: "",
        descriptionLower: "",
        quantity: 100,
        unit: "m2",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const settings = (layout: number, descriptionWidth: number) => ({
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout,
      descriptionWidth,
    });
    const direct = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.twoRow, 30),
    );
    const rows1 = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.twoLine, 30),
    );
    const rows2 = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.oneLine, 30),
    ).filter((row) => row.rowKind === "detail" || row.rowKind === "note");
    const detailRows1 = rows1.filter(
      (row) => row.rowKind === "detail" || row.rowKind === "note",
    );
    expect(detailRows1.every((row) => row.descriptionUpper === "")).toBe(true);
    expect(
      detailRows1.map((row) => [
        row.descriptionLower,
        row.quantity,
        row.unit,
        row.remarksLower,
      ]),
    ).toEqual(
      rows2.map((row) => [
        row.descriptionLower,
        row.quantity,
        row.unit,
        row.remarksLower,
      ]),
    );
    expect(
      detailRows1
        .filter((row) => row.rowKind === "detail" && row.unit !== "")
        .map((row) => [
          row.masterKey,
          row.partName,
          row.nameUpper,
          row.nameLower,
        ]),
    ).toEqual(
      buildBreakdownRows(
        source,
        subjects,
        settings(BREAKDOWN_LAYOUT.twoLine, 0),
      )
        .filter((row) => row.rowKind === "detail" && row.unit !== "")
        .map((row) => [
          row.masterKey,
          row.partName,
          row.nameUpper,
          row.nameLower,
        ]),
    );

    const upper = source[0].descriptionUpper;
    const lower = source[0].descriptionLower;
    const descriptionUpper = source[1].descriptionUpper;
    const descriptionLower = source[1].descriptionLower;
    const upperChunks = splitDescription(upper, 30);
    const lowerChunks = splitDescription(lower, 30);
    const descriptionUpperChunks = splitDescription(descriptionUpper, 30);
    const descriptionLowerChunks = splitDescription(descriptionLower, 30);
    expect(
      rows2.some((row) => (row.wrapOrder ?? 0) > 0),
    ).toBe(true);
    expect(
      unwrapBreakdownRows(rows2)
        .filter((row) => row.masterKey === "quantity")
        .map((row) => [
          row.rowKind,
          row.descriptionLower,
          row.quantity,
          row.unit,
        ]),
    ).toEqual([
      ["note", source[0].descriptionUpper, null, ""],
      [
        "detail",
        source[0].descriptionLower,
        source[0].quantity,
        source[0].unit,
      ],
    ]);
    expect(
      rows2.map((row) => [
        row.masterKey,
        row.rowKind,
        row.descriptionLower,
        row.wrap,
      ]),
    ).toEqual([
      ["quantity", "detail", lowerChunks[0].text, lowerChunks.length > 1 ? "lower" : "keepLower"],
      ...lowerChunks.slice(1).map((chunk) => [
        "quantity",
        "note",
        chunk.text,
        "lower",
      ]),
      ...upperChunks.map((chunk) => [
        "quantity",
        "note",
        chunk.text,
        upperChunks.length > 1 ? "upper" : "keepUpper",
      ]),
      ...descriptionUpperChunks.map((chunk, index) => [
        "description",
        index === 0 ? "detail" : "note",
        chunk.text,
        index === 0 ? "keepUpper" : "upper",
      ]),
      ...descriptionLowerChunks.map((chunk) => [
        "description",
        "note",
        chunk.text,
        descriptionUpperChunks.length <= 1 ? "keepLower" : "lower",
      ]),
      ["title", "detail", "", "keepLower"],
    ]);

    const rows3 = buildBreakdownRows(
      source,
      subjects,
      settings(BREAKDOWN_LAYOUT.excel, 30),
    );
    expect(rows3).toEqual(direct);

    let roundTrip = direct;
    for (const layout of [
      BREAKDOWN_LAYOUT.twoLine,
      BREAKDOWN_LAYOUT.oneLine,
      BREAKDOWN_LAYOUT.excel,
      BREAKDOWN_LAYOUT.twoRow,
    ]) {
      roundTrip = relayoutBreakdownRows(roundTrip, {
        layout,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 30,
      });
      expect(roundTrip, `書式${layout}`).toEqual(
        buildBreakdownRows(source, subjects, settings(layout, 30)),
      );
    }
    expect(roundTrip).toEqual(direct);

    for (const layout of [
      BREAKDOWN_LAYOUT.twoLine,
      BREAKDOWN_LAYOUT.oneLine,
      BREAKDOWN_LAYOUT.excel,
      BREAKDOWN_LAYOUT.twoRow,
    ]) {
      const wrapped = buildBreakdownRows(
        source,
        subjects,
        settings(layout, 30),
      );
      expect(
        relayoutBreakdownRows(wrapped, {
          layout,
          namePattern: NAME_PATTERN.asIs,
          descriptionWidth: 0,
        }),
      ).toEqual(buildBreakdownRows(source, subjects, settings(layout, 0)));
    }
  });

  it("②で摘要のみの明細を折り返しても部位名を重複せず、書式を戻せる", () => {
    const source = [
      item({
        id: 31,
        masterKey: "quantity-with-part-name",
        subjectId: 2,
        partName: "床",
        name: "長尺シート",
        descriptionUpper: "",
        descriptionLower: "数量摘要",
        quantity: 100,
        unit: "m2",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 32,
        masterKey: "description-only-with-part-name",
        subjectId: 2,
        partName: "説明部位テスト",
        name: "マスター説明行368",
        descriptionUpper: "",
        descriptionLower:
          "摘要の長い内容が幅20を超えて続きます。検証用のサンプル摘要です。",
        quantity: 0,
        unit: "",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const settings = (
      layout: number,
      descriptionWidth: number,
      namePattern = NAME_PATTERN.asIs,
    ) => ({
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout,
      descriptionWidth,
      namePattern,
    });
    const direct = (
      layout: number,
      descriptionWidth: number,
      namePattern = NAME_PATTERN.asIs,
    ) => buildBreakdownRows(source, subjects, settings(layout, descriptionWidth, namePattern));
    const oneLine = direct(BREAKDOWN_LAYOUT.oneLine, 20);
    const descriptionRows = oneLine.filter(
      (row) => row.masterKey === "description-only-with-part-name",
    );

    expect(
      descriptionRows.map((row) => [
        row.rowKind,
        row.nameUpper,
        row.nameLower,
        row.descriptionLower,
      ]),
    ).toEqual([
      ["detail", "", "説明部位テスト マスター説明行368", ""],
      ["note", "", "", "摘要の長い内容が幅20"],
      ["note", "", "", "を超えて続きます。検"],
      ["note", "", "", "証用のサンプル摘要で"],
      ["note", "", "", "す。"],
    ]);
    expect(descriptionRows.map((row) => row.wrap)).toEqual([
      "keepUpper",
      "lower",
      "lower",
      "lower",
      "lower",
    ]);
    expect(descriptionRows[0].wrapUpperSource).toBeTruthy();

    let roundTrip = direct(BREAKDOWN_LAYOUT.twoRow, 20);
    for (const layout of [
      BREAKDOWN_LAYOUT.twoLine,
      BREAKDOWN_LAYOUT.oneLine,
      BREAKDOWN_LAYOUT.excel,
      BREAKDOWN_LAYOUT.twoRow,
    ]) {
      roundTrip = relayoutBreakdownRows(roundTrip, {
        layout,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 20,
      });
      expect(roundTrip, `書式${layout}`).toEqual(direct(layout, 20));
    }

    const oneLineToTwoRow = relayoutBreakdownRows(oneLine, {
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.asIs,
      descriptionWidth: 20,
    });
    expect(oneLineToTwoRow).toEqual(direct(BREAKDOWN_LAYOUT.twoRow, 20));
    expect(
      relayoutBreakdownRows(oneLine, {
        layout: BREAKDOWN_LAYOUT.twoLine,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 20,
      }),
    ).toEqual(direct(BREAKDOWN_LAYOUT.twoLine, 20));
    expect(
      relayoutBreakdownRows(oneLine, {
        layout: BREAKDOWN_LAYOUT.oneLine,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 0,
      }),
    ).toEqual(direct(BREAKDOWN_LAYOUT.oneLine, 0));

    const colonOneLine = direct(
      BREAKDOWN_LAYOUT.oneLine,
      20,
      NAME_PATTERN.withPartFullColon,
    ).filter(
      (row) => row.masterKey === "description-only-with-part-name",
    );
    expect(
      colonOneLine.map((row) => [row.rowKind, row.nameLower]),
    ).toEqual([
      ["detail", "説明部位テスト：マスター説明行368"],
      ["note", ""],
      ["note", ""],
      ["note", ""],
      ["note", ""],
    ]);
    expect(
      relayoutBreakdownRows(
        direct(
          BREAKDOWN_LAYOUT.oneLine,
          20,
          NAME_PATTERN.withPartFullColon,
        ),
        {
          layout: BREAKDOWN_LAYOUT.twoRow,
          namePattern: NAME_PATTERN.withPartFullColon,
          descriptionWidth: 20,
        },
      ),
    ).toEqual(
      direct(
        BREAKDOWN_LAYOUT.twoRow,
        20,
        NAME_PATTERN.withPartFullColon,
      ),
    );
    expect(
      relayoutBreakdownRows(
        direct(
          BREAKDOWN_LAYOUT.oneLine,
          20,
          NAME_PATTERN.withPartFullColon,
        ),
        {
          layout: BREAKDOWN_LAYOUT.oneLine,
          namePattern: NAME_PATTERN.withPartFullColon,
          descriptionWidth: 0,
        },
      ),
    ).toEqual(
      direct(
        BREAKDOWN_LAYOUT.oneLine,
        0,
        NAME_PATTERN.withPartFullColon,
      ),
    );
  });

  it("②の作成済み行を再レイアウトしても部位＋名称を重複しない", () => {
    const settings = {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.oneLine,
      namePattern: NAME_PATTERN.withPart,
      descriptionWidth: 20,
    };
    const rows = buildBreakdownRows(
      [
        item({
          masterKey: "part-name-no-quantity",
          partName: "床",
          name: "検証通常明細368",
          descriptionUpper: "",
          descriptionLower: "",
          quantity: 0,
          unit: "",
          remarksUpper: "",
          remarksLower: "",
        }),
      ],
      subjects,
      settings,
    );

    const relayouted = relayoutBreakdownRows(rows, settings);
    expect(
      relayouted
        .filter(
          (row) =>
            row.rowKind === "detail" &&
            row.masterKey === "part-name-no-quantity",
        )
        .map((row) => row.nameLower)
        .filter(Boolean),
    ).toEqual(["床 検証通常明細368"]);
  });

  it("幅20で④→①→②→③→④を折り直し、幅0で摘要と取消線を復元する", () => {
    const source = [
      item({
        id: 21,
        masterKey: "wrap-main",
        subjectId: 2,
        part1: "内部",
        partNumber: 12,
        partName: "床",
        name: "長尺シート",
        descriptionUpper: "上段摘要のテキストが幅20を超えて続きます ABCDE FGHIJ",
        descriptionLower: "下段摘要のテキストも幅20を超えて続きます KLMNO PQRST",
        quantity: 100,
        unit: "m2",
        remarksUpper: "上段備考",
        remarksLower: "下段備考",
        struck: 1,
      }),
      item({
        id: 22,
        masterKey: "wrap-note",
        subjectId: 2,
        part1: "内部",
        partNumber: 12,
        partName: "",
        name: "",
        descriptionUpper: "説明明細の摘要が幅20を超えて続くテスト用です",
        descriptionLower: "説明明細の下段摘要も折り返すテスト用です",
        quantity: 0,
        unit: "",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const baseSettings = {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      partTitlesOn: true,
      partTitles: [{ from: 10, title: "基本部位タイトル" }],
    };
    const settings = (layout: number, descriptionWidth: number) => ({
      ...baseSettings,
      layout,
      descriptionWidth,
    });
    const layouts = [
      BREAKDOWN_LAYOUT.twoLine,
      BREAKDOWN_LAYOUT.oneLine,
      BREAKDOWN_LAYOUT.excel,
      BREAKDOWN_LAYOUT.twoRow,
    ];
    const direct = (layout: number) =>
      buildBreakdownRows(source, subjects, settings(layout, 20));

    let roundTrip = direct(BREAKDOWN_LAYOUT.twoRow);
    for (const layout of [
      BREAKDOWN_LAYOUT.twoLine,
      BREAKDOWN_LAYOUT.oneLine,
      BREAKDOWN_LAYOUT.excel,
      BREAKDOWN_LAYOUT.twoRow,
    ]) {
      roundTrip = relayoutBreakdownRows(roundTrip, {
        layout,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 20,
      });
      expect(roundTrip).toEqual(direct(layout));
    }

    layouts.forEach((layout) => {
      const wrapped = direct(layout);
      const restored = relayoutBreakdownRows(wrapped, {
        layout,
        namePattern: NAME_PATTERN.asIs,
        descriptionWidth: 0,
      });
      expect(restored).toEqual(
        buildBreakdownRows(source, subjects, settings(layout, 0)),
      );
    });

    const withSubtotal = withSubjectSubtotals(
      buildBreakdownRows(
        source,
        subjects,
        settings(BREAKDOWN_LAYOUT.twoRow, 20),
      ).map((row) =>
        row.masterKey === "wrap-main" && row.quantity !== null
          ? { ...row, amount: 123 }
          : row,
      ),
    );
    expect(
      withSubtotal
        .filter((row) => row.rowKind === "title")
        .map((row) => row.nameLower),
    ).toEqual(["（内部）", "基本部位タイトル"]);
    const subtotals = withSubtotal.filter((row) => row.subtotal === true);
    expect(subtotals).toHaveLength(1);
    expect(subtotals[0]).toMatchObject({ nameLower: "小計", amount: 123 });
  });

  it("書式②は幅20でも指定した部位：名称を重ねず表示する", () => {
    const rows = buildBreakdownRows(
      [
        item({
          partName: "床",
          name: "長尺シート",
          descriptionUpper: "上段摘要のテキストが幅20を超えて続きます",
          descriptionLower: "下段摘要のテキストも幅20を超えて続きます",
        }),
      ],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.oneLine,
        namePattern: NAME_PATTERN.withPartFullColon,
        descriptionWidth: 20,
      },
    );
    expect(
      rows.find(
        (row) => row.rowKind === "detail" && row.masterKey === "k1",
      )?.nameLower,
    ).toBe("床：長尺シート");
  });
});

describe("数量の丸め", () => {
  it("100以上は整数、100未満は小数1桁", () => {
    expect(roundQuantity(123.45, DEFAULT_BREAKDOWN_SETTINGS)).toBe(123);
    expect(roundQuantity(12.34, DEFAULT_BREAKDOWN_SETTINGS)).toBe(12.3);
    expect(roundQuantity(100, DEFAULT_BREAKDOWN_SETTINGS)).toBe(100);
  });

  it("小数1桁で0になる場合は数字が出る桁まで表示する", () => {
    expect(roundQuantity(0.04, DEFAULT_BREAKDOWN_SETTINGS)).toBe(0.04);
    expect(roundQuantity(0.0004, DEFAULT_BREAKDOWN_SETTINGS)).toBe(0.0004);
    expect(roundQuantity(0, DEFAULT_BREAKDOWN_SETTINGS)).toBe(0);
  });
});

describe("文字の変換", () => {
  it("半角と全角を変換する", () => {
    expect(toFullWidth("A1-2")).toBe("Ａ１－２");
    expect(toHalfWidth("Ａ１－２")).toBe("A1-2");
  });

  it("摘要の文字を置き換える", () => {
    expect(applyReplacements("21*18", [{ from: "*", to: "✕" }])).toBe("21✕18");
  });

  it("比較では確定回の明細に今の文字設定を当て、部位と保存行は変えない", () => {
    const built = buildBreakdownRows(
      [
        item({
          partName: "EVﾋﾟｯﾄ床",
          name: "ｱﾙﾐﾄﾞｱ",
          descriptionUpper: "ﾎﾟﾘｻﾙﾌｧｲﾄﾞ系 15*10",
          descriptionLower: "15×10",
          unit: "ヶ所",
        }),
      ],
      subjects,
      {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.oneLine,
        namePattern: NAME_PATTERN.withPart,
      },
    );
    const rows = built.map((row) =>
      row.rowKind === "subject"
        ? {
            ...row,
            nameLower: "ﾎﾟﾘｻﾙﾌｧｲﾄﾞ系 15*10",
            descriptionUpper: "15*10",
            unit: "ヶ所",
          }
        : {
            ...row,
            nameUpper: "EVﾋﾟｯﾄ床 ｱﾙﾐﾄﾞｱ",
            nameLower: "EVﾋﾟｯﾄ床 ｱﾙﾐﾄﾞｱ",
            descriptionUpper: "ﾎﾟﾘｻﾙﾌｧｲﾄﾞ系 15*10",
            descriptionLower: "15×10",
            unit: "ヶ所",
          },
    );
    const detail = rows.find((row) => row.rowKind === "detail");
    expect(detail).toBeDefined();
    rows.push({
      ...detail!,
      rowKind: "note",
      quantity: null,
      unit: "",
    });
    const original = structuredClone(rows);
    const converted = applyTextSettingsToRows(rows, {
      replacements: [{ from: "*", to: "×" }],
      unitReplacements: [{ from: "ヶ所", to: "か所" }],
      nameWidth: "full",
      descriptionCharWidth: "raw",
    });

    expect(converted).toHaveLength(rows.length);
    expect(converted).not.toBe(rows);
    converted.forEach((row, index) => expect(row).not.toBe(rows[index]));
    expect(rows).toEqual(original);
    expect(converted[0].nameLower).toBe("ﾎﾟﾘｻﾙﾌｧｲﾄﾞ系 15*10");
    expect(converted[0].descriptionUpper).toBe("15*10");
    expect(converted[0].unit).toBe("ヶ所");

    const convertedDetail = converted.find((row) => row.rowKind === "detail");
    expect(convertedDetail).toMatchObject({
      partName: "EVﾋﾟｯﾄ床",
      nameUpper: "EVﾋﾟｯﾄ床 アルミドア",
      nameLower: "EVﾋﾟｯﾄ床 アルミドア",
      descriptionUpper: "ﾎﾟﾘｻﾙﾌｧｲﾄﾞ系 15×10",
      descriptionLower: "15×10",
      unit: "か所",
    });
    const convertedNote = converted[converted.length - 1];
    expect(convertedNote.rowKind).toBe("note");
    expect(convertedNote).toMatchObject({
      descriptionUpper: "ﾎﾟﾘｻﾙﾌｧｲﾄﾞ系 15×10",
      descriptionLower: "15×10",
      unit: "",
    });
  });

  it("比較用の確定行にも摘要の置き換え後に文字幅を当てる", () => {
    const rows = buildBreakdownRows(
      [
        item({
          descriptionUpper: "ＡＢＣ*１",
          descriptionLower: "カタカナ*２",
        }),
      ],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const converted = applyTextSettingsToRows(rows, {
      replacements: [{ from: "*", to: "✕" }],
      unitReplacements: [],
      nameWidth: "raw",
      descriptionCharWidth: "half",
    });
    const upper = converted.find(
      (row) => row.masterKey === "k1" && row.rowKind === "note",
    );
    const lower = converted.find(
      (row) => row.masterKey === "k1" && row.rowKind === "detail",
    );

    expect(upper?.descriptionLower).toBe("ABC✕1");
    expect(lower?.descriptionLower).toBe("ｶﾀｶﾅ✕2");
    expect(
      rows.find((row) => row.masterKey === "k1" && row.rowKind === "note")
        ?.descriptionLower,
    ).toBe("ＡＢＣ*１");
  });
});

describe("内訳書の行づくり", () => {
  it("科目見出しの下に明細を並べ、上段は次の行へ送る", () => {
    const rows = buildBreakdownRows(
      [item({})],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    expect(rows[0].rowKind).toBe("subject");
    expect(rows[0].subjectName).toBe("コンクリート工事");
    // 数量・単位のある明細は下段が主、上段は次の行（note）へ送る
    expect(rows[1].nameUpper).toBe("基礎");
    expect(rows[1].nameLower).toBe("普通コンクリート");
    expect(rows[1].descriptionLower).toBe("呼び強度21");
    expect(rows[1].quantity).toBe(12.3);
    expect(rows[2].rowKind).toBe("note");
    expect(rows[2].descriptionLower).toBe("FC21*18");
    expect(rows[2].remarksLower).toBe("上段備考");
  });

  it("数量・単位が無い明細は上段を残して下段を次の行へ送る", () => {
    const rows = buildBreakdownRows(
      [item({ unit: "" })],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    expect(rows[1].quantity).toBeNull();
    expect(rows[1].descriptionLower).toBe("FC21*18");
    expect(rows[2].descriptionLower).toBe("呼び強度21");
  });

  it("書式②は部位＋半角スペース＋名称の1段にする", () => {
    const rows = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.oneLine,
    });
    expect(rows[1].nameUpper).toBe("");
    expect(rows[1].nameLower).toBe("基礎 普通コンクリート");
  });

  it("書式④は集計書のまま2段2行にする", () => {
    const rows = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
    });
    // 上段（部位名・摘要上段・備考上段）と下段（名称・摘要下段・数量）が別の行になる
    expect(rows[1]).toMatchObject({
      rowKind: "note",
      nameLower: "基礎",
      descriptionLower: "FC21*18",
      remarksLower: "上段備考",
      quantity: null,
    });
    expect(rows[2]).toMatchObject({
      rowKind: "detail",
      nameLower: "普通コンクリート",
      descriptionLower: "呼び強度21",
      remarksLower: "下段備考",
      quantity: 12.3,
      unit: "m3",
    });
  });

  it("書式④は上段が空でも2行1組にする", () => {
    const rows = buildBreakdownRows(
      [item({ partName: "", descriptionUpper: "", remarksUpper: "" })],
      subjects,
      { ...DEFAULT_BREAKDOWN_SETTINGS, layout: BREAKDOWN_LAYOUT.twoRow },
    );
    expect(rows).toHaveLength(3);
    expect(rows[1].rowKind).toBe("note");
    expect(rows[1].nameLower).toBe("");
    expect(rows[2].nameLower).toBe("普通コンクリート");
  });

  it("部位Ⅰが変わるところへタイトル行を入れる", () => {
    const rows = buildBreakdownRows(
      [
        item({ part1: "内部", masterKey: "k1" }),
        item({ part1: "内部", masterKey: "k2" }),
        item({ part1: "外部", masterKey: "k3" }),
      ],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const titles = rows.filter((row) => row.rowKind === "title");
    expect(titles.map((row) => row.nameLower)).toEqual([
      "（内部）",
      "（外部）",
    ]);
  });

  it("部位Ⅱの切り替わりに見出しを入れ、基本部位の見出しを出し直す", () => {
    const items = [
      item({
        id: 1,
        masterKey: "part2-1",
        part1: "共用内装",
        part2: "1階レセプション",
        partNumber: 11,
        name: "受付A",
        descriptionUpper: "",
        descriptionLower: "",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 2,
        masterKey: "part2-2",
        part1: "共用内装",
        part2: "1階レセプション",
        partNumber: 11,
        name: "受付B",
        descriptionUpper: "",
        descriptionLower: "",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 3,
        masterKey: "part2-3",
        part1: "共用内装",
        part2: "2階ロビー",
        partNumber: 11,
        name: "ロビー",
        descriptionUpper: "",
        descriptionLower: "",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 4,
        masterKey: "part2-4",
        part1: "外部",
        part2: "",
        partNumber: 11,
        name: "外部明細",
        descriptionUpper: "",
        descriptionLower: "",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const settings = { ...DEFAULT_BREAKDOWN_SETTINGS, partTitlesOn: true };
    const rows = buildBreakdownRows(items, subjects, settings);
    const names = rows.map((row) =>
      row.rowKind === "subject" ? row.subjectName : row.nameLower,
    );

    expect(names).toEqual([
      "コンクリート工事",
      "（共用内装）",
      "＜1階レセプション＞",
      "＜床＞",
      "受付A",
      "受付B",
      "＜2階ロビー＞",
      "＜床＞",
      "ロビー",
      "（外部）",
      "＜床＞",
      "外部明細",
    ]);
    expect(rows.some((row) => row.nameLower === "＜＞")).toBe(false);

    const relayouted = relayoutBreakdownRows(rows, {
      layout: BREAKDOWN_LAYOUT.oneLine,
      namePattern: NAME_PATTERN.asIs,
    });
    expect(
      relayouted
        .filter((row) => row.rowKind === "title")
        .map((row) => row.nameLower),
    ).toEqual([
      "（共用内装）",
      "＜1階レセプション＞",
      "＜床＞",
      "＜2階ロビー＞",
      "＜床＞",
      "（外部）",
      "＜床＞",
    ]);
    const part2Heading = toCompareBlocks(
      relayouted,
      BREAKDOWN_LAYOUT.twoRow,
    ).find((block) => block.lower.nameLower === "＜1階レセプション＞");
    expect(part2Heading?.heading).toBe(true);

    const grouped = buildGroupedBreakdownRows(
      [{ name: "居室", items }],
      settings,
    );
    expect(grouped.some((row) => row.nameLower === "＜1階レセプション＞")).toBe(
      false,
    );
  });

  it("名称の文字を全角・半角にそろえる（部位名はそのまま）", () => {
    const source = item({ partName: "ﾌｶｼ壁", name: "ﾒﾀｶﾗｰSK-FB" });
    const full = buildBreakdownRows([source], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      nameWidth: "full",
    });
    expect(full[1].nameUpper).toBe("ﾌｶｼ壁");
    expect(full[1].nameLower).toBe("メタカラーＳＫ－ＦＢ");

    const half = buildBreakdownRows([source], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      nameWidth: "half",
    });
    expect(half[1].nameLower).toBe("ﾒﾀｶﾗｰSK-FB");
  });

  it("摘要の置き換え後に上段・下段を全角・半角へそろえ、備考は変えない", () => {
    const source = item({
      descriptionUpper: "ＡＢＣ*１",
      descriptionLower: "カタカナ*２",
      remarksUpper: "ＡＢＣ*１",
      remarksLower: "カタカナ*２",
    });
    const build = (descriptionCharWidth: string, replace = true) =>
      buildBreakdownRows([source], subjects, {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.twoRow,
        descriptionCharWidth,
        replacements: replace ? [{ from: "*", to: "✕" }] : [],
      });
    const upperOf = (rows: ReturnType<typeof buildBreakdownRows>) =>
      rows.find(
        (row) => row.masterKey === source.masterKey && row.rowKind === "note",
      )!;
    const lowerOf = (rows: ReturnType<typeof buildBreakdownRows>) =>
      rows.find(
        (row) => row.masterKey === source.masterKey && row.rowKind === "detail",
      )!;

    const full = build("full");
    expect(upperOf(full).descriptionLower).toBe("ＡＢＣ✕１");
    expect(lowerOf(full).descriptionLower).toBe("カタカナ✕２");
    expect(upperOf(full).remarksLower).toBe("ＡＢＣ*１");
    expect(lowerOf(full).remarksLower).toBe("カタカナ*２");

    const half = build("half");
    expect(upperOf(half).descriptionLower).toBe("ABC✕1");
    expect(lowerOf(half).descriptionLower).toBe("ｶﾀｶﾅ✕2");

    const raw = build("raw", false);
    expect(upperOf(raw).descriptionLower).toBe("ＡＢＣ*１");
    expect(lowerOf(raw).descriptionLower).toBe("カタカナ*２");
  });

  it("名称パターンで部位＋名称にできる", () => {
    const rows = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      namePattern: NAME_PATTERN.withPart,
    });
    expect(rows[1].nameLower).toBe("基礎 普通コンクリート");
  });

  it("書式④でも名称パターンで部位：名称にできる", () => {
    const rows = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.withPartColon,
    });
    expect(rows[1].nameLower).toBe("");
    expect(rows[2].nameLower).toBe("基礎:普通コンクリート");
    const fullColon = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.withPartFullColon,
    });
    expect(fullColon[2].nameLower).toBe("基礎：普通コンクリート");
  });

  it("部位番号の範囲が変わるところに基本部位のタイトル行が出る", () => {
    const rows = buildBreakdownRows(
      [
        item({ partNumber: 11 }),
        item({ partNumber: 15 }),
        item({ partNumber: 25 }),
        item({ partNumber: 72 }),
      ],
      subjects,
      { ...DEFAULT_BREAKDOWN_SETTINGS, partTitlesOn: true },
    );
    expect(
      rows.map((row) =>
        row.rowKind === "subject" ? row.subjectName : row.nameLower,
      ),
    ).toEqual([
      "コンクリート工事",
      "＜床＞",
      "普通コンクリート",
      "",
      "普通コンクリート",
      "",
      "＜巾木＞",
      "普通コンクリート",
      "",
      "＜その他＞",
      "普通コンクリート",
      "",
    ]);
  });

  it("基本部位のタイトル行は部位Ⅰが変わると出し直す", () => {
    const rows = buildBreakdownRows(
      [
        item({ part1: "内部", partNumber: 11 }),
        item({ part1: "外部", partNumber: 12 }),
      ],
      subjects,
      { ...DEFAULT_BREAKDOWN_SETTINGS, partTitlesOn: true },
    );
    expect(
      rows.map((row) =>
        row.rowKind === "subject" ? row.subjectName : row.nameLower,
      ),
    ).toEqual([
      "コンクリート工事",
      "（内部）",
      "＜床＞",
      "普通コンクリート",
      "",
      "（外部）",
      "＜床＞",
      "普通コンクリート",
      "",
    ]);
  });

  it("部位タイトル行を出さない設定では出ない（表は残る）", () => {
    const rows = buildBreakdownRows(
      [item({ partNumber: 11 }), item({ partNumber: 25 })],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    expect(rows.some((row) => row.nameLower === "＜床＞")).toBe(false);
    expect(rows.some((row) => row.nameLower === "＜巾木＞")).toBe(false);
  });

  it("名称パターンで部位：名称にできる（2段1行・1段とも）", () => {
    const twoLine = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      namePattern: NAME_PATTERN.withPartColon,
    });
    expect(twoLine[1].nameUpper).toBe("");
    expect(twoLine[1].nameLower).toBe("基礎:普通コンクリート");
    const oneLine = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.oneLine,
      namePattern: NAME_PATTERN.withPartColon,
    });
    expect(oneLine[1].nameLower).toBe("基礎:普通コンクリート");
  });

  it("工種科目の並びを設定どおりにする", () => {
    const rows = buildBreakdownRows(
      [item({}), item({ id: 2, masterKey: "k2", subjectId: 2 })],
      subjects,
      { ...DEFAULT_BREAKDOWN_SETTINGS, subjectOrder: [2, 1] },
    );
    expect(rows[0].subjectName).toBe("型枠工事");
  });

  it("集計書から使っている科目と単位を抜き出す", () => {
    const items = [item({}), item({ id: 2, subjectId: 2, unit: "m2" })];
    expect(collectSubjectOrder(items, subjects)).toEqual([1, 2]);
    expect(collectUnits(items)).toEqual(["m3", "m2"]);
  });

  it("新しい科目は科目マスターの並びで直前の科目の直後に入る（後ろに並べない）", () => {
    const list = [
      { id: 1, name: "A", displayOrder: 1 },
      { id: 2, name: "B", displayOrder: 2 },
      { id: 3, name: "C", displayOrder: 3 },
      { id: 4, name: "D", displayOrder: 4 },
    ];
    // 並びそのまま：1回目に無いD(4)はC(3)の直後
    expect(mergeSubjectOrder([1, 3], [1, 3, 4], list)).toEqual([1, 3, 4]);
    // 新しい科目どうしも科目マスターの順で入る
    expect(mergeSubjectOrder([1, 3], [1, 2, 3, 4], list)).toEqual([1, 2, 3, 4]);
    // 並びを動かしている場合：覚えた並び [3,1]（C→A）。新しいB(2)は
    // 科目マスター順で直前のA(1)の直後（前後の科目から位置を決める）
    expect(mergeSubjectOrder([3, 1], [2], list)).toEqual([3, 1, 2]);
    // どの既存科目より前なら先頭
    expect(mergeSubjectOrder([2, 3], [1, 2, 3], list)).toEqual([1, 2, 3]);
  });
});

describe("内訳書の書式を並べ替える", () => {
  const relayoutItems = [
    item({
      id: 101,
      masterKey: "relayout-101",
      part1: "内部",
      partNumber: 11,
      partName: "床",
      name: "ビニルクロス　ＶＰ",
      descriptionUpper: "上段摘要",
      descriptionLower: "下段摘要",
      remarksUpper: "上段備考",
      remarksLower: "下段備考",
    }),
    item({
      id: 102,
      masterKey: "relayout-102",
      part1: "内部",
      partNumber: 31,
      partName: "",
      subjectId: 2,
      name: "部位名のない明細",
      descriptionUpper: "",
      descriptionLower: "数量のある明細",
      remarksUpper: "",
      remarksLower: "備考",
    }),
    item({
      id: 103,
      masterKey: "relayout-103",
      part1: "外部",
      partNumber: 70,
      partName: "壁",
      name: "数量なし明細",
      unit: "",
      descriptionUpper: "上段が主",
      descriptionLower: "下段摘要",
      remarksUpper: "上段備考",
      remarksLower: "下段備考",
    }),
  ];
  const baseSettings = {
    ...DEFAULT_BREAKDOWN_SETTINGS,
    partTitlesOn: true,
    replacements: [{ from: "上段", to: "先行" }],
  };
  const layouts = [
    BREAKDOWN_LAYOUT.twoLine,
    BREAKDOWN_LAYOUT.oneLine,
    BREAKDOWN_LAYOUT.excel,
    BREAKDOWN_LAYOUT.twoRow,
  ];
  const namePatterns = [
    NAME_PATTERN.asIs,
    NAME_PATTERN.withPart,
    NAME_PATTERN.withPartColon,
    NAME_PATTERN.withPartFullColon,
  ];
  const fuzzLayouts = [
    BREAKDOWN_LAYOUT.twoLine,
    BREAKDOWN_LAYOUT.oneLine,
    BREAKDOWN_LAYOUT.excel,
    BREAKDOWN_LAYOUT.twoRow,
  ];
  const fuzzNamePatterns = [
    NAME_PATTERN.asIs,
    NAME_PATTERN.withPart,
    NAME_PATTERN.withPartColon,
  ];
  const fuzzWidths = [0, 20, 34];
  const fuzzTexts = [
    "",
    "短い",
    "天板:ｵｰｸ突板 ﾌﾗｯｼｭ t=25",
    "(ﾆｭｰｽﾄｰﾝｼﾞｬﾊﾟﾝ)/GRESPANIA ARTIC 600*600*10",
    "上段が長い場合の摘要の折り返しテストです。さらに長く",
  ];
  const transitionSettings = (
    layout: number,
    namePattern: number,
    descriptionWidth: number,
  ) => ({
    ...DEFAULT_BREAKDOWN_SETTINGS,
    layout,
    namePattern,
    descriptionWidth,
  });
  const comparableRows = (rows: ReturnType<typeof buildBreakdownRows>) =>
    rows.map((row) => ({
      rowKind: row.rowKind,
      partName: row.partName,
      nameUpper: row.nameUpper,
      nameLower: row.nameLower,
      descriptionUpper: row.descriptionUpper,
      descriptionLower: row.descriptionLower,
      remarksUpper: row.remarksUpper,
      remarksLower: row.remarksLower,
      quantity: row.quantity,
      unit: row.unit,
    }));
  const expectTransitionsToMatchFreshBuilds = (
    items: readonly BreakdownSourceItem[],
    sourceLayout: number,
    sourceNamePattern: number,
    descriptionWidth: number,
  ) => {
    const sourceSettings = transitionSettings(
      sourceLayout,
      sourceNamePattern,
      descriptionWidth,
    );
    const sourceRows = buildBreakdownRows(items, subjects, sourceSettings);
    fuzzLayouts.forEach((targetLayout) =>
      fuzzNamePatterns.forEach((targetNamePattern) => {
        const targetSettings = transitionSettings(
          targetLayout,
          targetNamePattern,
          descriptionWidth,
        );
        const once = relayoutBreakdownRows(sourceRows, targetSettings);
        expect(comparableRows(once)).toEqual(
          comparableRows(buildBreakdownRows(items, subjects, targetSettings)),
        );
        expect(
          comparableRows(relayoutBreakdownRows(once, targetSettings)),
        ).toEqual(comparableRows(once));
      }),
    );
  };

  it("全書式・名称欄の組み合わせで新規転記と同じ行になる", () => {
    layouts.forEach((sourceLayout) =>
      namePatterns.forEach((sourcePattern) => {
        const sourceRows = buildBreakdownRows(relayoutItems, subjects, {
          ...baseSettings,
          layout: sourceLayout,
          namePattern: sourcePattern,
        });
        layouts.forEach((targetLayout) =>
          namePatterns.forEach((targetPattern) => {
            const targetSettings = {
              ...baseSettings,
              layout: targetLayout,
              namePattern: targetPattern,
            };
            expect(relayoutBreakdownRows(sourceRows, targetSettings)).toEqual(
              buildBreakdownRows(relayoutItems, subjects, targetSettings),
            );
          }),
        );
      }),
    );
  });

  it("シード固定の明細で全書式の再配置が新規転記と一致し、2回目も変わらない", () => {
    const fuzzSubjects = [{ id: 42, name: "家具工事", displayOrder: 1 }];
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % limit;
    };
    const mismatches: Record<string, number> = {};
    const nonIdempotent: Record<string, number> = {};

    for (let iteration = 0; iteration < 100; iteration += 1) {
      const count = 1 + random(4);
      const items = Array.from({ length: count }, (_, index) => {
        const hasQuantity = random(2) === 0;
        return item({
          id: index + 1,
          masterKey: `fuzz-${iteration}-${index}`,
          subjectId: 42,
          partNumber: 110,
          partName: random(2) ? `Eタイプ${index}` : "",
          name: hasQuantity ? "棚" : random(3) === 0 ? "名" : "",
          descriptionUpper: fuzzTexts[random(fuzzTexts.length)],
          descriptionLower: fuzzTexts[random(fuzzTexts.length)],
          quantity: hasQuantity ? 3 : 0,
          unit: hasQuantity ? "ヶ所" : "",
          remarksUpper: "",
          remarksLower: "",
        });
      });

      fuzzNamePatterns.forEach((namePattern) => {
        const twoLineWidth0 = buildBreakdownRows(
          items,
          fuzzSubjects,
          transitionSettings(BREAKDOWN_LAYOUT.twoLine, namePattern, 0),
        );
        const twoLineWidth999 = buildBreakdownRows(
          items,
          fuzzSubjects,
          transitionSettings(BREAKDOWN_LAYOUT.twoLine, namePattern, 999),
        );
        expect(comparableRows(twoLineWidth999)).toEqual(
          comparableRows(twoLineWidth0),
        );

        [20, 34].forEach((width) => {
          const twoLine = buildBreakdownRows(
            items,
            fuzzSubjects,
            transitionSettings(BREAKDOWN_LAYOUT.twoLine, namePattern, width),
          );
          const oneLine = buildBreakdownRows(
            items,
            fuzzSubjects,
            transitionSettings(BREAKDOWN_LAYOUT.oneLine, namePattern, width),
          );
          const twoLineDetails = twoLine.filter(
            (row) => row.rowKind === "detail" || row.rowKind === "note",
          );
          const oneLineDetails = oneLine.filter(
            (row) => row.rowKind === "detail" || row.rowKind === "note",
          );
          expect(
            twoLineDetails.every((row) => row.descriptionUpper === ""),
          ).toBe(true);
          expect(
            twoLineDetails.map((row) => [
              row.descriptionLower,
              row.quantity,
              row.unit,
              row.remarksLower,
            ]),
          ).toEqual(
            oneLineDetails.map((row) => [
              row.descriptionLower,
              row.quantity,
              row.unit,
              row.remarksLower,
            ]),
          );
          expect(
            twoLine
              .filter((row) => row.rowKind === "detail" && row.unit !== "")
              .map((row) => [
                row.masterKey,
                row.partName,
                row.nameUpper,
                row.nameLower,
              ]),
          ).toEqual(
            twoLineWidth0
              .filter((row) => row.rowKind === "detail" && row.unit !== "")
              .map((row) => [
                row.masterKey,
                row.partName,
                row.nameUpper,
                row.nameLower,
              ]),
          );
        });
      });

      fuzzNamePatterns.forEach((namePattern) =>
        fuzzLayouts.forEach((from) =>
          fuzzLayouts.forEach((to) =>
            fuzzWidths.forEach((width) => {
              const sourceSettings = transitionSettings(
                from,
                namePattern,
                width,
              );
              const targetSettings = transitionSettings(to, namePattern, width);
              const source = buildBreakdownRows(
                items,
                fuzzSubjects,
                sourceSettings,
              );
              const once = relayoutBreakdownRows(source, targetSettings);
              const twice = relayoutBreakdownRows(once, targetSettings);
              const direct = buildBreakdownRows(
                items,
                fuzzSubjects,
                targetSettings,
              );
              const key = `${from}->${to}`;

              if (
                JSON.stringify(comparableRows(once)) !==
                JSON.stringify(comparableRows(direct))
              )
                mismatches[key] = (mismatches[key] ?? 0) + 1;
              if (
                JSON.stringify(comparableRows(twice)) !==
                JSON.stringify(comparableRows(once))
              )
                nonIdempotent[key] = (nonIdempotent[key] ?? 0) + 1;
            }),
          ),
        ),
      );
    }

    expect(mismatches).toEqual({});
    expect(nonIdempotent).toEqual({});
  });

  it("②1段の棚で上段だけが折り返されても数量と単位を保つ", () => {
    const items = [
      item({
        id: 301,
        masterKey: "upper-only-shelf",
        partName: "",
        name: "棚",
        descriptionUpper: "天板:ｵｰｸ突板 ﾌﾗｯｼｭ t=25",
        descriptionLower: "",
        quantity: 3,
        unit: "ヶ所",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 302,
        masterKey: "upper-only-following",
        partName: "",
        name: "後続明細",
        descriptionUpper: "",
        descriptionLower: "後続の摘要",
        quantity: 1,
        unit: "ヶ所",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];

    expectTransitionsToMatchFreshBuilds(
      items,
      BREAKDOWN_LAYOUT.oneLine,
      NAME_PATTERN.withPart,
      20,
    );
  });

  it("①2段1行では説明明細も摘要下段だけに並べる", () => {
    const upperA = "下部腰壁:ﾀｲﾙ仕上";
    const lowerA = "(ﾆｭｰｽﾄｰﾝｼﾞｬﾊﾟﾝ)/GRESPANIA ARTIC 600*600*10";
    const upperB = "備考:ｽﾗｲﾄﾞﾚｰﾙ(ｿﾌﾄｸﾛｰｽﾞ付)";
    const lowerB = "※ﾐﾗｰはFFE工事";
    const source = [
      item({
        id: 401,
        masterKey: "description-A",
        partName: "",
        name: "",
        descriptionUpper: upperA,
        descriptionLower: lowerA,
        quantity: 0,
        unit: "",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 402,
        masterKey: "description-B",
        partName: "",
        name: "",
        descriptionUpper: upperB,
        descriptionLower: lowerB,
        quantity: 0,
        unit: "",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const detailRows = buildBreakdownRows(
      source,
      subjects,
      transitionSettings(BREAKDOWN_LAYOUT.twoLine, NAME_PATTERN.withPart, 34),
    ).filter((row) => row.rowKind === "detail" || row.rowKind === "note");

    expect(detailRows.every((row) => row.descriptionUpper === "")).toBe(true);
    expect(detailRows.map((row) => row.descriptionLower)).toEqual([
      upperA,
      ...splitDescription(lowerA, 34).map((chunk) => chunk.text),
      upperB,
      ...splitDescription(lowerB, 34).map((chunk) => chunk.text),
    ]);
  });

  it("部位名だけの説明明細を再配置しても重複させない", () => {
    const items = [
      item({
        id: 303,
        masterKey: "part-only-description",
        partName: "注記",
        name: "",
        descriptionUpper: "",
        descriptionLower: "",
        quantity: 0,
        unit: "",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];
    const sourceSettings = transitionSettings(
      BREAKDOWN_LAYOUT.oneLine,
      NAME_PATTERN.withPart,
      0,
    );
    const source = buildBreakdownRows(items, subjects, sourceSettings);
    const once = relayoutBreakdownRows(source, sourceSettings);

    expect(once.find((row) => row.rowKind === "detail")?.nameLower).toBe(
      "注記",
    );
    expectTransitionsToMatchFreshBuilds(
      items,
      BREAKDOWN_LAYOUT.oneLine,
      NAME_PATTERN.withPart,
      0,
    );
  });

  it("②1段の消火器で下段だけが折り返されても数量と単位を保つ", () => {
    const items = [
      item({
        id: 304,
        masterKey: "lower-only-extinguisher",
        partName: "",
        name: "消火器",
        descriptionUpper: "",
        descriptionLower: "粉末ABC10型 / HATSUTA製 または同等品",
        quantity: 26,
        unit: "ヶ所",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 305,
        masterKey: "lower-only-extinguisher-part",
        partName: "消火器",
        name: "消火器",
        descriptionUpper: "",
        descriptionLower: "粉末ABC10型 / HATSUTA製 または同等品",
        quantity: 26,
        unit: "ヶ所",
        remarksUpper: "",
        remarksLower: "",
      }),
      item({
        id: 306,
        masterKey: "lower-only-extinguisher-following",
        partName: "",
        name: "後続明細",
        descriptionUpper: "",
        descriptionLower: "後続の短い摘要",
        quantity: 1,
        unit: "ヶ所",
        remarksUpper: "",
        remarksLower: "",
      }),
    ];

    expectTransitionsToMatchFreshBuilds(
      items,
      BREAKDOWN_LAYOUT.oneLine,
      NAME_PATTERN.withPart,
      34,
    );
  });

  it("単価・金額・取消線を保ち、2行形式では上下両方に取消線を出す", () => {
    const original = buildBreakdownRows(
      [
        item({
          descriptionUpper: "",
          descriptionLower: "",
          remarksUpper: "",
          remarksLower: "",
        }),
      ],
      subjects,
      { ...DEFAULT_BREAKDOWN_SETTINGS, layout: BREAKDOWN_LAYOUT.twoLine },
    )
      .map((row, index) => ({ ...row, id: index + 10, versionId: 42 }))
      .map((row) =>
        row.rowKind === "detail"
          ? { ...row, unitPrice: 125, amount: 1500, struck: 1 }
          : row,
      );
    const twoRow = relayoutBreakdownRows(original, {
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.asIs,
    });
    expect(twoRow[1]).toMatchObject({
      rowKind: "note",
      unitPrice: null,
      amount: null,
      struck: 1,
      id: original[1].id,
      versionId: 42,
    });
    expect(twoRow[2]).toMatchObject({
      rowKind: "detail",
      unitPrice: 125,
      amount: 1500,
      struck: 1,
      id: original[1].id,
      versionId: 42,
    });
    expect(
      relayoutBreakdownRows(twoRow, {
        layout: BREAKDOWN_LAYOUT.twoLine,
        namePattern: NAME_PATTERN.asIs,
      }),
    ).toEqual(original);
  });

  it("空行とキーのない注記を位置を変えずに通し、同じ書式への変換は冪等", () => {
    const source = buildBreakdownRows(
      [
        item({
          descriptionUpper: "",
          descriptionLower: "",
          remarksUpper: "",
          remarksLower: "",
        }),
        item({
          id: 2,
          masterKey: "k2",
          descriptionUpper: "",
          descriptionLower: "",
          remarksUpper: "",
          remarksLower: "",
        }),
      ],
      subjects,
      { ...DEFAULT_BREAKDOWN_SETTINGS, layout: BREAKDOWN_LAYOUT.oneLine },
    );
    const keylessNote = {
      ...source[1],
      rowKind: "note" as const,
      masterKey: "",
      aggregateItemId: null,
    };
    const subtotal = {
      ...source[1],
      nameLower: "小計",
      subtotal: true,
    };
    const blank = {
      ...source[1],
      rowKind: "blank" as const,
      masterKey: "",
      aggregateItemId: null,
    };
    const rows = [
      source[0],
      source[1],
      subtotal,
      keylessNote,
      blank,
      source[2],
    ];
    const settings = {
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.withPartColon,
    };
    const once = relayoutBreakdownRows(rows, settings);
    expect(once[3]).toBe(subtotal);
    expect(once[4]).toBe(keylessNote);
    expect(once[5]).toBe(blank);
    expect(relayoutBreakdownRows(once, settings)).toEqual(once);
  });

  const wrapIdempotenceItems = [
    item({
      id: 201,
      masterKey: "wrap-idempotence-201",
      partNumber: 1,
      partName: "",
      name: "消火器",
      descriptionUpper: "",
      descriptionLower: "粉末ABC10型 / HATSUTA製 または同等品",
      quantity: 26,
      unit: "ヶ所",
      remarksUpper: "",
      remarksLower: "",
    }),
    item({
      id: 202,
      masterKey: "wrap-idempotence-202",
      partNumber: 2,
      partName: "",
      name: "後続明細",
      descriptionUpper: "",
      descriptionLower: "後続の短い摘要",
      quantity: 1,
      unit: "ヶ所",
      remarksUpper: "",
      remarksLower: "",
    }),
    item({
      id: 203,
      masterKey: "wrap-idempotence-203",
      partNumber: 3,
      partName: "消火器",
      name: "消火器",
      descriptionUpper: "",
      descriptionLower: "粉末ABC10型 / HATSUTA製 または同等品",
      quantity: 26,
      unit: "ヶ所",
      remarksUpper: "",
      remarksLower: "",
    }),
    item({
      id: 204,
      masterKey: "wrap-idempotence-204",
      partNumber: 4,
      descriptionUpper: "上段摘要",
      descriptionLower: "下段摘要",
    }),
    item({
      id: 205,
      masterKey: "wrap-idempotence-205",
      partNumber: 5,
      descriptionUpper: "長い上段摘要".repeat(8),
      descriptionLower: "短い下段摘要",
    }),
  ];
  const idempotenceLayouts = [
    BREAKDOWN_LAYOUT.oneLine,
    BREAKDOWN_LAYOUT.twoLine,
    BREAKDOWN_LAYOUT.twoRow,
    BREAKDOWN_LAYOUT.excel,
  ];
  const idempotenceNamePatterns = [
    NAME_PATTERN.asIs,
    NAME_PATTERN.withPart,
    NAME_PATTERN.withPartColon,
  ];

  idempotenceLayouts.forEach((layout) =>
    idempotenceNamePatterns.forEach((namePattern) => {
      it(`摘要の折り返しを含む同じ書式の再配置が冪等 (${layout}, ${namePattern})`, () => {
        const settings = {
          ...DEFAULT_BREAKDOWN_SETTINGS,
          layout,
          namePattern,
          descriptionWidth: 34,
        };
        const built = buildBreakdownRows(
          wrapIdempotenceItems,
          subjects,
          settings,
        );
        const once = relayoutBreakdownRows(built, settings);

        expect(once).toEqual(built);
        expect(relayoutBreakdownRows(once, settings)).toEqual(once);
      });
    }),
  );
});

describe("BCS.CSV", () => {
  it("階層と行種別を出す", () => {
    const rows = buildBreakdownRows(
      [item({})],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const csv = toBcsCsv(rows, {
      projectName: "港区計画",
      workCategory: "建築主体工事",
    });
    const lines = csv.split("\r\n").filter((line) => line !== "");
    expect(lines[0]).toContain('"P"');
    expect(lines[0]).toContain("港区計画");
    expect(lines.some((line) => line.includes('"建築主体工事"'))).toBe(true);
    expect(lines.some((line) => line.includes('"コンクリート工事"'))).toBe(
      true,
    );
    expect(lines.some((line) => line.includes('"D"'))).toBe(true);
    expect(lines.some((line) => line.includes('"T"'))).toBe(true);
    lines.forEach((line) => {
      expect(line.split(",").length).toBeGreaterThanOrEqual(19);
    });
  });

  it("2段1明細を1行にまとめ、上段は名称・摘要・備考の右の欄へ出す", () => {
    const rows = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.excel,
    });
    const csv = toBcsCsv(rows, {
      projectName: "港区計画",
      workCategory: "建築主体工事",
    });
    const detail = csv.split("\r\n").filter((line) => line.includes('"D"'));
    expect(detail.length).toBe(1);
    const cells = detail[0].split(",");
    expect(cells[10]).toBe('"普通コンクリート"');
    expect(cells[11]).toBe('"呼び強度21"');
    expect(cells[12]).toBe("12.3");
    expect(cells[13]).toBe('"m3"');
    expect(cells[15]).toBe('"下段備考"');
    expect(cells[16]).toBe('"基礎"');
    expect(cells[17]).toBe('"FC21*18"');
    expect(cells[18]).toBe('"上段備考"');
  });
});

describe("エクセル掃き出し", () => {
  it("工種科目ごとにシートを分ける", () => {
    const rows = buildBreakdownRows(
      [item({}), item({ id: 2, masterKey: "k2", subjectId: 2 })],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const sheets = splitBySubject(rows);
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      "コンクリート工事",
      "型枠工事",
    ]);
    const book = toSpreadsheetSheets(sheets, DEFAULT_BREAKDOWN_SETTINGS.layout);
    expect(book.map((sheet) => sheet.name)).toEqual([
      "コンクリート工事",
      "型枠工事",
    ]);
    // .xlsx （zip）として書き出している
    const file = toSpreadsheetWorkbook(
      sheets,
      DEFAULT_BREAKDOWN_SETTINGS.layout,
    );
    expect(file.subarray(0, 2).toString("latin1")).toBe("PK");
  });

  it("書式③は2段をセル内改行で1行にまとめる", () => {
    const rows = buildBreakdownRows(
      [item({})],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const book = toSpreadsheetSheets(
      [{ name: "内訳書", rows }],
      BREAKDOWN_LAYOUT.excel,
    );
    const values = book[0].rows.flatMap((row) => row.map((cell) => cell.value));
    expect(values).toContain("基礎\n普通コンクリート");
  });

  it("書式③はソフト内は2段2行、エクセルでは1行にまとめる", () => {
    const rows = buildBreakdownRows([item({})], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.excel,
    });
    // ソフト内の表示は2段2行（上段＝部位・下段＝名称）
    expect(rows[1].nameLower).toBe("基礎");
    expect(rows[2].nameLower).toBe("普通コンクリート");
    const book = toSpreadsheetSheets(
      [{ name: "内訳書", rows }],
      BREAKDOWN_LAYOUT.excel,
    );
    const values = book[0].rows.flatMap((row) => row.map((cell) => cell.value));
    expect(values).toContain("基礎\n普通コンクリート");
    expect(values).toContain("FC21*18\n呼び強度21");
    expect(values).toContain("上段備考\n下段備考");
  });

  it("工種科目ごとに決めた明細数分の枠を空けて次の科目へ進む", () => {
    const rows = buildBreakdownRows(
      [item({}), item({ id: 2, masterKey: "k2", subjectId: 2 })],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const book = toSpreadsheetSheets(
      [{ name: "内訳書", rows }],
      BREAKDOWN_LAYOUT.twoLine,
      { detailsPerPage: 17, detailsPerPageLater: 16 },
    );
    // 1ページ目は17明細＝34行、2つ目の科目は次のページ（16明細＝32行）から
    expect(book[0].rows.length).toBe(34 + 32);
    // タイトル行は先頭だけ（2段目に文字）。先頭の列は「印」のあきで文字は出さない
    expect(book[0].rows[0][1].value).toBe("");
    expect(book[0].rows[1][0].value).toBe("");
    expect(book[0].rows[1][1].value).toBe("名称");
    expect(book[0].rows.slice(2).some((row) => row[1].value === "名称")).toBe(
      false,
    );
    // 明細の無い空欄の行にも罫線を引く。2段の書式なので上下段の間には線を入れない
    expect(book[0].rows[32].every((cell) => cell.border === "upper")).toBe(
      true,
    );
    expect(book[0].rows[33].every((cell) => cell.border === "lower")).toBe(
      true,
    );
  });

  it.each([
    ["1段", BREAKDOWN_LAYOUT.oneLine, 8, 1],
    ["2段2行", BREAKDOWN_LAYOUT.twoRow, 14, 5],
  ] as const)(
    "続けて出すと%sは科目・小計の間を詰める",
    (_name, layout, expectedRows, structuralBlankRows) => {
      const built = buildBreakdownRows(
        [
          item({
            partName: "部位A",
            name: "明細A",
            descriptionUpper: "",
            descriptionLower: "摘要A",
            remarksUpper: "",
          }),
          item({
            id: 2,
            masterKey: "k2",
            subjectId: 2,
            partName: "部位B",
            name: "明細B",
            descriptionUpper: "",
            descriptionLower: "摘要B",
            remarksUpper: "",
          }),
        ],
        subjects,
        { ...DEFAULT_BREAKDOWN_SETTINGS, layout },
      );
      const rows = withSubjectSubtotals(
        built.map((row) =>
          row.rowKind === "detail"
            ? { ...row, amount: row.subjectId === 1 ? 100 : 200 }
            : row,
        ),
      );
      const sheetData = [{ name: "内訳書", rows }];
      const page = { detailsPerPage: 1, detailsPerPageLater: 1 };
      expect(
        toSpreadsheetWorkbook(sheetData, layout, {
          ...page,
          continuous: false,
        }),
      ).toEqual(toSpreadsheetWorkbook(sheetData, layout, page));

      const sheet = toSpreadsheetSheets(sheetData, layout, {
        ...page,
        continuous: true,
      })[0];
      expect(sheet.rows).toHaveLength(expectedRows);
      expect(
        sheet.rows.filter((line) =>
          line.every((cell) => cell.value === "" || cell.value === null),
        ),
      ).toHaveLength(structuralBlankRows);

      const detailA = sheet.rows.findIndex(
        (line) =>
          line[1]?.value ===
          (layout === BREAKDOWN_LAYOUT.oneLine ? "部位A 明細A" : "明細A"),
      );
      const subtotalA = sheet.rows.findIndex(
        (line) => line[1]?.value === "小計",
      );
      const subjectB = sheet.rows.findIndex(
        (line) => line[1]?.value === "型枠工事",
      );
      const rowsPerBlock = layout === BREAKDOWN_LAYOUT.oneLine ? 1 : 2;
      expect(subtotalA).toBe(detailA + rowsPerBlock);
      expect(subjectB).toBe(subtotalA + rowsPerBlock);
      expect(sheet.rows[subjectB + rowsPerBlock]?.[1]?.value).toBe(
        layout === BREAKDOWN_LAYOUT.oneLine ? "部位B 明細B" : "明細B",
      );
      expect(sheet.rows[subjectB + rowsPerBlock * 2]?.[1]?.value).toBe("小計");
    },
  );

  it("単位は設定した表記へ置き換える（未入力ならそのまま）", () => {
    const rows = buildBreakdownRows([item({ unit: "m2" })], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      unitReplacements: [
        { from: "m2", to: "㎡" },
        { from: "m3", to: "" },
      ],
    });
    expect(rows.find((row) => row.rowKind === "detail")?.unit).toBe("㎡");
    const asIs = buildBreakdownRows([item({ unit: "m3" })], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      unitReplacements: [{ from: "m3", to: "" }],
    });
    expect(asIs.find((row) => row.rowKind === "detail")?.unit).toBe("m3");
  });
});

describe("回どうしの比較", () => {
  it("違う項目と片方だけの行を見つける", () => {
    const left = buildBreakdownRows(
      [item({})],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const right = buildBreakdownRows(
      [item({ quantity: 20, remarksLower: "変更" })],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const diffs = compareBreakdown(left, right.slice(0, 2));
    expect(diffs[1].changed).toContain("quantity");
    expect(diffs[1].changed).toContain("remarks");
    expect(diffs[2].onlyLeft).toBe(true);
  });

  it("保存時の書式が違っても現在の2段2行書式で差分なく比較する", () => {
    const source = item({
      id: 11,
      masterKey: "cross-format",
      partName: "壁",
      name: "コンクリートブロック",
      descriptionUpper: "上段摘要",
      descriptionLower: "下段摘要",
      remarksUpper: "上段備考",
      remarksLower: "下段備考",
    });
    const previousRows = buildBreakdownRows([source], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoLine,
      namePattern: NAME_PATTERN.withPart,
    });
    const currentRows = buildBreakdownRows([source], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.withPart,
    });
    const settings = {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoRow,
      namePattern: NAME_PATTERN.withPart,
    };
    const leftRows = relayoutBreakdownRows(previousRows, settings);
    const rightRows = relayoutBreakdownRows(currentRows, settings);
    const leftBlocks = toCompareBlocks(leftRows, settings.layout);
    const rightBlocks = toCompareBlocks(rightRows, settings.layout);

    expect(leftBlocks.map((block) => block.span)).toEqual([1, 2]);
    expect(rightBlocks.map((block) => block.span)).toEqual([1, 2]);
    expect(
      compareBlocksBySubject(leftBlocks, rightBlocks).every(
        (diff) =>
          !diff.onlyLeft &&
          !diff.onlyRight &&
          diff.changed.length === 0 &&
          diff.changedHalves.length === 0,
      ),
    ).toBe(true);
  });

  it("行を上下に動かせる", () => {
    expect(moveRow([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveRow([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });

  it("金額が入った科目の終わりに小計行を足す", () => {
    const built = buildBreakdownRows(
      [
        item({}),
        item({ id: 2, masterKey: "k2" }),
        item({ id: 3, masterKey: "k3", subjectId: 2 }),
      ],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const rows = built.map((row) => {
      // k1は金額を直接入力、k2は数量×単価で出る（どちらも小計に足す）
      if (row.rowKind === "detail" && row.masterKey === "k1")
        return { ...row, amount: 100 };
      if (row.rowKind === "detail" && row.masterKey === "k2")
        return { ...row, quantity: 2, unitPrice: 25 };
      return row;
    });
    const next = withSubjectSubtotals(rows);
    const subtotals = next.filter((row) => row.nameLower === "小計");
    // 科目Aだけ小計150（科目Bは金額が無いので出さない）
    expect(subtotals).toHaveLength(1);
    expect(subtotals[0].amount).toBe(150);
    // 小計は科目Aの明細の直後・科目Bの見出しの直前に入る
    const headB = next.findIndex(
      (row) => row.rowKind === "subject" && row.subjectId === 2,
    );
    expect(next.indexOf(subtotals[0])).toBe(headB - 1);
  });

  it("エクセルでは小計を科目が終わるページの最後の行に出す", () => {
    const built = buildBreakdownRows(
      [item({}), item({ id: 2, masterKey: "k2", subjectId: 2 })],
      subjects,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const rows = withSubjectSubtotals(
      built.map((row) =>
        row.rowKind === "detail" && row.masterKey === "k1"
          ? { ...row, amount: 100 }
          : row,
      ),
    );
    const book = toSpreadsheetSheets(
      [{ name: "内訳書", rows }],
      BREAKDOWN_LAYOUT.twoLine,
      { detailsPerPage: 17, detailsPerPageLater: 16 },
    );
    // 1ページ目の最後の行（タイトル2行＋明細32行＝34行）に小計が来る
    expect(book[0].rows[33][1].value).toBe("小計");
    expect(book[0].rows[33][6].value).toBe(100);
    // 明細の直後は小計ではなく空欄（小計は明細のすぐ下には出ない）
    expect(book[0].rows.some((row) => row[1].value === "小計")).toBe(true);
    expect(book[0].rows[6][1].value).not.toBe("小計");
  });

  it("工種科目どうしで並びを合わせる（片方に無い科目は空欄。並びは多いほうが基準）", () => {
    const more = [
      { id: 1, name: "A", displayOrder: 1 },
      { id: 2, name: "B", displayOrder: 2 },
      { id: 3, name: "C", displayOrder: 3 },
    ];
    // 左（新しい回）：A・B。右（前の回）：A・C
    const leftRows = buildBreakdownRows(
      [
        item({}),
        item({ id: 2, masterKey: "k2", subjectId: 2 }),
        item({ id: 3, masterKey: "k3", subjectId: 2 }),
      ],
      more,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const rightRows = buildBreakdownRows(
      [item({}), item({ id: 4, masterKey: "k4", subjectId: 3 })],
      more,
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const leftBlocks = toCompareBlocks(leftRows, BREAKDOWN_LAYOUT.twoLine);
    const rightBlocks = toCompareBlocks(rightRows, BREAKDOWN_LAYOUT.twoLine);
    const diffs = compareBlocksBySubject(leftBlocks, rightBlocks);
    const heads = diffs.filter(
      (diff) =>
        (diff.leftIndex !== null && leftBlocks[diff.leftIndex].heading) ||
        (diff.rightIndex !== null && rightBlocks[diff.rightIndex].heading),
    );
    // 科目の見出しは同じ科目どうしで並ぶ。A・C（右だけ）→ B（左だけ）の順
    // （左のほうがかたまりが多いので左の並びが基準。Cは前の回でAの直後だったのでその位置）
    expect(heads.map((diff) => diff.left?.nameLower ?? "")).toEqual([
      "A",
      "",
      "B",
    ]);
    expect(heads.map((diff) => diff.right?.nameLower ?? "")).toEqual([
      "A",
      "C",
      "",
    ]);
    // Bの明細は左だけ・Cの明細は右だけになる（並びを追いかけてずれない）
    expect(diffs.some((diff) => diff.onlyLeft)).toBe(true);
    expect(diffs.some((diff) => diff.onlyRight)).toBe(true);
  });
});

describe("部屋別・部位別のまとめからの内訳書", () => {
  it("まとめの名前を見出しにし、明細はそのまとめの中に並ぶ", () => {
    const rows = buildGroupedBreakdownRows(
      [
        {
          name: "居室",
          items: [item({}), item({ id: 2, masterKey: "k2", quantity: 4 })],
        },
        { name: "玄関", items: [item({ id: 3, masterKey: "k3" })] },
      ],
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    const heads = rows.filter((row) => row.rowKind === "subject");
    expect(heads.map((row) => row.subjectName)).toEqual([
      "＜居室＞",
      "＜玄関＞",
    ]);
    // 見出しの下にそのまとめの明細が並ぶ（科目IDは明細のまま残る）
    expect(rows[1].nameLower).toBe("普通コンクリート");
    expect(rows[1].subjectId).toBe(1);
    expect(rows.filter((row) => row.rowKind === "detail")).toHaveLength(3);
  });

  it("まとめの見出しごとに小計が出る", () => {
    const rows = buildGroupedBreakdownRows(
      [
        { name: "居室", items: [item({})] },
        {
          name: "玄関",
          items: [item({ id: 3, masterKey: "k3", quantity: 2 })],
        },
      ],
      DEFAULT_BREAKDOWN_SETTINGS,
    );
    // 単価は内訳書で入れるので、行へ直接入れて小計を試す
    rows.forEach((row) => {
      if (row.rowKind === "detail") row.unitPrice = 100;
    });
    const subs = withSubjectSubtotals(rows).filter(
      (row) => row.subtotal === true,
    );
    // 12.3×100=1230、2×100=200
    expect(subs.map((row) => row.amount)).toEqual([1230, 200]);
  });
});

describe("部位名に先頭の空白がある明細の再配置", () => {
  const source = [
    item({
      id: 1,
      masterKey: "2f-floor",
      partName: " 2F床",
      name: "打増コンクリート",
    }),
    item({
      id: 2,
      masterKey: "10f-floor",
      partName: "10F床",
      name: "打増コンクリート",
    }),
  ];
  const cases = [
    { namePattern: NAME_PATTERN.withPart, separator: " " },
    { namePattern: NAME_PATTERN.withPartColon, separator: ":" },
    { namePattern: NAME_PATTERN.withPartFullColon, separator: "：" },
    { namePattern: NAME_PATTERN.asIs, separator: " " },
  ];

  it("3回再配置しても部位名を重ねず、10F床の名称も保つ", () => {
    cases.forEach(({ namePattern, separator }) => {
      const settings = {
        ...DEFAULT_BREAKDOWN_SETTINGS,
        layout: BREAKDOWN_LAYOUT.oneLine,
        namePattern,
      };
      let rows = buildBreakdownRows(source, subjects, settings);
      for (let iteration = 0; iteration < 3; iteration += 1) {
        rows = relayoutBreakdownRows(rows, settings);
        expect(
          rows
            .filter((row) => row.rowKind === "detail")
            .map((row) => row.nameLower),
        ).toEqual([
          `2F床${separator}打増コンクリート`,
          `10F床${separator}打増コンクリート`,
        ]);
      }
    });
  });

  it("保存済みの重複した部位名を再配置時に修復する", () => {
    const savedRows = buildBreakdownRows([source[0]], subjects, {
      ...DEFAULT_BREAKDOWN_SETTINGS,
      layout: BREAKDOWN_LAYOUT.twoLine,
      namePattern: NAME_PATTERN.withPart,
    }).map((row) =>
      row.rowKind === "detail"
        ? { ...row, nameLower: "2F床 2F床 2F床 打増コンクリート" }
        : row,
    );
    const rows = relayoutBreakdownRows(savedRows, {
      layout: BREAKDOWN_LAYOUT.oneLine,
      namePattern: NAME_PATTERN.withPart,
    });

    expect(rows.find((row) => row.rowKind === "detail")?.nameLower).toBe(
      "2F床 打増コンクリート",
    );
  });
});
