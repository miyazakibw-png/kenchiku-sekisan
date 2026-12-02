import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { AppDatabase } from "../db";
import {
  calcSheetDefinitions,
  detailChangeLogs,
  mDetails,
  projectAggregateDetails,
  projectAggregateRuns,
} from "../db/schema";
import type {
  Detail,
  DetailChangeLog,
  DetailSnapshot,
  MasterOptions,
  NewSetDetailInput,
  SaveDetailsRequest,
  SyncDetailsResult,
} from "../../shared/types";
import { DETAIL_NUMBER_DECIMALS } from "../../shared/detailNumber";
import {
  listProjectBasicMasters,
  listProjectSubjects,
} from "./projectMasterService";

/**
 * 修正履歴に残す画面。
 * 基本マスターや明細マスター画面の保存（自動保存を含む）は残さない。
 */
export const RECORDED_ORIGINS = ["集計書兼工事マスター", "セット明細"];

/** 明細番号は小数2桁に丸めて保持する */
export function normalizeDetailNumber(value: number | null): number | null {
  if (value === null || Number.isNaN(value)) return null;
  return Number(value.toFixed(DETAIL_NUMBER_DECIMALS));
}

/** 修正履歴に残す項目だけ取り出す（並び順や更新日時は履歴に出さない） */
export function snapshotOf(row: {
  detailNumber: number | null;
  materialCategory: string;
  partName: string;
  name: string;
  descriptionUpper: string;
  descriptionLower: string;
  unit: string;
  remarksUpper: string;
  remarksLower: string;
  estimateDisplay: string;
  isActive: boolean;
}): DetailSnapshot {
  return {
    detailNumber: row.detailNumber,
    materialCategory: row.materialCategory,
    partName: row.partName,
    name: row.name,
    descriptionUpper: row.descriptionUpper,
    descriptionLower: row.descriptionLower,
    unit: row.unit,
    remarksUpper: row.remarksUpper,
    remarksLower: row.remarksLower,
    estimateDisplay: row.estimateDisplay,
    isActive: row.isActive,
  };
}

/** 明細番号も文字も入っていない行かどうか（履歴に残す価値が無い行） */
export function isEmptySnapshot(snapshot: DetailSnapshot | null): boolean {
  if (snapshot === null) return true;
  if (snapshot.detailNumber !== null) return false;
  return [
    snapshot.materialCategory,
    snapshot.partName,
    snapshot.name,
    snapshot.descriptionUpper,
    snapshot.descriptionLower,
    snapshot.unit,
    snapshot.remarksUpper,
    snapshot.remarksLower,
    snapshot.estimateDisplay,
  ].every((text) => text.trim() === "");
}

/** 修正前と修正後で違う項目（画面で赤文字にする欄） */
export function changedFieldsOf(
  before: DetailSnapshot | null,
  after: DetailSnapshot | null,
): (keyof DetailSnapshot)[] {
  if (before === null || after === null) return [];
  return (Object.keys(after) as (keyof DetailSnapshot)[]).filter(
    (key) => before[key] !== after[key],
  );
}

function parseSnapshot(text: string): DetailSnapshot | null {
  if (text === "") return null;
  const parsed: unknown = JSON.parse(text);
  return parsed as DetailSnapshot;
}

/** 修正履歴一覧（新しい修正が上）。物件専用は projectId、基本マスターは null */
export function listDetailChangeLogs(
  db: AppDatabase,
  projectId: number | null = null,
): DetailChangeLog[] {
  return db
    .select()
    .from(detailChangeLogs)
    .where(
      and(
        projectId === null
          ? isNull(detailChangeLogs.projectId)
          : eq(detailChangeLogs.projectId, projectId),
        inArray(detailChangeLogs.origin, RECORDED_ORIGINS),
      ),
    )
    .orderBy(desc(detailChangeLogs.changedAt), desc(detailChangeLogs.id))
    .all()
    .map((row) => {
      const before = parseSnapshot(row.beforeJson);
      const after = parseSnapshot(row.afterJson);
      return {
        id: row.id,
        changedAt: row.changedAt,
        scope: row.scope,
        projectId: row.projectId,
        subjectId: row.subjectId,
        detailId: row.detailId,
        changeKind: row.changeKind as DetailChangeLog["changeKind"],
        origin: row.origin,
        before,
        after,
        changedFields: changedFieldsOf(before, after),
      };
    });
}

/** projectId を渡すと、その工事が持っているマスター（無い種類は基本マスター）を返す */
export function listMasterOptions(
  db: AppDatabase,
  projectId: number | null = null,
): MasterOptions {
  const masters = listProjectBasicMasters(db, projectId);
  return {
    subjects: listProjectSubjects(db, projectId),
    materialCategories: masters.materialCategories.map((row, index) => ({
      id: row.id,
      code: String(row.id),
      name: row.name,
      displayOrder: index,
    })),
    units: masters.units.map((row, index) => ({
      id: row.id,
      name: row.name,
      displayOrder: index,
    })),
    formworkCategories: masters.formworkCategories.map((row) => ({
      id: row.id,
      name: row.name,
    })),
    pickupParts: masters.pickupParts.map((row) => ({
      id: row.id,
      name: row.name,
      note: row.note,
    })),
    aggregationParts: masters.aggregationParts.map((row) => ({
      id: row.id,
      name: row.name,
      note: row.note,
    })),
    calcSheets: db
      .select({
        id: calcSheetDefinitions.id,
        key: calcSheetDefinitions.key,
        name: calcSheetDefinitions.name,
      })
      .from(calcSheetDefinitions)
      .orderBy(asc(calcSheetDefinitions.displayOrder))
      .all(),
  };
}

/** 物件専用（工事マスター）は projectId を渡す。基本マスターは null */
function scopeCondition(projectId: number | null) {
  return projectId === null
    ? and(eq(mDetails.scope, "basic"), isNull(mDetails.projectId))
    : and(eq(mDetails.scope, "project"), eq(mDetails.projectId, projectId));
}

export function listDetails(
  db: AppDatabase,
  subjectId: number,
  projectId: number | null = null,
): Detail[] {
  return db
    .select()
    .from(mDetails)
    .where(and(eq(mDetails.subjectId, subjectId), scopeCondition(projectId)))
    .orderBy(asc(mDetails.displayOrder), asc(mDetails.id))
    .all();
}

/**
 * 集計書兼工事マスターに出ている明細を返す（マスター呼出の「工事マスター（明細）」用）。
 * 物件専用の明細マスター（基本マスターの複製）は「基本マスター（明細）」側で呼び出す。
 */
export function listProjectDetailsInUse(
  db: AppDatabase,
  subjectId: number,
  projectId: number,
): Detail[] {
  // 集計は工種科目をまたぐことがあるので、工事の明細は全科目分を引けるようにする
  const projectRows = db
    .select()
    .from(mDetails)
    .where(scopeCondition(projectId))
    .all();
  const projectById = new Map(projectRows.map((row) => [row.id, row]));
  // 集計は基本マスターのIDで残ることがあるので、複製元IDからも工事の明細を引けるようにする
  const projectBySource = new Map<number, Detail>();
  // 元の明細が消えていても呼び出せるように、明細番号と名称からも引けるようにする
  const projectByText = new Map<string, Detail>();
  for (const row of projectRows) {
    if (row.sourceDetailId !== null)
      projectBySource.set(row.sourceDetailId, row);
    const key = `${row.subjectId}\u0001${row.detailNumber ?? ""}\u0001${row.name}`;
    if (!projectByText.has(key)) projectByText.set(key, row);
  }

  // 集計書兼工事マスターは最新の集計結果を出しているので、呼出も最新の集計に揃える
  const latestRun = db
    .select({ id: projectAggregateRuns.id })
    .from(projectAggregateRuns)
    .where(eq(projectAggregateRuns.projectId, projectId))
    .orderBy(desc(projectAggregateRuns.id))
    .limit(1)
    .all();
  const aggregated =
    latestRun.length === 0
      ? []
      : db
          .select()
          .from(projectAggregateDetails)
          .where(
            and(
              eq(projectAggregateDetails.runId, latestRun[0].id),
              eq(projectAggregateDetails.subjectId, subjectId),
            ),
          )
          .orderBy(asc(projectAggregateDetails.id))
          .all();

  const result: Detail[] = [];
  const seen = new Set<string>();
  const push = (row: Detail) => {
    const key = [
      row.detailNumber ?? "",
      row.materialCategory,
      row.partName,
      row.name,
      row.descriptionUpper,
      row.descriptionLower,
      row.unit,
      row.remarksUpper,
      row.remarksLower,
    ].join("\u0001");
    if (seen.has(key)) return;
    seen.add(key);
    result.push(row);
  };

  // 集計書兼工事マスターに出ている明細（部位ごとに1件）
  for (const item of aggregated) {
    const textKey = `${item.subjectId ?? subjectId}\u0001${item.detailNumber ?? ""}\u0001${item.name}`;
    const found =
      (item.sourceDetailId === null
        ? undefined
        : (projectById.get(item.sourceDetailId) ??
          projectBySource.get(item.sourceDetailId))) ??
      projectByText.get(textKey);
    // 元の明細が見つからなくても、集計書に出ている明細は必ず呼び出せるようにする
    const source: Detail = found ?? {
      id: item.sourceDetailId ?? 0,
      subjectId: item.subjectId ?? subjectId,
      detailNumber: item.detailNumber,
      materialCategory: item.materialCategory,
      partNumber: item.partNumber,
      partName: item.partName,
      name: item.name,
      descriptionUpper: item.descriptionUpper,
      descriptionLower: item.descriptionLower,
      unit: item.unit,
      remarksUpper: item.remarksUpper,
      remarksLower: item.remarksLower,
      estimateDisplay: item.estimateDisplay,
      displayOrder: 0,
      isActive: true,
      scope: "project",
      projectId,
      sourceDetailId: null,
    };
    push({
      ...source,
      subjectId: item.subjectId ?? source.subjectId,
      detailNumber: item.detailNumber,
      materialCategory: item.materialCategory,
      partNumber: item.partNumber,
      partName: item.partName,
      name: item.name,
      descriptionUpper: item.descriptionUpper,
      descriptionLower: item.descriptionLower,
      unit: item.unit,
      remarksUpper: item.remarksUpper,
      remarksLower: item.remarksLower,
      estimateDisplay: item.estimateDisplay,
    });
  }

  // 集計書兼工事マスターと同じ並び（部位→明細）
  return result.sort(
    (a, b) =>
      (a.partNumber ?? Number.MAX_SAFE_INTEGER) -
        (b.partNumber ?? Number.MAX_SAFE_INTEGER) ||
      a.partName.localeCompare(b.partName) ||
      (a.detailNumber ?? Number.MAX_SAFE_INTEGER) -
        (b.detailNumber ?? Number.MAX_SAFE_INTEGER) ||
      a.displayOrder - b.displayOrder ||
      a.id - b.id,
  );
}

/**
 * 工事を作ったときに基本マスターの明細を物件専用へ複製する。
 * 物件側で自由に直せるようにコピーし、複製元IDだけ残して大元への同期に使う。
 * すでに複製済みの明細は増えた分だけ取り込み、中身が違う行は基本マスターの内容に戻す。
 */
export function copyBasicDetailsToProject(
  db: AppDatabase,
  projectId: number,
): { copied: number; removed: number; restored: number } {
  const removed = removeDuplicateProjectDetails(db, projectId);
  const source = db
    .select()
    .from(mDetails)
    .where(scopeCondition(null))
    .orderBy(
      asc(mDetails.subjectId),
      asc(mDetails.displayOrder),
      asc(mDetails.id),
    )
    .all();
  if (source.length === 0) return { copied: 0, removed, restored: 0 };
  const already = new Set(
    db
      .select()
      .from(mDetails)
      .where(scopeCondition(projectId))
      .all()
      .map((row) => row.sourceDetailId)
      .filter((id): id is number => id !== null),
  );
  const restored = restoreProjectDetailsFromBasic(db, projectId);
  const rows = source.filter((row) => !already.has(row.id));
  if (rows.length === 0) return { copied: 0, removed, restored };
  db.transaction((tx) => {
    rows.forEach((row) => {
      tx.insert(mDetails)
        .values({
          subjectId: row.subjectId,
          detailNumber: row.detailNumber,
          materialCategory: row.materialCategory,
          // 部位は工事側で入れる。基本マスターの内容は持ち込まない
          partName: "",
          name: row.name,
          descriptionUpper: row.descriptionUpper,
          descriptionLower: row.descriptionLower,
          unit: row.unit,
          remarksUpper: row.remarksUpper,
          remarksLower: row.remarksLower,
          estimateDisplay: row.estimateDisplay,
          displayOrder: row.displayOrder,
          isActive: row.isActive,
          scope: "project",
          projectId,
          sourceDetailId: row.id,
        })
        .run();
    });
  });
  return { copied: rows.length, removed, restored };
}

/**
 * 物件専用の明細マスターを基本マスターの複製に戻す。
 * 集計書兼工事マスターの内容が混ざった行を元の内容へ戻し、直した件数を返す。
 */
function restoreProjectDetailsFromBasic(
  db: AppDatabase,
  projectId: number,
): number {
  const basicById = new Map(
    db
      .select()
      .from(mDetails)
      .where(scopeCondition(null))
      .all()
      .map((row) => [row.id, row]),
  );
  const targets = db
    .select()
    .from(mDetails)
    .where(scopeCondition(projectId))
    .all()
    .flatMap((row) => {
      const basic =
        row.sourceDetailId === null
          ? undefined
          : basicById.get(row.sourceDetailId);
      if (basic === undefined) return [];
      const values = {
        detailNumber: basic.detailNumber,
        materialCategory: basic.materialCategory,
        partName: "",
        name: basic.name,
        descriptionUpper: basic.descriptionUpper,
        descriptionLower: basic.descriptionLower,
        unit: basic.unit,
        remarksUpper: basic.remarksUpper,
        remarksLower: basic.remarksLower,
        estimateDisplay: basic.estimateDisplay,
        isActive: basic.isActive,
      };
      const same =
        row.detailNumber === values.detailNumber &&
        row.materialCategory === values.materialCategory &&
        row.partName === values.partName &&
        row.name === values.name &&
        row.descriptionUpper === values.descriptionUpper &&
        row.descriptionLower === values.descriptionLower &&
        row.unit === values.unit &&
        row.remarksUpper === values.remarksUpper &&
        row.remarksLower === values.remarksLower &&
        row.estimateDisplay === values.estimateDisplay &&
        row.isActive === values.isActive;
      return same ? [] : [{ id: row.id, values }];
    });
  if (targets.length === 0) return 0;
  db.transaction((tx) => {
    targets.forEach((target) => {
      tx.update(mDetails)
        .set({ ...target.values, updatedAt: new Date().toISOString() })
        .where(eq(mDetails.id, target.id))
        .run();
    });
  });
  return targets.length;
}

/**
 * 二重に複製されてしまった物件専用の明細を取り除く。
 * 同じ複製元から作られた行が複数ある場合、最初の1行だけ残す。
 */
export function removeDuplicateProjectDetails(
  db: AppDatabase,
  projectId: number,
): number {
  const rows = db
    .select()
    .from(mDetails)
    .where(scopeCondition(projectId))
    .orderBy(asc(mDetails.id))
    .all();
  const seen = new Set<number>();
  const extra: number[] = [];
  rows.forEach((row) => {
    const source = row.sourceDetailId;
    if (source === null) return;
    if (seen.has(source)) {
      extra.push(row.id);
      return;
    }
    seen.add(source);
  });
  if (extra.length === 0) return 0;
  db.transaction((tx) => {
    extra.forEach((id) => {
      tx.delete(mDetails).where(eq(mDetails.id, id)).run();
    });
  });
  return extra.length;
}

/**
 * 物件専用マスターで直した明細を大元（基本マスター）へ反映する。
 * 複製元がある行は上書き、物件で新しく作った行は基本マスターの末尾へ追加する。
 */
export function syncProjectDetailsToBasic(
  db: AppDatabase,
  projectId: number,
  subjectId: number,
): SyncDetailsResult {
  const rows = listDetails(db, subjectId, projectId);
  let updated = 0;
  let added = 0;
  db.transaction((tx) => {
    const basic = tx.select().from(mDetails).where(scopeCondition(null)).all();
    const basicById = new Map(basic.map((row) => [row.id, row]));
    let nextOrder =
      basic
        .filter((row) => row.subjectId === subjectId)
        .reduce((max, row) => Math.max(max, row.displayOrder), -1) + 1;
    rows.forEach((row) => {
      const values = {
        subjectId,
        detailNumber: row.detailNumber,
        materialCategory: row.materialCategory,
        // 部位は工事ごとに決めるもの。基本マスターへは持ち込まない
        partName: "",
        name: row.name,
        descriptionUpper: row.descriptionUpper,
        descriptionLower: row.descriptionLower,
        unit: row.unit,
        remarksUpper: row.remarksUpper,
        remarksLower: row.remarksLower,
        estimateDisplay: row.estimateDisplay,
        isActive: row.isActive,
        updatedAt: new Date().toISOString(),
      };
      if (row.sourceDetailId !== null && basicById.has(row.sourceDetailId)) {
        tx.update(mDetails)
          .set(values)
          .where(eq(mDetails.id, row.sourceDetailId))
          .run();
        updated += 1;
        return;
      }
      const createdId = Number(
        tx
          .insert(mDetails)
          .values({
            ...values,
            displayOrder: nextOrder,
            scope: "basic",
            projectId: null,
          })
          .run().lastInsertRowid,
      );
      nextOrder += 1;
      tx.update(mDetails)
        .set({ sourceDetailId: createdId })
        .where(eq(mDetails.id, row.id))
        .run();
      added += 1;
    });
  });
  return { updated, added };
}

/**
 * 明細マスター画面の一括保存。
 * 画面の行順をそのまま display_order として採番し、削除行を物理削除する。
 * Undoで復活した行（IDを持つが既にDBに無い行）は同じIDで再作成する。
 */
export function saveDetails(
  db: AppDatabase,
  request: SaveDetailsRequest,
): Detail[] {
  const { subjectId, rows, deletedIds } = request;
  const projectId = request.projectId ?? null;
  const origin = request.origin ?? "明細マスター画面";
  const recordHistory = RECORDED_ORIGINS.includes(origin);
  const scope = projectId === null ? "basic" : "project";
  const existing = new Map(
    listDetails(db, subjectId, projectId).map((row) => [row.id, row]),
  );
  db.transaction((tx) => {
    const log = (
      detailId: number | null,
      changeKind: DetailChangeLog["changeKind"],
      before: DetailSnapshot | null,
      after: DetailSnapshot | null,
    ): void => {
      if (!recordHistory) return;
      // 中身の無い行（自動保存で入る空行など）は履歴に残さない
      if (isEmptySnapshot(before) && isEmptySnapshot(after)) return;
      tx.insert(detailChangeLogs)
        .values({
          scope,
          projectId,
          subjectId,
          detailId,
          changeKind,
          origin,
          beforeJson: before === null ? "" : JSON.stringify(before),
          afterJson: after === null ? "" : JSON.stringify(after),
        })
        .run();
    };
    if (deletedIds.length > 0) {
      deletedIds.forEach((id) => {
        const before = existing.get(id);
        if (before) log(id, "delete", snapshotOf(before), null);
      });
      tx.delete(mDetails).where(inArray(mDetails.id, deletedIds)).run();
    }
    rows.forEach((row, index) => {
      const values = {
        subjectId,
        scope: projectId === null ? "basic" : "project",
        projectId,
        detailNumber: normalizeDetailNumber(row.detailNumber),
        materialCategory: row.materialCategory,
        // 明細マスターは部位を持たない（部位は集計書兼工事マスターだけが持つ）
        partName: "",
        name: row.name,
        descriptionUpper: row.descriptionUpper,
        descriptionLower: row.descriptionLower,
        unit: row.unit,
        remarksUpper: row.remarksUpper,
        remarksLower: row.remarksLower,
        estimateDisplay: row.estimateDisplay,
        isActive: row.isActive,
        displayOrder: index,
      };
      const after = snapshotOf(values);
      if (row.id === null) {
        const createdId = Number(
          tx.insert(mDetails).values(values).run().lastInsertRowid,
        );
        log(createdId, "add", null, after);
        return;
      }
      const before = existing.get(row.id);
      const updated = tx
        .update(mDetails)
        .set({ ...values, updatedAt: new Date().toISOString() })
        .where(eq(mDetails.id, row.id))
        .run();
      if (updated.changes === 0) {
        tx.insert(mDetails)
          .values({ ...values, id: row.id })
          .run();
      }
      if (!before) {
        log(row.id, "add", null, after);
        return;
      }
      const beforeSnapshot = snapshotOf(before);
      if (changedFieldsOf(beforeSnapshot, after).length > 0) {
        log(row.id, "edit", beforeSnapshot, after);
      }
    });
  });
  return listDetails(db, subjectId, projectId);
}

/** 集計書兼工事マスターから、物件専用の明細を1件登録する */
export function addProjectDetail(
  db: AppDatabase,
  projectId: number,
  input: NewSetDetailInput,
): Detail {
  const displayOrder =
    (db
      .select({ displayOrder: mDetails.displayOrder })
      .from(mDetails)
      .where(
        and(
          eq(mDetails.scope, "project"),
          eq(mDetails.projectId, projectId),
          eq(mDetails.subjectId, input.subjectId),
        ),
      )
      .orderBy(desc(mDetails.displayOrder), desc(mDetails.id))
      .get()?.displayOrder ?? -1) + 1;
  const values = {
    subjectId: input.subjectId,
    scope: "project",
    projectId,
    detailNumber: normalizeDetailNumber(input.detailNumber),
    materialCategory: input.materialCategory,
    partName: "",
    name: input.name,
    descriptionUpper: input.descriptionUpper,
    descriptionLower: input.descriptionLower,
    unit: input.unit,
    remarksUpper: input.remarksUpper,
    remarksLower: input.remarksLower,
    estimateDisplay: input.estimateDisplay,
    displayOrder,
    isActive: true,
    sourceDetailId: null,
  };
  const id = db.transaction((tx) => {
    const createdId = Number(
      tx.insert(mDetails).values(values).run().lastInsertRowid,
    );
    tx.insert(detailChangeLogs)
      .values({
        scope: "project",
        projectId,
        subjectId: input.subjectId,
        detailId: createdId,
        changeKind: "add",
        origin: "集計書兼工事マスター",
        beforeJson: "",
        afterJson: JSON.stringify(snapshotOf(values)),
      })
      .run();
    return createdId;
  });
  const created = listDetails(db, input.subjectId, projectId).find(
    (detail) => detail.id === id,
  );
  if (!created) throw new Error("工事マスターに明細を登録できませんでした");
  return created;
}
