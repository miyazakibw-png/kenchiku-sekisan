import { describe, expect, it } from "vitest";
import {
  addSetDetailRow,
  addSetLineRow,
  addSetRow,
  bannerTabs,
  canMoveRowAcross,
  moveDetailAcrossSets,
  moveDetailTo,
  moveSetDetail,
  noteNumbersFrom,
  removeSetDetail,
  calcDetail,
  calcLine,
  calcSet,
  commentSet,
  detachBanners,
  displayQuantity,
  duplicatedBSymbols,
  evaluateCalcSheet,
  filterRangeRows,
  insertSetBefore,
  isCommentSet,
  keepRowPart,
  mergeWithPreviousSet,
  nextBSymbol,
  normalizeSets,
  openSetDetail,
  padLines,
  partOfSet,
  quantityByPart,
  withUniqueIds,
  removeSet,
  removeSetLine,
  removeSheetRow,
  removeSheetRows,
  resolveDescriptionMark,
  resolveDescriptionMarks,
  splitSetAt,
  syncLines,
  tabInsertIndex,
  setRowCount,
  trimEmptySets,
  type CalcSet,
} from "../../src/core/room/calcSheet";

function sheet(lines: string[][], partName = "床"): CalcSet {
  const set = calcSet(1);
  set.partName = partName;
  set.lines = lines.map(([a, b = ""]) =>
    calcLine({ formulaA: a, formulaB: b }),
  );
  return set;
}

describe("下段セット明細計算表", () => {
  it("※行が無ければタブを作らない", () => {
    expect(bannerTabs([calcSet(1), calcSet(2)])).toEqual([]);
  });

  it("最初の※行の前と各※行の後続セットを順番にまとめる", () => {
    const before = { ...calcSet(1), id: "before" };
    const firstBanner = {
      ...commentSet("  床仕上  ", "#fef9c3"),
      id: "banner-1",
    };
    const firstSet = { ...calcSet(1), id: "first-set" };
    const secondSet = { ...calcSet(1), id: "second-set" };
    const secondBanner = {
      ...commentSet("壁仕上", "#dbeafe"),
      id: "banner-2",
    };
    const lastSet = { ...calcSet(1), id: "last-set" };

    expect(
      bannerTabs([
        before,
        firstBanner,
        firstSet,
        secondSet,
        secondBanner,
        lastSet,
      ]),
    ).toEqual([
      {
        key: "__before",
        label: "※行の前",
        color: null,
        setIds: ["before"],
      },
      {
        key: "banner-1",
        label: "床仕上",
        color: "#fef9c3",
        setIds: ["banner-1", "first-set", "second-set"],
      },
      {
        key: "banner-2",
        label: "壁仕上",
        color: "#dbeafe",
        setIds: ["banner-2", "last-set"],
      },
    ]);
  });

  it("連続する※行も空のグループとして出し、空の文字は※にする", () => {
    const firstBanner = {
      ...commentSet("   ", "#fef9c3"),
      id: "banner-1",
    };
    const secondBanner = {
      ...commentSet("次", "#dbeafe"),
      id: "banner-2",
    };

    expect(bannerTabs([firstBanner, secondBanner])).toEqual([
      {
        key: "banner-1",
        label: "※",
        color: "#fef9c3",
        setIds: ["banner-1"],
      },
      {
        key: "banner-2",
        label: "次",
        color: "#dbeafe",
        setIds: ["banner-2"],
      },
    ]);
  });

  it("タブの最後のセットの直後へ挿入する位置を返す", () => {
    const before = { ...calcSet(1), id: "before" };
    const firstBanner = { ...commentSet("最初"), id: "banner-1" };
    const firstSet = { ...calcSet(1), id: "first-set" };
    const emptyBanner = { ...commentSet("空"), id: "empty-banner" };
    const lastBanner = { ...commentSet("最後"), id: "last-banner" };
    const lastSet = { ...calcSet(1), id: "last-set" };
    const sets = [
      before,
      firstBanner,
      firstSet,
      emptyBanner,
      lastBanner,
      lastSet,
    ];

    expect(tabInsertIndex(sets, ["banner-1", "first-set"])).toBe(3);
    expect(tabInsertIndex(sets, ["last-banner", "last-set"])).toBe(sets.length);
    expect(tabInsertIndex(sets, ["before"])).toBe(1);
    expect(tabInsertIndex(sets, ["empty-banner"])).toBe(4);
    expect(tabInsertIndex(sets, ["unknown"])).toBe(sets.length);
  });

  it("範囲を表示中のセットに絞り、タブ表示中だけ※行を除外する", () => {
    const banner = { ...commentSet("見出し"), id: "banner" };
    const visibleSet = { ...calcSet(1), id: "visible" };
    const hiddenBanner = { ...commentSet("隠れた見出し"), id: "hidden-banner" };
    const hiddenSet = { ...calcSet(1), id: "hidden" };
    const sets = [banner, visibleSet, hiddenBanner, hiddenSet];
    const rows = sets.map((set) => ({ setId: set.id, index: 0 }));

    expect(filterRangeRows(rows, sets, ["banner", "visible"], false)).toEqual(
      rows.slice(0, 2),
    );
    expect(filterRangeRows(rows, sets, ["banner", "visible"], true)).toEqual([
      rows[1],
    ]);
    expect(filterRangeRows(rows, sets, null, true)).toBe(rows);
  });

  it("小数点以下2桁で表示し、2桁で0になる場合は数字が出る桁まで伸ばす", () => {
    expect(displayQuantity(9.985)).toBe("9.99");
    expect(displayQuantity(9.994)).toBe("9.99");
    expect(displayQuantity(0.00035)).toBe("0.0004");
    expect(displayQuantity(0)).toBe("0.00");
  });

  it("説明行にする際、空の番号だけを直前の明細から引き継ぐ", () => {
    const prev = calcDetail({
      subjectId: 12,
      partNumber: 34,
      detailNumber: 101,
      partName: "床",
      materialCategory: "仕上",
    });
    expect(noteNumbersFrom(prev, calcDetail({ detailNumber: null }))).toEqual({
      subjectId: 12,
      partNumber: 34,
      detailNumber: 101.01,
    });
    expect(
      noteNumbersFrom(
        calcDetail({ subjectId: 5, partNumber: 6, detailNumber: 101.01 }),
        calcDetail({ subjectId: 7, partNumber: 8, detailNumber: 9 }),
      ),
    ).toEqual({});
    expect(
      noteNumbersFrom(
        calcDetail({
          subjectId: null,
          partNumber: null,
          detailNumber: null,
        }),
        calcDetail(),
      ),
    ).toEqual({});
    expect(
      noteNumbersFrom(calcDetail({ detailNumber: 101.01 }), calcDetail())
        .detailNumber,
    ).toBe(101.02);
    expect(noteNumbersFrom(undefined, calcDetail())).toEqual({});
  });

  it("A・B両方あれば A×B、Aだけなら A のみ計算する", () => {
    const set = sheet([
      ["2.5*4", "2"],
      ["1.2+0.8", ""],
    ]);
    const result = evaluateCalcSheet([set], {});
    expect(result.lines.get(set.lines[0].id)?.text).toBe("20.00");
    expect(result.lines.get(set.lines[1].id)?.text).toBe("2.00");
    expect(result.lines.get(set.lines[1].id)?.totalText).toBe("22.00");
  });

  it("Bだけの入力は計算しない", () => {
    const set = sheet([["", "3"]]);
    const result = evaluateCalcSheet([set], {});
    expect(result.lines.get(set.lines[0].id)?.value).toBeNull();
    expect(result.errors).toHaveLength(0);
  });

  it("累計は表示されている数字を合計する", () => {
    const set = sheet([
      ["0.005", ""],
      ["0.005", ""],
    ]);
    const result = evaluateCalcSheet([set], {});
    expect(result.lines.get(set.lines[0].id)?.totalText).toBe("0.01");
    expect(result.lines.get(set.lines[1].id)?.totalText).toBe("0.02");
  });

  it("上段の記号と建具記号を使える", () => {
    const set = sheet([["WA-<AW1>", ""]]);
    const result = evaluateCalcSheet([set], { WA: 34.2, "<AW1>": 3.6 });
    expect(result.lines.get(set.lines[0].id)?.text).toBe("30.60");
  });

  it("部位に合わせた数値を建具記号に使える（補強＝軸組横補強）", () => {
    const wall = sheet([["<AW1>", ""]], "壁");
    const brace = sheet([["<AW1>", ""]], "補強");
    const variables = { "<AW1>": 3.6, "<AW1:RF>": 5.4 };
    const result = evaluateCalcSheet([wall, brace], variables, (set) =>
      set.partName === "補強" ? { "<AW1>": variables["<AW1:RF>"] } : {},
    );
    expect(result.lines.get(wall.lines[0].id)?.text).toBe("3.60");
    expect(result.lines.get(brace.lines[0].id)?.text).toBe("5.40");
  });

  it("表に無い記号は0として計算し、誤った式は理由を返す", () => {
    const set = sheet([
      ["XX*2", ""],
      ["1*", ""],
      ["SL1+2", ""],
    ]);
    const result = evaluateCalcSheet([set], {});
    expect(result.lines.get(set.lines[0].id)?.error).toBe("");
    expect(result.lines.get(set.lines[0].id)?.text).toBe("0.00");
    expect(result.lines.get(set.lines[1].id)?.error).toBe(
      "計算式が正しくありません",
    );
    expect(result.lines.get(set.lines[2].id)?.text).toBe("2.00");
    expect(result.errors).toHaveLength(1);
  });

  it("B記号は他のセットの累計として使える", () => {
    const first = sheet([["2*3", ""]]);
    first.lines[0].bSymbol = "B1";
    const second = sheet([["B1*2", ""]], "壁");
    const result = evaluateCalcSheet([second, first], {});
    expect(result.lines.get(second.lines[0].id)?.text).toBe("12.00");
    expect(nextBSymbol([first, second])).toBe("B2");
  });

  it("重複したB記号を持つ行と参照する行にエラーを出し、後の累計を使う", () => {
    const first = sheet([["2", ""]]);
    first.lines[0].bSymbol = "B1";
    const later = sheet([["3", ""]], "壁");
    later.lines[0].bSymbol = "b1";
    const reference = sheet([["B1*2", ""]], "天井");

    const result = evaluateCalcSheet([first, later, reference], {});
    const message = "記号 B1 が2つあります";

    expect(duplicatedBSymbols([first, later, reference])).toEqual(
      new Set(["B1"]),
    );
    expect(result.lines.get(first.lines[0].id)?.error).toBe(message);
    expect(result.lines.get(later.lines[0].id)?.error).toBe(message);
    expect(result.lines.get(reference.lines[0].id)?.error).toBe(message);
    expect(result.lines.get(reference.lines[0].id)?.text).toBe("6.00");
    expect(result.errors.map((error) => error.message)).toEqual([
      message,
      message,
      message,
    ]);
  });

  it("記号が重複していない場合はエラーにしない", () => {
    const first = sheet([["2", ""]]);
    first.lines[0].bSymbol = "B1";
    const reference = sheet([["B1*2", ""]], "壁");

    const result = evaluateCalcSheet([first, reference], {});

    expect(duplicatedBSymbols([first, reference])).toEqual(new Set());
    expect(result.errors).toHaveLength(0);
    expect(result.lines.get(reference.lines[0].id)?.text).toBe("4.00");
  });

  it("重複記号があっても計算式の構文エラーを保つ", () => {
    const invalid = sheet([["1*", ""]]);
    invalid.lines[0].bSymbol = "B1";
    const duplicate = sheet([["2", ""]], "壁");
    duplicate.lines[0].bSymbol = "B1";

    const result = evaluateCalcSheet([invalid, duplicate], {});

    expect(result.lines.get(invalid.lines[0].id)?.error).toBe(
      "計算式が正しくありません",
    );
    expect(result.lines.get(duplicate.lines[0].id)?.error).toBe(
      "記号 B1 が2つあります",
    );
  });

  it("B記号が循環している場合はエラーにする", () => {
    const first = sheet([["B2", ""]]);
    first.lines[0].bSymbol = "B1";
    const second = sheet([["B1", ""]], "壁");
    second.lines[0].bSymbol = "B2";
    const result = evaluateCalcSheet([first, second], {});
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("部位・材種区分ごとに数量を集計する（チェック表用）", () => {
    const set = sheet([["2*3", ""]]);
    set.details[0].name = "ビニル床シート";
    set.details[0].materialCategory = "仕上";
    const result = evaluateCalcSheet([set], {});
    expect(quantityByPart([set], result)).toEqual([
      { partName: "床", materialCategory: "仕上", quantity: 6 },
    ]);
  });

  it("明細1件は1行で表示する（計算式が多ければその行数に合わせる）", () => {
    const set = calcSet(2);
    expect(set.details).toHaveLength(2);
    expect(setRowCount(set)).toBe(2);
    set.lines = [...set.lines, calcLine(), calcLine()];
    expect(setRowCount(set)).toBe(4);
  });

  it("明細を増やすと計算式行も明細1件＝1行に足りるまで足す", () => {
    const set = calcSet(2);
    set.details = [...set.details, calcDetail()];
    const lines = padLines(set.details, set.lines);
    expect(lines).toHaveLength(3);
    expect(setRowCount({ ...set, lines })).toBe(3);
  });

  it("明細を減らすと末尾の空いた計算式行は詰める（入力済みは残す）", () => {
    const set = calcSet(3);
    set.details = [set.details[0]];
    expect(syncLines(set.details, set.lines)).toHaveLength(1);
    const kept = [...set.lines];
    kept[2] = calcLine({ formulaA: "1+1" });
    expect(syncLines(set.details, kept)).toHaveLength(3);
  });

  it("空の明細行・空のセットもそのまま残す（下の余白に使う）", () => {
    const empty = calcSet(2);
    const used = calcSet(2);
    used.partName = "床";
    used.details[0] = calcDetail({ name: "ビニル床タイル" });
    const trimmed = trimEmptySets([empty, used]);
    expect(trimmed).toHaveLength(2);
    expect(trimmed[1].details).toHaveLength(2);
    expect(trimmed[1].lines).toHaveLength(2);
  });

  it("計算式だけ入っている明細は残す", () => {
    const set = calcSet(2);
    set.lines[1] = calcLine({ formulaA: "2*3" });
    const trimmed = trimEmptySets([set]);
    expect(trimmed).toHaveLength(1);
    expect(trimmed[0].details).toHaveLength(2);
  });

  it("コメント行は明細を持たない独立した1行で、連続しても消さない", () => {
    const first = commentSet("", "#dcfce7");
    const second = commentSet("1階", "#dbeafe");
    const used = calcSet(1);
    used.partName = "床";
    used.details[0] = calcDetail({ name: "ビニル床タイル" });
    expect(setRowCount(first)).toBe(0);
    const trimmed = trimEmptySets([first, second, used]);
    expect(trimmed).toHaveLength(3);
    expect(trimmed[0].banner?.color).toBe("#dcfce7");
    expect(trimmed[1].banner?.text).toBe("1階");
  });

  it("コメント行の下の明細を消してもコメント行は残る", () => {
    const comment = commentSet("外部", "#fef9c3");
    const set = calcSet(1);
    const trimmed = trimEmptySets([comment, set]);
    expect(trimmed.map((item) => item.id)).toEqual([comment.id, set.id]);
  });

  it("コメント行のすぐ下のセットをまるごと消してもコメント行は残る", () => {
    const comment = commentSet("外部", "#fef9c3");
    const set = calcSet(1);
    set.details[0] = calcDetail({ name: "木巾木" });
    const next = removeSet([comment, set], set.id);
    expect(next.map((item) => item.id)).toEqual([comment.id]);
  });

  it("見出し付きのセットを消しても見出しはコメント行として残る", () => {
    const set = calcSet(1);
    set.banner = { text: "1階", color: "#dbeafe" };
    const next = removeSet([set], set.id);
    expect(next).toHaveLength(1);
    expect(next[0].banner?.text).toBe("1階");
    expect(next[0].details).toHaveLength(0);
  });

  it("見出し付きのセットを上につなげても見出しはコメント行として残る", () => {
    const first = calcSet(1);
    first.partName = "床";
    const second = calcSet(1);
    second.partName = "巾木";
    second.banner = { text: "外部", color: "#fef9c3" };
    const merged = mergeWithPreviousSet([first, second], second.id);
    expect(merged).toHaveLength(2);
    expect(merged[1].banner?.text).toBe("外部");
    expect(merged[1].details).toHaveLength(0);
  });

  it("部位を消したときはコメント行を飛ばして上のセットにつなぐ", () => {
    const first = calcSet(1);
    first.partName = "床";
    const comment = commentSet("外部", "#fef9c3");
    const second = calcSet(1);
    second.partName = "巾木";
    second.details[0] = calcDetail({ name: "木巾木" });
    const merged = mergeWithPreviousSet([first, comment, second], second.id);
    expect(merged.map((item) => item.id)).toEqual([first.id, comment.id]);
    expect(merged[0].details).toHaveLength(2);
  });

  it("途中の行に部位を入れると、その行から別のセットに分かれる", () => {
    const set = calcSet(3);
    set.partName = "床";
    set.details[2] = calcDetail({ name: "巾木" });
    set.lines[2] = calcLine({ formulaA: "2*3" });
    const split = splitSetAt([set], set.id, 2, {
      partNumber: 2,
      partName: "巾木",
    });
    expect(split).toHaveLength(2);
    expect(split[0].partName).toBe("床");
    expect(split[0].details).toHaveLength(2);
    expect(split[1].partName).toBe("巾木");
    expect(split[1].details[0].name).toBe("巾木");
    expect(split[1].lines[0].formulaA).toBe("2*3");
  });

  it("部位を消すと一つ上のセットにつながる", () => {
    const first = calcSet(1);
    first.partName = "床";
    const second = calcSet(1);
    second.partName = "巾木";
    second.details[0] = calcDetail({ name: "木巾木" });
    const merged = mergeWithPreviousSet([first, second], second.id);
    expect(merged).toHaveLength(1);
    expect(merged[0].partName).toBe("床");
    expect(merged[0].details).toHaveLength(2);
    expect(merged[0].details[1].name).toBe("木巾木");
  });
});

describe("行の追加と削除", () => {
  it("明細欄・計算式欄のどちらから足しても明細と計算式が1対1で増える", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" })];
    set.lines = [calcLine({ formulaA: "2*3" }), calcLine({ formulaA: "1*1" })];
    const added = addSetRow(set);
    expect(added.details.length).toBe(2);
    expect(added.lines.length).toBe(3);
    expect(setRowCount(added)).toBe(3);
  });

  it("行挿入はその位置に明細と計算式を1組入れる", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" }), calcDetail({ name: "壁" })];
    set.lines = [calcLine({ formulaA: "1" }), calcLine({ formulaA: "2" })];
    const added = addSetRow(set, 1);
    expect(added.details.map((item) => item.name)).toEqual(["床", "", "壁"]);
    expect(added.lines.map((item) => item.formulaA)).toEqual(["1", "", "2"]);
  });

  it("明細欄の行挿入では計算式の行がずれない", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" }), calcDetail({ name: "壁" })];
    set.lines = [calcLine({ formulaA: "1" }), calcLine({ formulaA: "2" })];
    const added = addSetDetailRow(set, 0);
    expect(added.details.map((item) => item.name)).toEqual(["", "床", "壁"]);
    // 計算式はセットの先頭行に入れたまま動かさない
    expect(added.lines.map((item) => item.formulaA)).toEqual(["1", "2", ""]);
  });

  it("計算式欄の行挿入では明細がずれない", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" }), calcDetail({ name: "壁" })];
    set.lines = [calcLine({ formulaA: "1" }), calcLine({ formulaA: "2" })];
    const added = addSetLineRow(set, 0);
    expect(added.details.map((item) => item.name)).toEqual(["床", "壁"]);
    expect(added.lines.map((item) => item.formulaA)).toEqual(["", "1", "2"]);
  });

  it("明細を1件消しても計算式は消えない・ずれない", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" }), calcDetail({ name: "壁" })];
    set.lines = [calcLine({ formulaA: "1" }), calcLine({ formulaA: "2" })];
    const removed = removeSetDetail(set, 0);
    expect(removed.details.map((item) => item.name)).toEqual(["壁"]);
    expect(removed.lines.map((item) => item.formulaA)).toEqual(["1", "2"]);
  });

  it("1行しかないセットの行を消すとセットごと消える", () => {
    const first = calcSet(1);
    first.details = [calcDetail({ name: "床" })];
    const second = calcSet(1);
    second.details = [calcDetail({ name: "壁" })];
    const next = removeSheetRow([first, second], first.id, 0);
    expect(next.map((item) => item.id)).toEqual([second.id]);
  });

  it("見出し付きセットの最後の1行を消しても見出しは残る", () => {
    const set = calcSet(1);
    set.banner = { text: "1階", color: "#dbeafe" };
    set.details = [calcDetail({ name: "床" })];
    const next = removeSheetRow([set], set.id, 0);
    expect(next).toHaveLength(1);
    expect(next[0].banner?.text).toBe("1階");
    expect(next[0].details).toHaveLength(0);
  });

  it("行を消しても空でない計算式が残るセットは消えない", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" })];
    set.lines = [calcLine({ formulaA: "2*3" }), calcLine({ formulaA: "1" })];
    const next = removeSheetRow([set], set.id, 0);
    expect(next).toHaveLength(1);
    expect(next[0].details).toHaveLength(0);
    expect(next[0].lines.map((item) => item.formulaA)).toEqual(["1"]);
  });

  it("複数セットにまたがる切り取りで明細セットと間の※行を消す", () => {
    const first = calcSet(1);
    first.details = [calcDetail({ name: "床" })];
    first.lines = [calcLine({ formulaA: "1" })];
    const banner = commentSet("※");
    const second = calcSet(1);
    second.details = [calcDetail({ name: "壁" })];
    second.lines = [calcLine({ formulaA: "2" })];

    const next = removeSheetRows(
      [first, banner, second],
      [
        { setId: first.id, index: 0 },
        { setId: banner.id, index: 0 },
        { setId: second.id, index: 0 },
      ],
    );

    expect(next).toEqual([]);
  });

  it("部分削除後も残った明細と計算式の行がそろう", () => {
    const set = calcSet(1);
    set.details = [
      calcDetail({ name: "床" }),
      calcDetail({ name: "壁" }),
      calcDetail({ name: "天井" }),
    ];
    set.lines = [
      calcLine({ formulaA: "1" }),
      calcLine({ formulaA: "2" }),
      calcLine({ formulaA: "3" }),
    ];

    const next = removeSheetRows([set], [{ setId: set.id, index: 1 }]);

    expect(next[0].details.map((item) => item.name)).toEqual(["床", "天井"]);
    expect(next[0].lines.map((item) => item.formulaA)).toEqual(["1", "3"]);
  });

  it("全行を消した空セットは除去する", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" })];
    set.lines = [calcLine()];

    expect(removeSheetRows([set], [{ setId: set.id, index: 0 }])).toEqual([]);
  });

  it("最後の明細を消しても見出し付きセットは残す", () => {
    const set = calcSet(1);
    set.banner = { text: "1階", color: "#dbeafe" };
    set.details = [calcDetail({ name: "床" })];
    set.lines = [calcLine()];

    const next = removeSheetRows([set], [{ setId: set.id, index: 0 }]);

    expect(next).toHaveLength(1);
    expect(next[0].banner?.text).toBe("1階");
    expect(next[0].details).toHaveLength(0);
  });

  it("明細数より後ろの行番号では計算式だけを消す", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" })];
    set.lines = [
      calcLine({ formulaA: "1" }),
      calcLine({ formulaA: "2" }),
      calcLine({ formulaA: "3" }),
    ];

    const next = removeSheetRows([set], [{ setId: set.id, index: 2 }]);

    expect(next[0].details.map((item) => item.name)).toEqual(["床"]);
    expect(next[0].lines.map((item) => item.formulaA)).toEqual(["1", "2"]);
  });

  it("変更対象でないセットは同じオブジェクトを保つ", () => {
    const removed = calcSet(1);
    removed.details = [calcDetail({ name: "床" })];
    const untouched = calcSet(1);
    untouched.details = [calcDetail({ name: "壁" })];

    const next = removeSheetRows(
      [removed, untouched],
      [{ setId: removed.id, index: 0 }],
    );

    expect(next).toHaveLength(1);
    expect(next[0]).toBe(untouched);
  });

  it("明細を上下に動かしても計算式は動かない", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" }), calcDetail({ name: "壁" })];
    set.lines = [calcLine({ formulaA: "1" }), calcLine({ formulaA: "2" })];
    const moved = moveSetDetail(set, 0, 1);
    expect(moved.details.map((item) => item.name)).toEqual(["壁", "床"]);
    expect(moved.lines.map((item) => item.formulaA)).toEqual(["1", "2"]);
  });

  it("明細の無い行は明細を用意して入力できるようにする", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" })];
    set.lines = [calcLine({ formulaA: "1" }), calcLine({ formulaA: "2" })];
    const opened = openSetDetail(set, 1);
    expect(opened.details.length).toBe(2);
    expect(opened.lines.map((item) => item.formulaA)).toEqual(["1", "2"]);
  });

  it("※行付きのセットの上へ入れるときは、※行の下に新しいセットが入る", () => {
    const host = calcSet(1);
    host.partName = "壁";
    host.banner = { text: "※ 見出し", color: "#dcfce7" };
    const added = calcSet(1);
    const next = insertSetBefore([host], 0, added);
    expect(next.map((set) => set.id)).toEqual([added.id, host.id]);
    expect(next[0].banner?.text).toBe("※ 見出し");
    expect(next[1].banner).toBeNull();
  });

  it("※行（コメント行）の上へ入れるときは※行はそのまま", () => {
    const comment = commentSet("※ 見出し", "#dcfce7");
    const added = calcSet(1);
    const next = insertSetBefore([comment], 0, added);
    expect(next.map((set) => set.id)).toEqual([added.id, comment.id]);
    expect(next[1].banner?.text).toBe("※ 見出し");
    expect(next[0].banner).toBeNull();
  });

  it("セットに付いていた※行は、そのセットの上の独立した※行になる", () => {
    const host = calcSet(1);
    host.partName = "壁";
    host.details = [calcDetail({ name: "壁" })];
    host.banner = { text: "※ 見出し", color: "#dcfce7" };
    const next = detachBanners([host]);
    expect(next.length).toBe(2);
    expect(next[0].banner?.text).toBe("※ 見出し");
    expect(next[0].details.length).toBe(0);
    expect(next[1].banner).toBeNull();
    expect(next[1].partName).toBe("壁");
  });

  it("※行の2つ目の文字（コメント列）は独立した行にも残る", () => {
    const host = calcSet(1);
    host.partName = "壁";
    host.details = [calcDetail({ name: "壁" })];
    host.banner = {
      text: "※ 見出し",
      text2: "手洗い部",
      color: "#dcfce7",
    };
    const next = detachBanners([host]);
    expect(next.length).toBe(2);
    expect(next[0].banner?.text2).toBe("手洗い部");
    expect(next[1].banner).toBeNull();
  });

  it("明細の上下移動はセットの端を越えると隣のセットの端へ移る", () => {
    const first = calcSet(2);
    first.partName = "床";
    first.details = [
      calcDetail({ name: "床1" }),
      calcDetail({ name: "床2" }),
    ];
    const second = calcSet(2);
    second.partName = "壁";
    second.details = [
      calcDetail({ name: "壁1" }),
      calcDetail({ name: "壁2" }),
    ];
    const sets = [first, second];
    const up = moveDetailAcrossSets(sets, second.id, 0, -1);
    expect(up?.sets.map((set) => set.details.map((d) => d.name))).toEqual([
      ["床1", "床2", "壁1"],
      ["壁2"],
    ]);
    expect(up?.setId).toBe(first.id);
    expect(up?.index).toBe(2);
    const down = moveDetailAcrossSets(sets, first.id, 1, 1);
    expect(down?.sets.map((set) => set.details.map((d) => d.name))).toEqual([
      ["床1"],
      ["床2", "壁1", "壁2"],
    ]);
    expect(down?.setId).toBe(second.id);
    expect(down?.index).toBe(0);
    // 端では動ける（隣のセットがある）
    expect(canMoveRowAcross(sets, 0, 0, -1)).toBe(false);
    expect(canMoveRowAcross(sets, 0, 1, 1)).toBe(true);
    expect(canMoveRowAcross(sets, 1, 0, -1)).toBe(true);
    expect(canMoveRowAcross(sets, 1, 1, 1)).toBe(false);
  });

  it("セットをまたぐ移動は※行をそのままにしてまたぐ", () => {
    const first = calcSet(1);
    first.details = [calcDetail({ name: "床" })];
    const comment = commentSet("※ 見出し", "#dcfce7");
    const second = calcSet(1);
    second.details = [calcDetail({ name: "壁" })];
    const moved = moveDetailAcrossSets([first, comment, second], second.id, 0, -1);
    // 出た側のセットは空行だけになるので消え、※行はそのまま残る
    expect(moved?.sets.map((set) => set.details.map((d) => d.name))).toEqual([
      ["床", "壁"],
      [],
    ]);
    expect(isCommentSet(moved!.sets[1])).toBe(true);
    expect(moved?.sets[1].banner?.text).toBe("※ 見出し");
  });

  it("セットをまたいで出ると明細だけ移し、空になったセットは消える", () => {
    const first = calcSet(1);
    first.details = [calcDetail({ name: "床" })];
    const second = calcSet(1);
    second.details = [calcDetail({ name: "壁" })];
    second.lines = [calcLine({ formulaA: "1" })];
    const moved = moveDetailAcrossSets([first, second], first.id, 0, 1);
    expect(moved?.sets).toHaveLength(1);
    expect(moved?.sets[0].id).toBe(second.id);
    expect(moved?.sets[0].details.map((d) => d.name)).toEqual(["床", "壁"]);
    // 計算式は動かないので、足した明細に合わせて末に空の計算式行が足される
    expect(moved?.sets[0].lines.map((l) => l.formulaA)).toEqual(["1", ""]);
  });

  it("つかんで動かすと移し先の行の手前に入る（同じセット）", () => {
    const set = calcSet(4);
    set.details = ["A", "B", "C", "D"].map((name) => calcDetail({ name }));
    const down = moveDetailTo([set], set.id, 0, set.id, 3);
    expect(down?.sets[0].details.map((d) => d.name)).toEqual([
      "B",
      "C",
      "A",
      "D",
    ]);
    expect(down?.index).toBe(2);
    const up = moveDetailTo(down!.sets, set.id, 2, set.id, 0);
    expect(up?.sets[0].details.map((d) => d.name)).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
    // 同じ行・直下行へ落としても動かない
    expect(moveDetailTo(up!.sets, set.id, 0, set.id, 0)).toBeNull();
    expect(moveDetailTo(up!.sets, set.id, 0, set.id, 1)).toBeNull();
  });

  it("つかんで別のセットへ動かすと手前に入り、出た側が空行だけなら消す", () => {
    const first = calcSet(1);
    first.details = [calcDetail({ name: "床" })];
    const second = calcSet(2);
    second.details = [
      calcDetail({ name: "壁" }),
      calcDetail({ name: "天井" }),
    ];
    const moved = moveDetailTo([first, second], first.id, 0, second.id, 1);
    expect(moved?.sets).toHaveLength(1);
    expect(moved?.sets[0].details.map((d) => d.name)).toEqual([
      "壁",
      "床",
      "天井",
    ]);
    expect(moved?.setId).toBe(second.id);
    expect(moved?.index).toBe(1);
    // ※行へは落とせない
    const comment = commentSet("※ 見出し", "#dcfce7");
    expect(moveDetailTo([second, comment], second.id, 0, comment.id, 0)).toBeNull();
  });

  it("つかんでセットの最後へ動かすと末に足す（※行の上に入るときと同じ）", () => {
    const first = calcSet(1);
    first.details = [calcDetail({ name: "床" })];
    const second = calcSet(2);
    second.details = [
      calcDetail({ name: "壁" }),
      calcDetail({ name: "天井" }),
    ];
    const moved = moveDetailTo([first, second], second.id, 0, first.id, 1);
    expect(moved?.sets[0].details.map((d) => d.name)).toEqual(["床", "壁"]);
    expect(moved?.index).toBe(1);
  });

  it("明細を出したあと末尾に余った空の計算式行は詰める", () => {
    const first = calcSet(2);
    first.details = [calcDetail({ name: "床" }), calcDetail({ name: "壁" })];
    const second = calcSet(1);
    second.details = [calcDetail({ name: "天井" })];
    const moved = moveDetailAcrossSets([first, second], first.id, 1, 1);
    // 出た側は明細1件なので計算式行も1行にそろう（使えない空行が残らない）
    expect(moved?.sets[0].details).toHaveLength(1);
    expect(moved?.sets[0].lines).toHaveLength(1);
  });

  it("読み込み時に明細より多い末尾の空の計算式行は詰める", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" })];
    set.lines = [calcLine(), calcLine(), calcLine()];
    const next = normalizeSets([set]);
    expect(next[0].lines).toHaveLength(1);
    // 式が入っている行は残し、その先の空行だけ詰める
    const kept = calcSet(1);
    kept.lines = [calcLine(), calcLine({ formulaA: "1" }), calcLine()];
    expect(normalizeSets([kept])[0].lines.map((l) => l.formulaA)).toEqual([
      "",
      "1",
    ]);
  });

  it("※行に付いた空の計算式行は落とす（空の明細行に見えないように）", () => {
    const banner = commentSet("※ 見出し", "#dcfce7");
    const stray = { ...banner, lines: [calcLine()] };
    const next = detachBanners([stray]);
    expect(next.length).toBe(1);
    expect(next[0].lines.length).toBe(0);
    expect(setRowCount(next[0])).toBe(0);
  });

  it("読み込み（trimEmptySets）でも※行は独立した行にそろう", () => {
    const host = calcSet(1);
    host.partName = "壁";
    host.details = [calcDetail({ name: "壁" })];
    host.banner = { text: "※ 見出し", color: "#dcfce7" };
    const next = trimEmptySets([host]);
    expect(next.map((set) => set.banner?.text ?? null)).toEqual([
      "※ 見出し",
      null,
    ]);
  });

  it("明細の無い計算式だけの行を削除できる", () => {
    const set = calcSet(1);
    set.details = [calcDetail({ name: "床" })];
    set.lines = [calcLine({ formulaA: "1" }), calcLine({ formulaA: "2" })];
    const removed = removeSetLine(set, 1);
    expect(removed.lines.map((item) => item.formulaA)).toEqual(["1"]);
    expect(removed.details.length).toBe(1);
  });
});

describe("重なったIDを付け直す", () => {
  it("同じIDのセットは別のIDになる（中身はそのまま）", () => {
    const one = { ...calcSet(1), id: "s1", partName: "壁" };
    const two = { ...calcSet(1), id: "s1", partName: "天井" };
    const fixed = withUniqueIds([one, two]);
    expect(fixed[0].id).toBe("s1");
    expect(fixed[1].id).not.toBe("s1");
    expect(fixed[1].partName).toBe("天井");
    expect(fixed[0].lines[0].id).not.toBe(fixed[1].lines[0].id);
  });
});

describe("partOfSet（セットの部位名）", () => {
  it("左端の部位を使い、空なら明細の部位名で見る", () => {
    const set = calcSet(1);
    set.partName = "壁";
    set.details[0].partName = "床";
    expect(partOfSet(set)).toBe("壁");
    set.partName = " ";
    expect(partOfSet(set)).toBe("床");
    set.details[0].partName = "";
    expect(partOfSet(set)).toBe("");
    expect(partOfSet(undefined)).toBe("");
  });
});

describe("keepRowPart（基本マスター呼出時の部位）", () => {
  const called = { partNumber: 8, partName: "マスター部位" };

  it("部位番号と部位名がある行の部位を残す", () => {
    expect(
      keepRowPart({ partNumber: 3, partName: "計算書部位" }, called),
    ).toEqual({ partNumber: 3, partName: "計算書部位" });
  });

  it("部位名だけの行の部位を残す", () => {
    expect(
      keepRowPart({ partNumber: null, partName: "計算書部位" }, called),
    ).toEqual({
      partNumber: null,
      partName: "計算書部位",
    });
  });

  it("部位番号だけの行の部位を残す", () => {
    expect(keepRowPart({ partNumber: 3, partName: "" }, called)).toEqual({
      partNumber: 3,
      partName: "",
    });
  });

  it("部位が空の行ではマスターの部位を使い、マスターも空なら空のままにする", () => {
    expect(keepRowPart({ partNumber: null, partName: "" }, called)).toEqual(
      called,
    );
    const empty = { partNumber: null, partName: "" };
    expect(keepRowPart({ partNumber: null, partName: " " }, empty)).toEqual(
      empty,
    );
  });

  it("行が無いときはマスターの部位を使う", () => {
    expect(keepRowPart(undefined, called)).toEqual(called);
  });
});

describe("摘要の○○面・○○下・○○用（マスターの印を積算用表示で置き換える）", () => {
  it("○○面は下の行・○○下は上の行の積算用表示に変わり、面・下の文字と位置・空けはマスターのまま", () => {
    expect(resolveDescriptionMark("t2.0 ○○面", "", "モルタル")).toBe(
      "t2.0 モルタル面",
    );
    expect(
      resolveDescriptionMark("トイレ用 ○○下 ○○面", "コンクリート", "タイル"),
    ).toBe("トイレ用 コンクリート下 タイル面");
    expect(resolveDescriptionMark("○○面 t2.0", "", "モルタル")).toBe(
      "モルタル面 t2.0",
    );
  });

  it("該当の積算用表示が無ければ○○面・○○下ごと（前の空けも）消す", () => {
    expect(resolveDescriptionMark("t2.0 ○○面", "", "")).toBe("t2.0");
    expect(resolveDescriptionMark("トイレ用 ○○下 ○○面", "", "タイル")).toBe(
      "トイレ用 タイル面",
    );
    expect(
      resolveDescriptionMark("トイレ用 ○○下 ○○面", "コンクリート", ""),
    ).toBe("トイレ用 コンクリート下");
    expect(resolveDescriptionMark("○○面", "", "")).toBe("");
  });

  it("○○用は上の行の積算用表示＋用に変わり、該当が無ければ前の空けとともに消す", () => {
    expect(resolveDescriptionMark("H30 ○○用", "木部", "")).toBe("H30 木部用");
    expect(resolveDescriptionMark("H30 ○○用", "", "タイル")).toBe("H30");
    expect(resolveDescriptionMark("〇〇用", "木部", "")).toBe("木部用");
    expect(resolveDescriptionMark("○○用 ○○面", "木部", "タイル")).toBe(
      "木部用 タイル面",
    );
    expect(resolveDescriptionMark("トイレ用", "木部", "タイル")).toBe(
      "トイレ用",
    );
  });

  it("〇（漢数字のゼロ）でも同じに見る。印の無い文字はそのまま", () => {
    expect(resolveDescriptionMark("〇〇面", "", "モルタル")).toBe("モルタル面");
    expect(resolveDescriptionMark("○〇下", "コンクリート", "")).toBe(
      "コンクリート下",
    );
    expect(resolveDescriptionMark("t2.0 面材", "", "")).toBe("t2.0 面材");
    expect(resolveDescriptionMark("○印", "", "")).toBe("○印");
  });

  it("セットの明細では上下の行の積算用表示を使い、元の明細は書き換えない", () => {
    const details = [
      calcDetail({
        name: "コンクリート金ごて",
        estimateDisplay: "コンクリート",
      }),
      calcDetail({
        name: "モルタル下地",
        descriptionLower: "t20 ○○下 ○○面",
        estimateDisplay: "モルタル",
      }),
      calcDetail({
        name: "磁器質タイル",
        descriptionLower: "t2.0 ○○面",
        estimateDisplay: "タイル",
      }),
    ];
    const resolved = resolveDescriptionMarks(details);
    expect(resolved[0].descriptionLower).toBe("");
    expect(resolved[1].descriptionLower).toBe("t20 コンクリート下 タイル面");
    expect(resolved[2].descriptionLower).toBe("t2.0");
    expect(details[1].descriptionLower).toBe("t20 ○○下 ○○面");
    expect(resolved[0]).toBe(details[0]);
  });

  it("セットの明細では○○用も上の行の積算用表示で置き換える", () => {
    const details = [
      calcDetail({ estimateDisplay: "木部" }),
      calcDetail({ descriptionLower: "H30 ○○用" }),
    ];
    const resolved = resolveDescriptionMarks(details);
    expect(resolved[1].descriptionLower).toBe("H30 木部用");
    expect(details[1].descriptionLower).toBe("H30 ○○用");
  });
});
