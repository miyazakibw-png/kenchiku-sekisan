import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";
import { migrations } from "../../src/main/db/migrations";
import * as schema from "../../src/main/db/schema";
import { seedInitialData } from "../../src/main/db/seed";
import type { AppDatabase } from "../../src/main/db";
import { createProject } from "../../src/main/services/projectService";
import { saveEstimateRows } from "../../src/main/services/estimateRowService";
import {
  getRoomSheet,
  saveRoomSheet,
} from "../../src/main/services/roomSheetService";
import { runAggregation } from "../../src/main/services/aggregationService";
import {
  confirmBreakdownVersion,
  deleteBreakdownVersion,
  getBreakdown,
  getBreakdownSettings,
  listBreakdownVersions,
  saveBreakdownRows,
  saveBreakdownSettings,
  saveBreakdownSettingsAsDefault,
  transferBreakdown,
} from "../../src/main/services/breakdownService";
import { buildExport } from "../../src/main/services/breakdownExportService";
import type {
  BreakdownSettingsRecord,
  EstimateRowDraft,
} from "../../src/shared/types";
import {
  BREAKDOWN_LAYOUT,
  DEFAULT_BREAKDOWN_SETTINGS,
  applyTextSettingsToRows,
  relayoutBreakdownRows,
} from "../../src/core/breakdown/breakdown";

function createDb(): AppDatabase {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  migrations.forEach((sql) => sqlite.exec(sql));
  const db = drizzle(sqlite, { schema }) as AppDatabase;
  seedInitialData(db);
  return db;
}

function roomRow(part3: string): EstimateRowDraft {
  return {
    id: null,
    rowType: "room",
    part1: "建築",
    part2: "1階",
    part2Split: 1,
    formwork: "",
    part3,
    ceilingHeight: 2.5,
    ceilingHeightFormula: "",
    multiplier: 1,
    note: "",
    calcType: "room",
  };
}

function builtinBreakdownSettings(projectId: number): BreakdownSettingsRecord {
  return {
    projectId,
    layout: DEFAULT_BREAKDOWN_SETTINGS.layout,
    namePattern: DEFAULT_BREAKDOWN_SETTINGS.namePattern,
    nameWidth: DEFAULT_BREAKDOWN_SETTINGS.nameWidth,
    descriptionCharWidth: DEFAULT_BREAKDOWN_SETTINGS.descriptionCharWidth,
    descriptionWidth: DEFAULT_BREAKDOWN_SETTINGS.descriptionWidth,
    roundThreshold1: DEFAULT_BREAKDOWN_SETTINGS.roundThreshold1,
    roundDecimals1: DEFAULT_BREAKDOWN_SETTINGS.roundDecimals1,
    roundThreshold2: DEFAULT_BREAKDOWN_SETTINGS.roundThreshold2,
    roundDecimals2: DEFAULT_BREAKDOWN_SETTINGS.roundDecimals2,
    roundDecimals3: DEFAULT_BREAKDOWN_SETTINGS.roundDecimals3,
    subjectOrder: [],
    replacements: [],
    unitOrder: [],
    unitReplacements: [],
    partTitlesOn: DEFAULT_BREAKDOWN_SETTINGS.partTitlesOn,
    continuousPages: DEFAULT_BREAKDOWN_SETTINGS.continuousPages,
    partTitles: DEFAULT_BREAKDOWN_SETTINGS.partTitles,
    detailsPerPage: DEFAULT_BREAKDOWN_SETTINGS.detailsPerPage,
    detailsPerPageLater: DEFAULT_BREAKDOWN_SETTINGS.detailsPerPageLater,
    workCategory: "建築主体工事",
  };
}

/** 4m×3m の部屋（床面積12m2） */
const SHAPE_JSON = JSON.stringify({
  edges: [
    { id: "e1", direction: "E", length: 4, kind: "wall" },
    { id: "e2", direction: "S", length: 3, kind: "wall" },
    { id: "e3", direction: "W", length: 4, kind: "wall" },
    { id: "e4", direction: "N", length: 3, kind: "wall" },
  ],
});

const LOWER_JSON = JSON.stringify([
  {
    id: "s1",
    partNumber: 10,
    partName: "床",
    details: [
      {
        id: "d1",
        sourceDetailId: null,
        subjectId: 5,
        detailNumber: 1.01,
        materialCategory: "仕上",
        partName: "",
        name: "ビニル床シート",
        descriptionUpper: "上段摘要",
        descriptionLower: "t=2.0",
        unit: "m2",
        remarksUpper: "",
        remarksLower: "",
        estimateDisplay: "",
        coefficient: 1,
      },
    ],
    lines: [
      { id: "l1", formulaA: "FA", formulaB: "", comment: "", bSymbol: "" },
    ],
  },
]);

describe("内訳書", () => {
  let db: AppDatabase;
  let projectId: number;

  beforeEach(() => {
    db = createDb();
    projectId = createProject(db, "内訳書テスト").id;
    const rows = saveEstimateRows(db, {
      projectId,
      rows: [roomRow("事務室")],
    });
    const sheet = getRoomSheet(db, rows[0].id);
    saveRoomSheet(db, {
      id: sheet.id,
      shapeJson: SHAPE_JSON,
      fittingsJson: "[]",
      ceilingJson: "[]",
      lowerJson: LOWER_JSON,
      ceilingHeight: 2.5,
      note: "",
    });
    runAggregation(db, projectId);
  });

  it("集計書から転記して科目見出しと明細を作る", () => {
    const view = transferBreakdown(db, projectId);
    expect(view.version?.round).toBe(1);
    expect(view.rows[0].rowKind).toBe("subject");
    const detail = view.rows.find((row) => row.rowKind === "detail");
    expect(detail?.nameLower).toBe("ビニル床シート");
    expect(detail?.quantity).toBe(12);
    expect(detail?.unit).toBe("m2");
    // 集計書で使っている科目・単位を設定へ自動で用意する
    expect(view.settings.subjectOrder).toContain(5);
    expect(view.settings.unitOrder).toEqual(["m2"]);
  });

  it("続けて出す設定は初期値がfalseで、保存後はtrueで読み込む", () => {
    const initial = getBreakdown(db, projectId).settings;
    expect(initial.continuousPages).toBe(false);

    const saved = saveBreakdownSettings(db, {
      ...initial,
      continuousPages: true,
    });
    expect(saved.continuousPages).toBe(true);
    expect(getBreakdown(db, projectId).settings.continuousPages).toBe(true);
  });

  it("摘要の文字幅はrawが既定で保存後も読み込む", () => {
    const initial = getBreakdown(db, projectId).settings;
    expect(initial.descriptionCharWidth).toBe("raw");

    const saved = saveBreakdownSettings(db, {
      ...initial,
      descriptionCharWidth: "half",
    });
    expect(saved.descriptionCharWidth).toBe("half");
    expect(getBreakdown(db, projectId).settings.descriptionCharWidth).toBe(
      "half",
    );
  });

  it("基本設定が無ければ新しい物件は組み込みの初期値で始まる", () => {
    const newProjectId = createProject(db, "基本設定なし").id;

    expect(getBreakdownSettings(db, newProjectId)).toEqual(
      builtinBreakdownSettings(newProjectId),
    );
  });

  it("保存した基本設定は新しい物件に一度だけ写し既存物件には反映しない", () => {
    const existingProjectId = createProject(db, "先に設定を作った物件").id;
    const existingSettings = getBreakdownSettings(db, existingProjectId);
    const saved = saveBreakdownSettings(db, {
      ...getBreakdownSettings(db, projectId),
      layout: BREAKDOWN_LAYOUT.excel,
      namePattern: 2,
      nameWidth: "half",
      descriptionCharWidth: "full",
      descriptionWidth: 42,
      roundThreshold1: 10,
      roundDecimals1: 1,
      roundThreshold2: 50,
      roundDecimals2: 0,
      roundDecimals3: 2,
      subjectOrder: [12, 5],
      replacements: [{ from: "旧", to: "新" }],
      unitOrder: ["m2", "m"],
      unitReplacements: [{ from: "m2", to: "㎡" }],
      partTitlesOn: true,
      continuousPages: true,
      partTitles: [{ from: 3, title: "仕上工事" }],
      detailsPerPage: 20,
      detailsPerPageLater: 15,
      workCategory: "改修工事",
    });

    saveBreakdownSettingsAsDefault(db, projectId);

    const defaultRow = db
      .select()
      .from(schema.appSettings)
      .all()
      .find((row) => row.key === "breakdownDefaultSettings");
    expect(defaultRow).toBeDefined();
    expect(JSON.parse(defaultRow?.valueJson ?? "{}")).not.toHaveProperty(
      "projectId",
    );

    const newProjectId = createProject(db, "基本設定を写す物件").id;
    expect(getBreakdownSettings(db, newProjectId)).toEqual({
      ...saved,
      projectId: newProjectId,
    });
    expect(getBreakdownSettings(db, projectId)).toEqual(saved);

    const secondDefault = saveBreakdownSettings(db, {
      ...saved,
      nameWidth: "raw",
      workCategory: "設備工事",
    });
    saveBreakdownSettingsAsDefault(db, projectId);

    expect(getBreakdownSettings(db, newProjectId)).toEqual({
      ...saved,
      projectId: newProjectId,
    });
    expect(getBreakdownSettings(db, existingProjectId)).toEqual(
      existingSettings,
    );
    expect(secondDefault.workCategory).toBe("設備工事");
  });

  it("壊れた基本設定JSONは組み込みの初期値を使う", () => {
    const newProjectId = createProject(db, "壊れた基本設定").id;
    db.insert(schema.appSettings)
      .values({
        key: "breakdownDefaultSettings",
        valueJson: "{",
      })
      .run();

    expect(getBreakdownSettings(db, newProjectId)).toEqual(
      builtinBreakdownSettings(newProjectId),
    );
  });

  it("基本設定の欠落・誤型の項目は組み込みの値に戻す", () => {
    const missingFieldProjectId = createProject(db, "項目が無い基本設定").id;
    db.insert(schema.appSettings)
      .values({
        key: "breakdownDefaultSettings",
        valueJson: JSON.stringify({ nameWidth: "half" }),
      })
      .run();
    const missingFieldSettings = getBreakdownSettings(
      db,
      missingFieldProjectId,
    );
    expect(missingFieldSettings.nameWidth).toBe("half");
    expect(missingFieldSettings.descriptionCharWidth).toBe("raw");

    const wrongTypeProjectId = createProject(db, "型が違う基本設定").id;
    db.insert(schema.appSettings)
      .values({
        key: "breakdownDefaultSettings",
        valueJson: JSON.stringify({
          nameWidth: "full",
          descriptionCharWidth: 3,
        }),
      })
      .onConflictDoUpdate({
        target: schema.appSettings.key,
        set: {
          valueJson: JSON.stringify({
            nameWidth: "full",
            descriptionCharWidth: 3,
          }),
        },
      })
      .run();
    const wrongTypeSettings = getBreakdownSettings(db, wrongTypeProjectId);
    expect(wrongTypeSettings.nameWidth).toBe("full");
    expect(wrongTypeSettings.descriptionCharWidth).toBe("raw");
  });

  it("部位Ⅱに仕分けた見出しも内訳書へ転記する", () => {
    const view = transferBreakdown(db, projectId);
    expect(
      view.rows.some(
        (row) => row.rowKind === "title" && row.nameLower === "＜1階＞",
      ),
    ).toBe(true);
  });

  it("確定するまでは何度転記しても同じ回、確定後は次の回になる", () => {
    const first = transferBreakdown(db, projectId);
    const again = transferBreakdown(db, projectId);
    expect(again.version?.id).toBe(first.version?.id);
    expect(again.version?.round).toBe(1);

    confirmBreakdownVersion(db, first.version?.id ?? 0);
    const second = transferBreakdown(db, projectId);
    expect(second.version?.round).toBe(2);
    // 過去の回は消さない
    expect(listBreakdownVersions(db, projectId)).toHaveLength(2);
    expect(getBreakdown(db, projectId, first.version?.id).rows.length).toBe(
      first.rows.length,
    );
  });

  it("確定し忘れても newRound で転記すると、開いていた回を確定して次の回を作る", () => {
    const first = transferBreakdown(db, projectId);
    // 確定を押さないまま「次の回として新しく作る」を選んだ転記
    const second = transferBreakdown(db, projectId, true);
    expect(second.version?.round).toBe(2);
    const versions = listBreakdownVersions(db, projectId);
    expect(versions).toHaveLength(2);
    // もとの回は確定済みになり、行もそのまま残る
    const kept = getBreakdown(db, projectId, first.version?.id);
    expect(kept.version?.confirmed).toBe(1);
    expect(kept.rows.length).toBe(first.rows.length);
    // さらに転記すると今度は2回目が作り直される
    const again = transferBreakdown(db, projectId);
    expect(again.version?.round).toBe(2);
    expect(again.version?.id).toBe(second.version?.id);
  });

  it("工種科目の並べ替えは2回目以降も持ち越す", () => {
    const first = transferBreakdown(db, projectId);
    saveBreakdownSettings(db, {
      ...first.settings,
      subjectOrder: [9, 5, 1],
    });
    confirmBreakdownVersion(db, first.version?.id ?? 0);

    const second = transferBreakdown(db, projectId);
    expect(second.version?.round).toBe(2);
    expect(second.settings.subjectOrder).toEqual([9, 5, 1]);
  });

  it("その回で初めて出てきた科目を記録する（前の回にあった科目は新しくない）", () => {
    const first = transferBreakdown(db, projectId);
    expect(first.version?.newSubjects).toEqual([5]);
    // 確定する前に作り直しても、この回の中では「新しい」まま
    const again = transferBreakdown(db, projectId);
    expect(again.version?.newSubjects).toEqual([5]);
    confirmBreakdownVersion(db, first.version?.id ?? 0);
    // 次の回では前の回にあった科目は「新しい」ではない
    const second = transferBreakdown(db, projectId);
    expect(second.version?.newSubjects).toEqual([]);
  });

  it("作った回を削除すると行も消える", () => {
    const first = transferBreakdown(db, projectId);
    confirmBreakdownVersion(db, first.version?.id ?? 0);
    const second = transferBreakdown(db, projectId);
    expect(listBreakdownVersions(db, projectId)).toHaveLength(2);

    deleteBreakdownVersion(db, second.version?.id ?? 0);
    const left = listBreakdownVersions(db, projectId);
    expect(left).toHaveLength(1);
    expect(left[0].id).toBe(first.version?.id);
    expect(
      getBreakdown(db, projectId, second.version?.id ?? 0).rows,
    ).toHaveLength(0);
  });

  it("画面で並べ替えた行位置を保存する", () => {
    const view = transferBreakdown(db, projectId);
    const reversed = [...view.rows].reverse();
    const saved = saveBreakdownRows(db, view.version?.id ?? 0, reversed);
    expect(saved.map((row) => row.rowKind)).toEqual(
      reversed.map((row) => row.rowKind),
    );
  });

  it("摘要の置き換えと名称の全角設定を反映する", () => {
    saveBreakdownSettings(db, {
      ...getBreakdown(db, projectId).settings,
      nameWidth: "full",
      replacements: [{ from: "t=", to: "厚" }],
    });
    const view = transferBreakdown(db, projectId);
    const detail = view.rows.find((row) => row.rowKind === "detail");
    expect(detail?.descriptionLower).toBe("厚2.0");
  });

  it("摘要幅を制限して保存し、折り返し情報を保持してBCS出力では戻す", () => {
    const initial = getBreakdown(db, projectId).settings;
    const capped = saveBreakdownSettings(db, {
      ...initial,
      layout: BREAKDOWN_LAYOUT.twoRow,
      descriptionWidth: 999,
    });
    expect(capped.descriptionWidth).toBe(200);

    const settings = saveBreakdownSettings(db, {
      ...capped,
      descriptionWidth: 1,
    });
    const wrapped = transferBreakdown(db, projectId);
    expect(
      wrapped.rows.some(
        (row) => row.wrap === "upper" || row.wrap === "lower",
      ),
    ).toBe(true);
    const rowsWithGlue = wrapped.rows.map((row) =>
      row.wrap === "upper" && row.descriptionLower !== ""
        ? { ...row, wrapGlue: " " }
        : row,
    );
    const savedRows = saveBreakdownRows(
      db,
      wrapped.version?.id ?? 0,
      rowsWithGlue,
    );
    expect(
      savedRows.some((row) => row.wrap === "upper" && row.wrapGlue === " "),
    ).toBe(true);
    expect(
      buildExport("bcs", savedRows, settings, "港区計画").content,
    ).toEqual(
      buildExport(
        "bcs",
        savedRows,
        { ...settings, descriptionWidth: 0 },
        "港区計画",
      ).content,
    );

    const lowerCapped = saveBreakdownSettings(db, {
      ...settings,
      descriptionWidth: -5,
    });
    expect(lowerCapped.descriptionWidth).toBe(0);
  });

  it("書式①の摘要を下段に保存し、各Excel出力へ渡す", () => {
    const settings = saveBreakdownSettings(db, {
      ...getBreakdown(db, projectId).settings,
      layout: BREAKDOWN_LAYOUT.twoLine,
      descriptionWidth: 1,
    });
    const view = transferBreakdown(db, projectId);
    expect(
      view.rows
        .filter((row) => row.rowKind === "detail" || row.rowKind === "note")
        .every((row) => row.descriptionUpper === ""),
    ).toBe(true);
    const savedRows = saveBreakdownRows(db, view.version?.id ?? 0, view.rows);
    expect(
      savedRows
        .filter((row) => row.rowKind === "detail" || row.rowKind === "note")
        .every((row) => row.descriptionUpper === ""),
    ).toBe(true);
    expect(savedRows.some((row) => (row.wrapOrder ?? 0) > 0)).toBe(true);
    (["excelAll", "excelBySubject"] as const).forEach((kind) => {
      expect(
        buildExport(kind, savedRows, settings, "港区計画").content
          .subarray(0, 2)
          .toString("latin1"),
      ).toBe("PK");
    });
    expect(
      buildExport("excelCompare", savedRows, settings, "港区計画", {
        rows: savedRows,
        leftTitle: "新しい回",
        rightTitle: "前の回",
      }).content
        .subarray(0, 2)
        .toString("latin1"),
    ).toBe("PK");
  });

  it("BCS.CSVはShift_JISで、エクセルは科目ごとのシートで掃き出す", () => {
    const view = transferBreakdown(db, projectId);
    const bcs = buildExport("bcs", view.rows, view.settings, "港区計画");
    expect(bcs.defaultName).toBe("港区計画_BCS.CSV");
    // CP932 なので UTF-8 とはバイト列が変わる
    expect(bcs.content.includes(Buffer.from("港区計画", "utf8"))).toBe(false);

    const excel = buildExport(
      "excelBySubject",
      view.rows,
      view.settings,
      "港区計画",
    );
    expect(excel.defaultName).toBe("港区計画_内訳書.xlsx");
    // .xlsx（zip）なので PK で始まる
    expect(excel.content.subarray(0, 2).toString("latin1")).toBe("PK");
  });

  it("古い書式の明細も現在の書式で各種出力する", () => {
    const view = transferBreakdown(db, projectId);
    const oldRows = view.rows.map((row) =>
      row.rowKind === "detail"
        ? { ...row, partName: "床", nameUpper: "床" }
        : row,
    );
    const settings = { ...view.settings, layout: BREAKDOWN_LAYOUT.twoRow };
    const relayoutedRows = relayoutBreakdownRows(oldRows, settings);

    (["bcs", "excelAll", "excelBySubject"] as const).forEach((kind) => {
      expect(buildExport(kind, oldRows, settings, "港区計画").content).toEqual(
        buildExport(kind, relayoutedRows, settings, "港区計画").content,
      );
    });

    expect(
      buildExport("excelCompare", oldRows, settings, "港区計画", {
        rows: oldRows,
        leftTitle: "新しい回",
        rightTitle: "前の回",
      }).content,
    ).toEqual(
      buildExport("excelCompare", relayoutedRows, settings, "港区計画", {
        rows: relayoutedRows,
        leftTitle: "新しい回",
        rightTitle: "前の回",
      }).content,
    );
  });

  it("比較のExcelでは確定回に今の文字設定を当ててから出す", () => {
    const view = transferBreakdown(db, projectId);
    const savedRightRows = view.rows.map((row) =>
      row.rowKind === "detail"
        ? {
            ...row,
            partName: "EVﾋﾟｯﾄ床",
            nameLower: "EVﾋﾟｯﾄ床 ｱﾙﾐﾄﾞｱ",
            descriptionLower: "ﾎﾟﾘｻﾙﾌｧｲﾄﾞ系 15*10",
            unit: "ヶ所",
          }
        : row,
    );
    const settings = {
      ...view.settings,
      nameWidth: "full",
      replacements: [{ from: "*", to: "×" }],
      unitReplacements: [{ from: "ヶ所", to: "か所" }],
    };
    const convertedRightRows = applyTextSettingsToRows(
      relayoutBreakdownRows(savedRightRows, settings),
      settings,
    );
    const actual = buildExport(
      "excelCompare",
      view.rows,
      settings,
      "港区計画",
      {
        rows: savedRightRows,
        leftTitle: "新しい回",
        rightTitle: "前の回",
      },
    );
    const expected = buildExport(
      "excelCompare",
      view.rows,
      settings,
      "港区計画",
      {
        rows: convertedRightRows,
        leftTitle: "新しい回",
        rightTitle: "前の回",
      },
    );

    expect(actual.content).toEqual(expected.content);
  });
});
