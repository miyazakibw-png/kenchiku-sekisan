import { and, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import {
  appSettings,
  projectEstimateRows,
  projectFittings,
  projectRoomSheets,
} from "../db/schema";
import type {
  Fitting,
  LowerTemplateKind,
  RoomSheet,
  SaveRoomSheetRequest,
  SheetOption,
} from "../../shared/types";
import { DEFAULT_DEDUCTION_LIMIT } from "../../core/room/shape";
import {
  lowerFromTemplate,
  parseLowerTemplate,
} from "../../core/room/lowerTemplate";
import { listFittings } from "./fittingService";

const LOWER_TEMPLATE_KEYS: Record<LowerTemplateKind, string> = {
  room: "roomLowerTemplate",
  pit: "pitLowerTemplate",
  frame: "frameLowerTemplate",
  general: "generalLowerTemplate",
};

const EMPTY_SHAPE = '{"edges":[]}';

function toSheet(row: typeof projectRoomSheets.$inferSelect): RoomSheet {
  return {
    id: row.id,
    projectId: row.projectId,
    estimateRowId: row.estimateRowId,
    shapeJson: row.shapeJson,
    fittingsJson: row.fittingsJson,
    ceilingJson: row.ceilingJson,
    ceilingCodesJson: row.ceilingCodesJson,
    lowerJson: row.lowerJson,
    traceJson: row.traceJson,
    ceilingHeight: row.ceilingHeight,
    note: row.note,
  };
}

/**
 * この工事にある部屋計算書の一覧（他の計算書の上段を写すときの選択に出す）。
 * 部屋名は 部位Ⅱ＋半角スペース＋部位Ⅲ。
 */
export function listRoomSheets(
  db: AppDatabase,
  projectId: number,
): SheetOption[] {
  const rows = db
    .select({
      estimateRowId: projectRoomSheets.estimateRowId,
      part2: projectEstimateRows.part2,
      part3: projectEstimateRows.part3,
      displayOrder: projectEstimateRows.displayOrder,
    })
    .from(projectRoomSheets)
    .innerJoin(
      projectEstimateRows,
      eq(projectRoomSheets.estimateRowId, projectEstimateRows.id),
    )
    .where(eq(projectRoomSheets.projectId, projectId))
    .orderBy(projectEstimateRows.displayOrder)
    .all();

  return rows.map((row) => ({
    estimateRowId: row.estimateRowId,
    roomName: `${row.part2} ${row.part3}`.trim(),
  }));
}

/** 部屋計算書を開く。まだ無ければ部位別入力表の行から作る（天井高さも引き継ぐ） */
export function getRoomSheet(
  db: AppDatabase,
  estimateRowId: number,
): RoomSheet {
  const existing = db
    .select()
    .from(projectRoomSheets)
    .where(eq(projectRoomSheets.estimateRowId, estimateRowId))
    .get();
  if (existing) return toSheet(existing);

  const estimateRow = db
    .select()
    .from(projectEstimateRows)
    .where(eq(projectEstimateRows.id, estimateRowId))
    .get();
  if (!estimateRow)
    throw new Error(`部位別入力表の行が見つかりません: ${estimateRowId}`);

  const created = db
    .insert(projectRoomSheets)
    .values({
      projectId: estimateRow.projectId,
      estimateRowId,
      shapeJson: EMPTY_SHAPE,
      // 新しい計算書の下段は全物件共通の初期状態（見出し行＋部位）で始める
      lowerJson: JSON.stringify(
        lowerFromTemplate(parseLowerTemplate(getLowerTemplate(db, "room"))),
      ),
      ceilingHeight: estimateRow.ceilingHeight,
    })
    .returning()
    .get();
  return toSheet(created);
}

/** 保存。天井高さは部位別入力表と相互連動させる */
export function saveRoomSheet(
  db: AppDatabase,
  request: SaveRoomSheetRequest,
): RoomSheet {
  const saved = db.transaction((tx) => {
    const row = tx
      .update(projectRoomSheets)
      .set({
        shapeJson: request.shapeJson,
        fittingsJson: request.fittingsJson,
        ceilingJson: request.ceilingJson,
        ...(request.ceilingCodesJson === undefined
          ? {}
          : { ceilingCodesJson: request.ceilingCodesJson }),
        lowerJson: request.lowerJson,
        ...(request.traceJson === undefined
          ? {}
          : { traceJson: request.traceJson }),
        ceilingHeight: request.ceilingHeight,
        note: request.note,
      })
      .where(eq(projectRoomSheets.id, request.id))
      .returning()
      .get();

    const estimateRow = tx
      .select({ ceilingHeight: projectEstimateRows.ceilingHeight })
      .from(projectEstimateRows)
      .where(eq(projectEstimateRows.id, row.estimateRowId))
      .get();
    tx.update(projectEstimateRows)
      .set({
        ceilingHeight: request.ceilingHeight,
        ...(estimateRow !== undefined &&
        estimateRow.ceilingHeight !== request.ceilingHeight
          ? { ceilingHeightFormula: "" }
          : {}),
      })
      .where(eq(projectEstimateRows.id, row.estimateRowId))
      .run();

    return row;
  });
  return toSheet(saved);
}

/**
 * 計算書で使った記号が建具表に無ければ登録する（積算入力からの登録なので建具表の末尾へ入る）。
 * 既にある記号は建具表側を正として上書きしない。
 * overwrite のときだけ、計算書で直接入れた寸法を建具表へ反映させる。
 */
export function registerRoomFitting(
  db: AppDatabase,
  projectId: number,
  fitting: {
    symbol: string;
    width: number | null;
    height: number | null;
    sillHeight: number | null;
  },
  overwrite = false,
  estimateRowId: number | null = null,
): Fitting[] {
  const symbol = fitting.symbol.trim();
  if (symbol === "") throw new Error("建具記号を入力してください");
  const existing = db
    .select()
    .from(projectFittings)
    .where(
      and(
        eq(projectFittings.projectId, projectId),
        eq(projectFittings.symbol, symbol),
      ),
    )
    .get();
  if (!existing) {
    const last = db
      .select({ displayOrder: projectFittings.displayOrder })
      .from(projectFittings)
      .where(eq(projectFittings.projectId, projectId))
      .orderBy(desc(projectFittings.displayOrder))
      .get();
    db.insert(projectFittings)
      .values({
        projectId,
        symbol,
        width: fitting.width,
        height: fitting.height,
        sillHeight: fitting.sillHeight,
        fromEstimate: 1,
        sourceEstimateRowId: estimateRowId,
        displayOrder: (last?.displayOrder ?? -1) + 1,
      })
      .run();
  } else if (overwrite) {
    db.update(projectFittings)
      .set({
        width: fitting.width,
        height: fitting.height,
        sillHeight: fitting.sillHeight,
      })
      .where(eq(projectFittings.id, existing.id))
      .run();
  }
  return listFittings(db, projectId);
}

/** 取り合いの欠除：この面積以下は差し引かない */
export function getDeductionLimit(db: AppDatabase): number {
  const row = db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "deductionLimit"))
    .get();
  const value = row ? Number(row.valueJson) : Number.NaN;
  return Number.isFinite(value) ? value : DEFAULT_DEDUCTION_LIMIT;
}

/** 計算書の下段の初期状態（JSON。未保存なら null） */
export function getLowerTemplate(
  db: AppDatabase,
  kind: LowerTemplateKind,
): string | null {
  const row = db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, LOWER_TEMPLATE_KEYS[kind]))
    .get();
  return row ? row.valueJson : null;
}

export function saveLowerTemplate(
  db: AppDatabase,
  kind: LowerTemplateKind,
  json: string,
): string {
  db.insert(appSettings)
    .values({ key: LOWER_TEMPLATE_KEYS[kind], valueJson: json })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson: json },
    })
    .run();
  return json;
}

export function saveDeductionLimit(db: AppDatabase, limit: number): number {
  db.insert(appSettings)
    .values({ key: "deductionLimit", valueJson: String(limit) })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson: String(limit) },
    })
    .run();
  return limit;
}
