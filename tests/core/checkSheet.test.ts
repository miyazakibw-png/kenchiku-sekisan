import { describe, expect, it } from "vitest";
import {
  aggregationPartIdOf,
  buildCheckSheet,
  describePartMap,
  parseNumberRanges,
  toCheckSheetDataTsv,
  toCheckSheetTsv,
  type CheckSheetSourceItem,
} from "../../src/core/aggregate/checkSheet";
import { toHalfWidth } from "../../src/core/breakdown/breakdown";

const PARTS = [
  { id: 1, name: "床" },
  { id: 2, name: "巾木" },
  { id: 3, name: "壁" },
  { id: 6, name: "天井" },
];

function item(source: Partial<CheckSheetSourceItem>): CheckSheetSourceItem {
  return {
    part1: "1階",
    part2: "事務室",
    materialCategory: "仕上",
    partNumber: 10,
    partName: "床",
    name: "ビニル床シート",
    quantity: 10,
    ...source,
  };
}

describe("チェック表", () => {
  it("部位番号の10の位から管理用部位を決める", () => {
    expect(aggregationPartIdOf(10)).toBe(1);
    expect(aggregationPartIdOf(23)).toBe(2);
    expect(aggregationPartIdOf(205)).toBe(20);
    expect(aggregationPartIdOf(null)).toBe(null);
    expect(aggregationPartIdOf(5)).toBe(null);
  });

  it("部位Ⅰ・部位Ⅱ・管理用部位・名称で数量を合算する", () => {
    const sheet = buildCheckSheet(
      [
        item({}),
        item({ quantity: 5 }),
        item({
          partNumber: 20,
          partName: "巾木",
          name: "ソフト巾木",
          quantity: 12.5,
        }),
        item({
          part2: "会議室",
          partNumber: 30,
          partName: "壁",
          name: "ＥＰ塗装",
        }),
      ],
      PARTS,
      "仕上",
    );
    expect(sheet.parts.map((part) => part.name)).toEqual(["床", "巾木", "壁"]);
    expect(sheet.blocks).toHaveLength(2);
    expect(sheet.blocks[0].columns[0]).toEqual([
      { name: "ビニル床シート", quantity: 15 },
    ]);
    expect(sheet.blocks[0].columns[1]).toEqual([
      { name: "ソフト巾木", quantity: 12.5 },
    ]);
    expect(sheet.blocks[0].columns[2]).toEqual([]);
    expect(sheet.blocks[1].part2).toBe("会議室");
  });

  it("材種区分が違う明細は含めない", () => {
    const sheet = buildCheckSheet(
      [item({ materialCategory: "軸組" })],
      PARTS,
      "仕上",
    );
    expect(sheet.blocks).toHaveLength(0);
  });

  it("部位番号が無い明細は部位名から管理用部位を探す", () => {
    const sheet = buildCheckSheet(
      [item({ partNumber: null, partName: "室名天井", name: "岩綿吸音板" })],
      PARTS,
      "仕上",
    );
    expect(sheet.parts.map((part) => part.name)).toEqual(["天井"]);
  });

  it("計上する部位番号の並びを読む", () => {
    expect([...(parseNumberRanges("10-12") ?? [])]).toEqual([10, 11, 12]);
    expect([...(parseNumberRanges("10,12-13") ?? [])]).toEqual([10, 12, 13]);
    expect(parseNumberRanges("")).toBe(null);
  });

  it("設定した部位番号のとおりに列へ入れる", () => {
    const sheet = buildCheckSheet(
      [item({ partNumber: 32, partName: "フカシ壁", name: "ＥＰ塗装" })],
      PARTS,
      "仕上",
      { "1": "10-19,32" },
    );
    // 32番は本来「壁」の列だが、設定で「床」の列に計上する
    expect(sheet.parts.map((part) => part.name)).toEqual(["床"]);
    expect(sheet.blocks[0].columns[0]).toEqual([
      { name: "ＥＰ塗装", quantity: 10 },
    ]);
  });

  it("✔を付けた列だけ出し、明細が無い列も空欄で出す", () => {
    const sheet = buildCheckSheet([item({})], PARTS, "仕上", {}, [1, 6]);
    expect(sheet.parts.map((part) => part.name)).toEqual(["床", "天井"]);
    expect(sheet.blocks[0].columns[0]).toEqual([
      { name: "ビニル床シート", quantity: 10 },
    ]);
    expect(sheet.blocks[0].columns[1]).toEqual([]);
    // Excelへのコピーも✔を付けた列だけ
    const header = toCheckSheetTsv(sheet).split("\n")[0].split("\t");
    expect(header).toEqual([
      "部位",
      "",
      "",
      "床",
      "",
      "",
      "",
      "天井",
      "",
      "",
      "",
    ]);
  });

  it("計上される仕組みを一覧にする（設定が無ければもとの決まり）", () => {
    const rules = describePartMap(PARTS, { "1": "10-19,32" });
    expect(rules[0]).toEqual({
      id: 1,
      name: "床",
      numbers: "10-19,32",
      custom: true,
    });
    expect(rules[1]).toEqual({
      id: 2,
      name: "巾木",
      numbers: "20-29",
      custom: false,
    });
  });

  it("Excel貼り付け用に余白の列と空行を残す", () => {
    const sheet = buildCheckSheet(
      [
        item({}),
        item({
          part2: "会議室",
          partNumber: 60,
          partName: "天井",
          name: "化粧石膏",
        }),
      ],
      PARTS,
      "仕上",
    );
    const lines = toCheckSheetTsv(sheet).split("\n");
    expect(lines[0].split("\t")).toEqual([
      "部位",
      "",
      "",
      "床",
      "",
      "",
      "",
      "天井",
      "",
      "",
      "",
    ]);
    expect(lines[1].split("\t")).toEqual([
      "部位Ⅰ",
      "部位Ⅱ",
      "",
      "名称",
      "",
      "数量",
      "",
      "名称",
      "",
      "数量",
      "",
    ]);
    expect(lines[2].split("\t")).toEqual([
      "",
      "",
      "",
      "<1階>",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ]);
    expect(lines[3].split("\t")).toEqual([
      "1階",
      "事務室",
      "",
      toHalfWidth("ビニル床シート"),
      "",
      "10.00",
      "",
      "",
      "",
      "",
      "",
    ]);
    expect(lines[4]).toBe("");
    expect(lines[5].split("\t")[7]).toBe("化粧石膏");
  });

  it("Excelへコピーする文字も画面と同じ半角表記にする", () => {
    const partName = "床　ＶＰ";
    const part1 = "ＡＢ";
    const part2 = "会議室　ＡＢ";
    const name = "ビニルクロス　ＶＰ";
    const sheet = buildCheckSheet(
      [item({ part1, part2, partNumber: 10, partName: "床", name })],
      [{ id: 1, name: partName }],
      "仕上",
    );
    const lines = toCheckSheetTsv(sheet).split("\n");

    expect(lines[0].split("\t")[0]).toBe("部位");
    expect(lines[0].split("\t")[3]).toBe(toHalfWidth(partName));
    expect(lines[1].split("\t").slice(0, 2)).toEqual(["部位Ⅰ", "部位Ⅱ"]);
    expect(lines[2].split("\t")[3]).toBe(`<${toHalfWidth(part1)}>`);
    expect(lines[3].split("\t").slice(0, 4)).toEqual([
      toHalfWidth(part1),
      toHalfWidth(part2),
      "",
      toHalfWidth(name),
    ]);
  });

  it("部位Ⅰが変わるかたまりの前に見出し行を入れる", () => {
    const sheet = buildCheckSheet(
      [
        item({
          part1: "共用内部",
          part2: "廊下",
          partNumber: 10,
          name: "共用明細",
        }),
        item({
          part1: "専有内部",
          part2: "住戸",
          partNumber: 10,
          name: "専有明細",
        }),
      ],
      [{ id: 1, name: "床" }],
      "仕上",
    );
    const lines = toCheckSheetTsv(sheet).split("\n");

    expect(lines).toEqual([
      "部位\t\t\t床\t\t\t",
      "部位Ⅰ\t部位Ⅱ\t\t名称\t\t数量\t",
      "\t\t\t<共用内部>\t\t\t",
      "共用内部\t廊下\t\t共用明細\t\t10.00\t",
      "\t\t\t<専有内部>\t\t\t",
      "専有内部\t住戸\t\t専有明細\t\t10.00\t",
    ]);
    expect(lines[2].split("\t")).toHaveLength(7);
    expect(lines[4].split("\t")).toHaveLength(7);
  });

  it("データ部だけのTSVは見出し行と左3列を含めない", () => {
    const sheet = buildCheckSheet(
      [item({ part1: "共用内部", part2: "廊下", partNumber: 10 })],
      [{ id: 1, name: "床" }],
      "仕上",
    );
    const lines = toCheckSheetDataTsv(sheet).split("\n");

    expect(lines[0].split("\t")).toEqual(["<共用内部>", "", "", ""]);
    expect(lines[1].split("\t")[0]).toBe(toHalfWidth("ビニル床シート"));
    expect(lines[1].split("\t")[2]).toBe("10.00");
  });

  it("データ部だけのTSVでも同じ部位Ⅰの空行と部位Ⅰ変更時の見出しを保つ", () => {
    const sheet = buildCheckSheet(
      [
        item({ part1: "共用内部", part2: "廊下", partNumber: 10 }),
        item({ part1: "共用内部", part2: "階段", partNumber: 10 }),
        item({ part1: "専有内部", part2: "住戸", partNumber: 10 }),
      ],
      [{ id: 1, name: "床" }],
      "仕上",
    );
    const lines = toCheckSheetDataTsv(sheet).split("\n");

    expect(lines[0].split("\t")[0]).toBe("<共用内部>");
    expect(lines[2]).toBe("");
    expect(lines[4].split("\t")[0]).toBe("<専有内部>");
  });

  it("データ部だけのTSVは通常TSVから見出しと左3列を除いたもの", () => {
    const sheet = buildCheckSheet(
      [
        item({
          part1: "共用内部",
          part2: "廊下",
          partNumber: 10,
          name: "床仕上",
        }),
        item({
          part1: "共用内部",
          part2: "廊下",
          partNumber: 30,
          partName: "壁",
          name: "壁仕上",
          quantity: 2,
        }),
        item({
          part1: "共用内部",
          part2: "階段",
          partNumber: 10,
          name: "階段床",
        }),
        item({
          part1: "専有内部",
          part2: "住戸",
          partNumber: 30,
          partName: "壁",
          name: "住戸壁",
        }),
      ],
      [
        { id: 1, name: "床" },
        { id: 3, name: "壁" },
      ],
      "仕上",
    );
    const lines = toCheckSheetTsv(sheet)
      .split("\n")
      .slice(2)
      .map((line) => (line === "" ? "" : line.split("\t").slice(3).join("\t")));

    expect(toCheckSheetDataTsv(sheet).split("\n")).toEqual(lines);
  });

  it("データ部だけのTSVは明細のかたまりが無ければ空", () => {
    const sheet = buildCheckSheet([], PARTS, "仕上");

    expect(toCheckSheetDataTsv(sheet)).toBe("");
  });

  it("部位Ⅰが同じで部位Ⅱだけ違うかたまりの間は空行を入れる", () => {
    const sheet = buildCheckSheet(
      [
        item({ part1: "共用内部", part2: "廊下", partNumber: 10 }),
        item({ part1: "共用内部", part2: "階段", partNumber: 10 }),
      ],
      [{ id: 1, name: "床" }],
      "仕上",
    );
    const lines = toCheckSheetTsv(sheet).split("\n");

    expect(lines[2].split("\t")).toEqual([
      "",
      "",
      "",
      "<共用内部>",
      "",
      "",
      "",
    ]);
    expect(lines[3].split("\t").slice(0, 3)).toEqual(["共用内部", "廊下", ""]);
    expect(lines[4]).toBe("");
    expect(lines[5].split("\t").slice(0, 3)).toEqual(["共用内部", "階段", ""]);
  });

  it("部位Ⅰが空のかたまりには見出し行を入れない", () => {
    const sheet = buildCheckSheet(
      [item({ part1: "", part2: "廊下", partNumber: 10 })],
      [{ id: 1, name: "床" }],
      "仕上",
    );
    const lines = toCheckSheetTsv(sheet).split("\n");

    expect(lines).toHaveLength(3);
    expect(lines[2].split("\t").slice(0, 3)).toEqual(["", "廊下", ""]);
  });

  it("管理用部位の列が無くても見出しを3列目の後ろに出す", () => {
    const sheet = buildCheckSheet(
      [item({ part1: "共用内部", part2: "廊下", partNumber: 10 })],
      [{ id: 1, name: "床" }],
      "仕上",
      {},
      [],
    );
    const lines = toCheckSheetTsv(sheet).split("\n");

    expect(sheet.parts).toEqual([]);
    expect(lines[2].split("\t")).toEqual(["", "", "", "<共用内部>"]);
    expect(lines[3].split("\t")).toEqual(["共用内部", "廊下", ""]);
  });
});
