import { and, asc, eq, isNull } from "drizzle-orm";
import type { AppDatabase } from "../db";
import {
  detailChangeLogs,
  mDetails,
  mFinishAssemblies,
  mFinishAssemblyItems,
  projectEstimateRows,
  projectFrameSheets,
  projectGeneralSheets,
  projectPitSheets,
  projectRoomFinishes,
  projectRoomSheets,
  projectAggregateDetails,
} from "../db/schema";
import type {
  AddDetailToSetsRequest,
  AddDetailToSetsResult,
  AssemblyItem,
  AssemblyMasterOptions,
  AssemblyScope,
  DetailSnapshot,
  FinishAssembly,
  NewSetDetailInput,
  SaveAssemblyRequest,
  SaveAssemblyResult,
} from "../../shared/types";
import { assemblyHead, assemblyItemSubjectId } from "../../shared/assemblyItem";
import { assemblySignature } from "../../shared/assemblySignature";
import type { CalcDetail, CalcLine, CalcSet } from "../../core/room/calcSheet";
import {
  addSetRow,
  calcDetail,
  calcLine,
  isEmptyDetail,
  normalizeSets,
  syncLines,
  withAutoEstimateDisplay,
} from "../../core/room/calcSheet";
import {
  addProjectDetail,
  changedFieldsOf,
  listMasterOptions,
  normalizeDetailNumber,
  snapshotOf,
} from "./detailService";
import { listProjectSubjects } from "./projectMasterService";

/** セット明細1行を修正履歴の形にする（有効欄はセットには無いので常に有効とする） */
function itemSnapshot(item: AssemblyItem): DetailSnapshot {
  return snapshotOf({ ...item, isActive: true });
}

function toScope(value: string): AssemblyScope {
  return value === "project" ? "project" : "basic";
}

export function listAssemblyMasterOptions(
  db: AppDatabase,
): AssemblyMasterOptions {
  return listMasterOptions(db);
}

/**
 * 仕上明細セットの一覧。
 * projectId を指定すると当該物件のセットのみ、省略時は基本セットのみを返す。
 */
export function listAssemblies(
  db: AppDatabase,
  projectId: number | null = null,
): FinishAssembly[] {
  const rows = db
    .select()
    .from(mFinishAssemblies)
    .where(
      projectId === null
        ? and(
            eq(mFinishAssemblies.scope, "basic"),
            isNull(mFinishAssemblies.projectId),
          )
        : eq(mFinishAssemblies.projectId, projectId),
    )
    .orderBy(asc(mFinishAssemblies.displayOrder), asc(mFinishAssemblies.id))
    .all();

  return rows.map((row) => ({
    id: row.id,
    scope: toScope(row.scope),
    projectId: row.projectId,
    setPartNumber: row.setPartNumber,
    setPartName: row.setPartName,
    note: row.note,
    displayOrder: row.displayOrder,
    items: listItems(db, row.id),
  }));
}

function listItems(db: AppDatabase, assemblyId: number): AssemblyItem[] {
  return db
    .select()
    .from(mFinishAssemblyItems)
    .where(eq(mFinishAssemblyItems.assemblyId, assemblyId))
    .orderBy(
      asc(mFinishAssemblyItems.displayOrder),
      asc(mFinishAssemblyItems.id),
    )
    .all()
    .map((item) => ({
      id: item.id,
      sourceDetailId: item.sourceDetailId,
      subjectId: item.subjectId,
      partNumber: item.partNumber,
      detailNumber: item.detailNumber,
      materialCategory: item.materialCategory,
      partName: item.partName,
      name: item.name,
      descriptionUpper: item.descriptionUpper,
      descriptionLower: item.descriptionLower,
      unit: item.unit,
      remarksUpper: item.remarksUpper,
      remarksLower: item.remarksLower,
      estimateDisplay: item.estimateDisplay,
      formula: item.formula,
      coefficient: item.coefficient,
      note: item.note === 1,
    }));
}

/**
 * 明細マスターから1明細を写し取ってセットの構成明細を作る。
 * 明細マスターは呼び出して入力するための一方通行なので、参照ではなく内容を複製する。
 */
export function buildItemFromDetail(
  db: AppDatabase,
  detailId: number,
): AssemblyItem {
  const detail = db
    .select()
    .from(mDetails)
    .where(eq(mDetails.id, detailId))
    .get();
  if (!detail) throw new Error(`明細が見つかりません: id=${detailId}`);
  return {
    id: null,
    sourceDetailId: detail.id,
    subjectId: detail.subjectId,
    partNumber: null,
    detailNumber: detail.detailNumber,
    materialCategory: detail.materialCategory,
    partName: detail.partName,
    name: detail.name,
    descriptionUpper: detail.descriptionUpper,
    descriptionLower: detail.descriptionLower,
    unit: detail.unit,
    remarksUpper: detail.remarksUpper,
    remarksLower: detail.remarksLower,
    estimateDisplay: detail.estimateDisplay,
    formula: "",
    coefficient: 1,
  };
}

/**
 * セット1件の保存。構成明細は画面の並び順で洗い替えする。
 * 保存後に内容が完全一致する別セットがある場合は統合候補として返す（統合するかは利用者が決める）。
 */
export function saveAssembly(
  db: AppDatabase,
  request: SaveAssemblyRequest,
): SaveAssemblyResult {
  if (request.items.length === 0) {
    throw new Error("セットには最低1明細が必要です");
  }
  const before = request.id === null ? [] : getAssembly(db, request.id).items;
  const id = db.transaction((tx) => {
    let assemblyId = request.id;
    const values = {
      // 一覧・参照用にセット名として先頭の通常明細の名称を保持する
      assemblyName: assemblyHead(request.items)?.name ?? "",
      scope: request.scope,
      projectId: request.scope === "project" ? request.projectId : null,
      setPartNumber: request.setPartNumber ?? null,
      setPartName: request.setPartName ?? "",
      note: request.note,
    };
    if (assemblyId === null) {
      const maxOrder = tx
        .select({ displayOrder: mFinishAssemblies.displayOrder })
        .from(mFinishAssemblies)
        .all()
        .reduce((max, r) => Math.max(max, r.displayOrder), -1);
      const result = tx
        .insert(mFinishAssemblies)
        .values({ ...values, displayOrder: maxOrder + 1 })
        .run();
      assemblyId = Number(result.lastInsertRowid);
    } else {
      tx.update(mFinishAssemblies)
        .set({ ...values, updatedAt: new Date().toISOString() })
        .where(eq(mFinishAssemblies.id, assemblyId))
        .run();
      tx.delete(mFinishAssemblyItems)
        .where(eq(mFinishAssemblyItems.assemblyId, assemblyId))
        .run();
    }
    // セット明細で直した内容は修正履歴に残す（明細マスター画面の保存は残さない）
    const logKind = (
      item: AssemblyItem,
      changeKind: "add" | "edit" | "delete",
      beforeSnapshot: DetailSnapshot | null,
      afterSnapshot: DetailSnapshot | null,
    ): void => {
      if (item.note === true) return;
      tx.insert(detailChangeLogs)
        .values({
          scope: values.scope,
          projectId: values.projectId,
          subjectId: item.subjectId,
          detailId: item.sourceDetailId,
          changeKind,
          origin: "セット明細",
          beforeJson:
            beforeSnapshot === null ? "" : JSON.stringify(beforeSnapshot),
          afterJson:
            afterSnapshot === null ? "" : JSON.stringify(afterSnapshot),
        })
        .run();
    };
    before.slice(request.items.length).forEach((item) => {
      logKind(item, "delete", itemSnapshot(item), null);
    });
    request.items.forEach((item, index) => {
      const old = before[index];
      const after = itemSnapshot(item);
      if (!old) logKind(item, "add", null, after);
      else if (changedFieldsOf(itemSnapshot(old), after).length > 0)
        logKind(item, "edit", itemSnapshot(old), after);
      tx.insert(mFinishAssemblyItems)
        .values({
          assemblyId,
          sourceDetailId: item.sourceDetailId,
          subjectId: item.subjectId,
          partNumber: item.partNumber,
          detailNumber: item.detailNumber,
          materialCategory: item.materialCategory,
          partName: item.partName,
          name: item.name,
          descriptionUpper: item.descriptionUpper,
          descriptionLower: item.descriptionLower,
          unit: item.unit,
          remarksUpper: item.remarksUpper,
          remarksLower: item.remarksLower,
          estimateDisplay: item.estimateDisplay,
          // セット明細は計算式を持たない（式は計算書ごとに入れる）
          formula: "",
          coefficient: item.coefficient,
          note: item.note === true ? 1 : 0,
          displayOrder: index,
        })
        .run();
    });
    return assemblyId;
  });

  const assembly = getAssembly(db, id);
  let syncedSets = 0;
  if (request.propagate === true) {
    if (request.applyToAllSets === true) {
      syncedSets += applyItemChangesToOtherAssemblies(
        db,
        assembly,
        before,
        request.items,
      );
    }
    syncedSets += propagateAssemblyToSheets(db, assembly);
  }
  return { assembly, duplicateOf: findDuplicate(db, assembly), syncedSets };
}

/** 1明細だけの照合キー（同じ明細を使っている他のセットを探すために使う） */
function itemKey(item: AssemblyItem): string {
  return assemblySignature([item]);
}

/**
 * 直した明細を、その明細を使っている同じ物件の他のセットにも反映する。
 * （直したセットだけ変える場合は呼ばない）
 */
function applyItemChangesToOtherAssemblies(
  db: AppDatabase,
  assembly: FinishAssembly,
  before: AssemblyItem[],
  after: AssemblyItem[],
): number {
  const changes = new Map<string, AssemblyItem>();
  after.forEach((item, index) => {
    const old = before[index];
    if (!old) return;
    const key = itemKey(old);
    if (key !== itemKey(item)) changes.set(key, item);
  });
  if (changes.size === 0) return 0;

  let synced = 0;
  listAssemblies(db, assembly.projectId).forEach((other) => {
    if (other.id === assembly.id) return;
    let changed = false;
    const items = other.items.map((item) => {
      const replacement = changes.get(itemKey(item));
      if (!replacement) return item;
      changed = true;
      return {
        ...replacement,
        id: item.id,
        sourceDetailId: item.sourceDetailId,
      };
    });
    if (!changed) return;
    const saved = saveAssembly(db, {
      id: other.id,
      scope: other.scope,
      projectId: other.projectId,
      setPartNumber: other.setPartNumber,
      setPartName: other.setPartName,
      note: other.note,
      items,
    });
    synced += propagateAssemblyToSheets(db, saved.assembly);
  });
  return synced;
}

/** 物件の計算書（部屋・軸組・汎用）を1つの形で扱う */
function projectSheetTables(): (
  | typeof projectRoomSheets
  | typeof projectFrameSheets
  | typeof projectGeneralSheets
  | typeof projectPitSheets
)[] {
  return [
    projectRoomSheets,
    projectFrameSheets,
    projectGeneralSheets,
    projectPitSheets,
  ];
}

type ProjectSheetTable = ReturnType<typeof projectSheetTables>[number];

type ProjectSheetRecord = {
  id: number;
  estimateRowId: number;
  lowerJson: string;
};

function projectSheetTableForSource(
  sourceKind: string,
): ProjectSheetTable | null {
  switch (sourceKind) {
    case "room":
      return projectRoomSheets;
    case "frame":
      return projectFrameSheets;
    case "general":
      return projectGeneralSheets;
    case "pit":
    case "area":
      return projectPitSheets;
    default:
      return null;
  }
}

/** 集計の evaluateRowSheets と同じ行・計算書だけを対象にする */
function liveSheets(
  db: AppDatabase,
  projectId: number,
): { table: ProjectSheetTable; sheet: ProjectSheetRecord }[] {
  const rows = db
    .select()
    .from(projectEstimateRows)
    .where(eq(projectEstimateRows.projectId, projectId))
    .orderBy(asc(projectEstimateRows.displayOrder), asc(projectEstimateRows.id))
    .all();
  const sheetsByEstimateRow = (
    table: ProjectSheetTable,
  ): Map<number, ProjectSheetRecord> =>
    new Map(
      db
        .select()
        .from(table)
        .where(eq(table.projectId, projectId))
        .all()
        .map((sheet): [number, ProjectSheetRecord] => [
          sheet.estimateRowId,
          {
            id: sheet.id,
            estimateRowId: sheet.estimateRowId,
            lowerJson: sheet.lowerJson,
          },
        ]),
    );
  const roomSheets = sheetsByEstimateRow(projectRoomSheets);
  const frameSheets = sheetsByEstimateRow(projectFrameSheets);
  const generalSheets = sheetsByEstimateRow(projectGeneralSheets);
  const pitSheets = sheetsByEstimateRow(projectPitSheets);

  return rows.flatMap((row) => {
    if (row.rowType === "subtotal") return [];
    const selected: {
      table: ProjectSheetTable;
      sheet: ProjectSheetRecord | undefined;
    } =
      row.calcType === "frame"
        ? { table: projectFrameSheets, sheet: frameSheets.get(row.id) }
        : row.calcType === "general"
          ? { table: projectGeneralSheets, sheet: generalSheets.get(row.id) }
          : row.calcType === "pit" || row.calcType === "area"
            ? { table: projectPitSheets, sheet: pitSheets.get(row.id) }
            : { table: projectRoomSheets, sheet: roomSheets.get(row.id) };
    return selected.sheet
      ? [{ table: selected.table, sheet: selected.sheet }]
      : [];
  });
}

function parseSets(lowerJson: string): CalcSet[] {
  try {
    const parsed: unknown = JSON.parse(lowerJson);
    return Array.isArray(parsed) ? normalizeSets(parsed as CalcSet[]) : [];
  } catch {
    return [];
  }
}

/** セット明細マスターの1明細を、計算書の明細行の形にする */
function toCalcDetail(
  item: AssemblyItem,
  base: CalcDetail | undefined,
): CalcDetail {
  return calcDetail({
    ...(base ?? {}),
    sourceDetailId: item.sourceDetailId,
    subjectId: assemblyItemSubjectId(item),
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
    coefficient: item.coefficient,
    note: item.note === true,
  });
}

function rawContentKey(value: {
  subjectId: number | null;
  materialCategory: string;
  partNumber: number | null;
  partName: string;
  detailNumber: number | null;
  name: string;
  descriptionUpper: string;
  descriptionLower: string;
  unit: string;
  remarksUpper: string;
  remarksLower: string;
  estimateDisplay: string;
}): string {
  return JSON.stringify([
    value.subjectId,
    value.materialCategory.trim(),
    value.partNumber,
    value.partName.trim(),
    value.detailNumber,
    value.name.trim(),
    value.descriptionUpper.trim(),
    value.descriptionLower.trim(),
    value.unit.trim(),
    value.remarksUpper.trim(),
    value.remarksLower.trim(),
    value.estimateDisplay.trim(),
  ]);
}

function hasSameFollowingDetail(
  following:
    | Pick<CalcDetail, "sourceDetailId" | "name" | "unit">
    | Pick<AssemblyItem, "sourceDetailId" | "name" | "unit">,
  added: Pick<AssemblyItem, "sourceDetailId" | "name" | "unit">,
): boolean {
  if (following.sourceDetailId !== null && added.sourceDetailId !== null)
    return following.sourceDetailId === added.sourceDetailId;
  return (
    following.name.trim() === added.name.trim() &&
    following.unit.trim() === added.unit.trim()
  );
}

/**
 * 集計で選んだ計算書明細の直下へ、同じ明細を使う全セットに追加明細を入れる。
 * 計算書と工事専用セットだけを対象にし、基本セットや他の集計ソースは変更しない。
 */
export function addDetailToSets(
  db: AppDatabase,
  request: AddDetailToSetsRequest,
): Pick<
  AddDetailToSetsResult,
  "sheetSets" | "assemblies" | "skipped" | "registered"
> {
  const targetDetails = db
    .select()
    .from(projectAggregateDetails)
    .where(
      and(
        eq(projectAggregateDetails.runId, request.runId),
        eq(projectAggregateDetails.masterKey, request.masterKey),
      ),
    )
    .all();
  const keys = new Set<string>();
  const tracedSheets = new Map<
    string,
    { table: ProjectSheetTable; sheet: ProjectSheetRecord } | null
  >();

  targetDetails.forEach((row) => {
    if (
      row.estimateRowId === null ||
      !["room", "frame", "general", "pit", "area"].includes(row.sourceKind)
    )
      return;
    const trace = row.traceId.split(":");
    if (
      trace.length !== 3 ||
      Number(trace[0]) !== row.estimateRowId ||
      trace[1] === "" ||
      trace[2] === ""
    )
      return;

    const table = projectSheetTableForSource(row.sourceKind);
    if (!table) return;
    const sheetKey = `${row.sourceKind}:${row.estimateRowId}`;
    if (!tracedSheets.has(sheetKey)) {
      const sheet = db
        .select()
        .from(table)
        .where(
          and(
            eq(table.projectId, request.projectId),
            eq(table.estimateRowId, row.estimateRowId),
          ),
        )
        .get();
      tracedSheets.set(
        sheetKey,
        sheet
          ? {
              table,
              sheet: {
                id: sheet.id,
                estimateRowId: sheet.estimateRowId,
                lowerJson: sheet.lowerJson,
              },
            }
          : null,
      );
    }
    const located = tracedSheets.get(sheetKey);
    if (!located) return;
    const set = parseSets(located.sheet.lowerJson).find(
      (item) => item.id === trace[1],
    );
    const detail = set?.details.find((item) => item.id === trace[2]);
    if (!detail || detail.note === true) return;
    keys.add(rawContentKey(detail));
  });

  if (keys.size === 0)
    throw new Error(
      "計算書のセットにある明細ではありません（転記入力表・雑金物・家具・手入力の行には足せません）",
    );

  const hasDetailId = request.detailId !== undefined;
  const hasNewDetail = request.newDetail !== undefined;
  if (hasDetailId === hasNewDetail)
    throw new Error("既存明細か新しい明細のどちらかを指定してください");
  if (!Number.isFinite(request.coefficient))
    throw new Error("掛け率を数字で入力してください");

  let detailId: number;
  let registered = false;
  if (request.newDetail !== undefined) {
    const input: NewSetDetailInput = request.newDetail;
    if (input.name.trim() === "") throw new Error("名称を入れてください");
    if (
      !listProjectSubjects(db, request.projectId).some(
        (subject) => subject.id === input.subjectId,
      )
    )
      throw new Error("工種科目を選んでください");
    if (input.detailNumber !== null && !Number.isFinite(input.detailNumber))
      throw new Error("明細IDを確認してください");
    const normalizedNumber = normalizeDetailNumber(input.detailNumber);
    const matchingDetail = db
      .select()
      .from(mDetails)
      .where(
        and(
          eq(mDetails.scope, "project"),
          eq(mDetails.projectId, request.projectId),
          eq(mDetails.subjectId, input.subjectId),
          eq(mDetails.isActive, true),
        ),
      )
      .all()
      .find(
        (detail) =>
          detail.detailNumber === normalizedNumber &&
          detail.materialCategory === input.materialCategory &&
          detail.name === input.name &&
          detail.descriptionUpper === input.descriptionUpper &&
          detail.descriptionLower === input.descriptionLower &&
          detail.unit === input.unit &&
          detail.remarksUpper === input.remarksUpper &&
          detail.remarksLower === input.remarksLower &&
          detail.estimateDisplay === input.estimateDisplay,
      );
    if (matchingDetail) {
      detailId = matchingDetail.id;
    } else {
      detailId = addProjectDetail(db, request.projectId, input).id;
      registered = true;
    }
  } else {
    const masterDetail = db
      .select()
      .from(mDetails)
      .where(eq(mDetails.id, request.detailId!))
      .get();
    if (
      !masterDetail ||
      masterDetail.scope !== "project" ||
      masterDetail.projectId !== request.projectId
    )
      throw new Error("工事マスターの明細を選んでください");
    detailId = request.detailId!;
  }

  const addedItem = {
    ...buildItemFromDetail(db, detailId),
    coefficient: request.coefficient,
    ...(request.partNumber !== undefined
      ? { partNumber: request.partNumber }
      : {}),
    ...(request.partName !== undefined ? { partName: request.partName } : {}),
  };
  const addedAssemblyItem = {
    ...addedItem,
    estimateDisplay: withAutoEstimateDisplay(toCalcDetail(addedItem, undefined))
      .estimateDisplay,
  };
  let sheetSets = 0;
  let assemblies = 0;
  let skipped = 0;

  projectSheetTables().forEach((table) => {
    db.select()
      .from(table)
      .where(eq(table.projectId, request.projectId))
      .all()
      .forEach((sheet) => {
        const sets = parseSets(sheet.lowerJson);
        let sheetChanged = false;
        const nextSets = sets.map((set) => {
          let nextSet = set;
          let setChanged = false;
          for (let index = set.details.length - 1; index >= 0; index -= 1) {
            const detail = nextSet.details[index];
            if (detail.note === true || !keys.has(rawContentKey(detail)))
              continue;
            const following = nextSet.details[index + 1];
            if (following && hasSameFollowingDetail(following, addedItem)) {
              skipped += 1;
              continue;
            }
            nextSet = addSetRow(nextSet, index + 1);
            nextSet.details[index + 1] = withAutoEstimateDisplay(
              toCalcDetail(addedItem, undefined),
            );
            setChanged = true;
          }
          if (setChanged) {
            sheetChanged = true;
            sheetSets += 1;
          }
          return nextSet;
        });
        if (!sheetChanged) return;
        db.update(table)
          .set({
            lowerJson: JSON.stringify(nextSets),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(table.id, sheet.id))
          .run();
      });
  });

  listAssemblies(db, request.projectId)
    .filter((assembly) => assembly.scope === "project")
    .forEach((assembly) => {
      let items = [...assembly.items];
      let changed = false;
      for (let index = assembly.items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        if (item.note === true) continue;
        if (
          !keys.has(
            rawContentKey({
              ...item,
              subjectId: assemblyItemSubjectId(item),
            }),
          )
        )
          continue;
        const following = items[index + 1];
        if (following && hasSameFollowingDetail(following, addedAssemblyItem)) {
          skipped += 1;
          continue;
        }
        items.splice(index + 1, 0, { ...addedAssemblyItem });
        changed = true;
      }
      if (!changed) return;
      saveAssembly(db, {
        id: assembly.id,
        scope: "project",
        projectId: request.projectId,
        setPartNumber: assembly.setPartNumber,
        setPartName: assembly.setPartName,
        note: assembly.note,
        items,
        propagate: false,
      });
      assemblies += 1;
    });

  return { sheetSets, assemblies, skipped, registered };
}

/** マスターの明細とつき合わせる行か（空行・科目なしの行はマスターに無い） */
function isMasterRow(detail: CalcDetail): boolean {
  return (
    !isEmptyDetail(detail) && detail.subjectId !== null && detail.note !== true
  );
}

function isNoteRow(detail: CalcDetail): boolean {
  return (
    detail.note === true &&
    [
      detail.name,
      detail.partName,
      detail.descriptionUpper,
      detail.descriptionLower,
    ].some((value) => value.trim() !== "")
  );
}

function isAssemblyRow(detail: CalcDetail): boolean {
  return isMasterRow(detail) || isNoteRow(detail);
}

/** 同じ明細かを見分ける目印（明細マスターのID。無いものは名称で見る） */
function rowKeyOf(value: {
  sourceDetailId: number | null;
  name: string;
  note?: boolean;
  descriptionLower: string;
  descriptionUpper: string;
  partName: string;
}): string {
  if (value.note === true) {
    return `note:${[
      value.name,
      value.descriptionLower,
      value.descriptionUpper,
      value.partName,
    ]
      .map((part) => part.trim())
      .join("\u001f")}`;
  }
  return value.sourceDetailId === null
    ? `n:${value.name.trim()}`
    : `d:${value.sourceDetailId}`;
}

/**
 * マスターの明細と計算書の明細行を、位置ではなく中身で対応させる。
 * 同じ明細どうしを先に結び付け、残った分は前後の並びの中で順に対応させるので、
 * マスターに1行足しても計算書の他の行（と付いている計算式）が入れ替わらない。
 */
function matchItemsToRows(
  items: AssemblyItem[],
  rows: { detail: CalcDetail; index: number }[],
): Map<number, number> {
  const anchors = new Map<number, number>();
  let cursor = 0;
  items.forEach((item, itemIndex) => {
    for (let position = cursor; position < rows.length; position += 1) {
      if (rowKeyOf(rows[position].detail) !== rowKeyOf(item)) continue;
      anchors.set(itemIndex, position);
      cursor = position + 1;
      break;
    }
  });
  // 結び付かなかった分は、前後の結び付いた行に挟まれた区間ごとに順で対応させる
  const matched = new Map(anchors);
  const takenRows = new Set(anchors.values());
  let itemFrom = 0;
  let rowFrom = 0;
  [...anchors.keys(), items.length].forEach((anchorItem) => {
    const anchorRow = anchors.get(anchorItem) ?? rows.length;
    const freeRows: number[] = [];
    for (let row = rowFrom; row < anchorRow; row += 1) {
      if (!takenRows.has(row)) freeRows.push(row);
    }
    let at = 0;
    for (let item = itemFrom; item < anchorItem; item += 1) {
      if (anchors.has(item)) continue;
      if (items[item].note === true) continue;
      while (
        freeRows[at] !== undefined &&
        rows[freeRows[at]].detail.note === true
      )
        at += 1;
      const row = freeRows[at];
      at += 1;
      if (row !== undefined) matched.set(item, row);
    }
    itemFrom = anchorItem + 1;
    rowFrom = anchorRow + 1;
  });
  return matched;
}

/**
 * セット明細マスターの明細を、計算書のセットへ当てはめる。
 * 空行はその位置のまま残し、同じ明細どうしを突き合わせるので、
 * マスターで行を足しても計算書の明細と計算式の組み合わせが入れ替わらない。
 */
function applyItemsToSet(
  items: AssemblyItem[],
  set: CalcSet,
): { details: CalcDetail[]; lines: CalcLine[] } {
  const rows = set.details
    .map((detail, index) => ({ detail, index }))
    .filter((row) => isAssemblyRow(row.detail));
  const matched = matchItemsToRows(items, rows);
  const itemOfRow = new Map<number, number>();
  matched.forEach((position, itemIndex) => {
    itemOfRow.set(rows[position].index, itemIndex);
  });

  const details: CalcDetail[] = [];
  const lines: CalcLine[] = [];
  let next = 0;
  // マスターで増えた明細は、その明細の前に来る行の手前へ入れる
  const pushNewItems = (before: number): void => {
    for (; next < before; next += 1) {
      if (matched.has(next)) continue;
      details.push(toCalcDetail(items[next], undefined));
      lines.push(calcLine());
    }
  };
  set.details.forEach((detail, index) => {
    const line = set.lines[index] ?? calcLine();
    if (!isAssemblyRow(detail)) {
      details.push(detail);
      lines.push(line);
      return;
    }
    const itemIndex = itemOfRow.get(index);
    if (itemIndex === undefined && isNoteRow(detail)) {
      details.push(detail);
      lines.push(line);
      return;
    }
    // マスターから消えた明細は計算書からも消す
    if (itemIndex === undefined) return;
    pushNewItems(itemIndex);
    details.push(toCalcDetail(items[itemIndex], detail));
    lines.push(line);
    next = itemIndex + 1;
  });
  pushNewItems(items.length);
  return { details, lines: syncLines(details, lines) };
}

/**
 * セット明細マスターで直した内容を、そのセットを使っている計算書へ連動させる。
 * 計算式はそのまま残し、明細の文字と掛け率だけを合わせる。
 */
export function propagateAssemblyToSheets(
  db: AppDatabase,
  assembly: FinishAssembly,
): number {
  if (assembly.projectId === null) return 0;
  let synced = 0;
  projectSheetTables().forEach((table) => {
    db.select()
      .from(table)
      .where(eq(table.projectId, assembly.projectId as number))
      .all()
      .forEach((sheet) => {
        const sets = parseSets(sheet.lowerJson);
        let changed = false;
        sets.forEach((set) => {
          if (set.assemblyId !== assembly.id) return;
          const applied = applyItemsToSet(assembly.items, set);
          set.details = applied.details;
          set.lines = applied.lines;
          if (assembly.setPartName.trim() !== "") {
            set.partNumber = assembly.setPartNumber;
            set.partName = assembly.setPartName;
          }
          changed = true;
          synced += 1;
        });
        if (!changed) return;
        db.update(table)
          .set({
            lowerJson: JSON.stringify(sets),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(table.id, sheet.id))
          .run();
      });
  });
  return synced;
}

/** 計算書の1セットを、セット明細マスターの構成明細に写し取る */
function itemsOfCalcSet(set: CalcSet): AssemblyItem[] {
  if (!set.details.some(isMasterRow)) return [];
  return set.details.filter(isAssemblyRow).map((detail) => {
    const note = detail.note === true;
    return {
      id: null,
      sourceDetailId: detail.sourceDetailId,
      subjectId: note ? (detail.subjectId ?? 0) : (detail.subjectId as number),
      partNumber: detail.partNumber,
      detailNumber: detail.detailNumber,
      materialCategory: detail.materialCategory,
      partName: detail.partName,
      name: detail.name,
      descriptionUpper: detail.descriptionUpper,
      descriptionLower: detail.descriptionLower,
      unit: detail.unit,
      remarksUpper: detail.remarksUpper,
      remarksLower: detail.remarksLower,
      estimateDisplay: detail.estimateDisplay,
      formula: "",
      coefficient: detail.coefficient,
      note,
    };
  });
}

/**
 * 計算書に組まれたセットを、この物件の仕上明細セットマスターへ自動登録する。
 * 同じ構成のセットは1件にまとめ、計算書側にはマスターのIDを控えて連動できるようにする。
 * 計算書は部屋ごとに独立しているので、計算書で直してもマスターや他室は書き換えない。
 * （直したセットは同じ内容のセットへつなぎ直すか、無ければ新しいセットとして登録する）
 */
export function syncAssembliesFromSheets(
  db: AppDatabase,
  projectId: number,
): number {
  const assemblies = listAssemblies(db, projectId);
  const byKey = new Map(
    assemblies.map((assembly) => [
      assemblyKey(
        assembly.items,
        assembly.setPartNumber,
        assembly.setPartName,
      ),
      assembly,
    ]),
  );
  const emptyPartBySignature = new Map(
    assemblies
      .filter(
        (assembly) =>
          assembly.setPartNumber === null && assembly.setPartName === "",
      )
      .map((assembly) => [assemblySignature(assembly.items), assembly]),
  );
  let added = 0;
  liveSheets(db, projectId).forEach(({ table, sheet }) => {
    const sets = parseSets(sheet.lowerJson);
    let changed = false;
    sets.forEach((set) => {
      const items = itemsOfCalcSet(set);
      if (items.length === 0) return;
      const signature = assemblySignature(items);
      const setPartNumber = set.partNumber ?? null;
      const setPartName = set.partName.trim();
      const key = assemblyKey(items, setPartNumber, setPartName);
      let assembly = byKey.get(key);
      if (!assembly && (setPartNumber !== null || setPartName !== "")) {
        const emptyPartAssembly = emptyPartBySignature.get(signature);
        if (emptyPartAssembly) {
          db.update(mFinishAssemblies)
            .set({
              setPartNumber,
              setPartName,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(mFinishAssemblies.id, emptyPartAssembly.id))
            .run();
          byKey.delete(
            assemblyKey(
              emptyPartAssembly.items,
              emptyPartAssembly.setPartNumber,
              emptyPartAssembly.setPartName,
            ),
          );
          assembly = {
            ...emptyPartAssembly,
            setPartNumber,
            setPartName,
          };
          byKey.set(key, assembly);
          emptyPartBySignature.delete(signature);
        }
      }
      if (!assembly) {
        assembly = saveAssembly(db, {
          id: null,
          scope: "project",
          projectId,
          setPartNumber,
          setPartName,
          note: "",
          items,
        }).assembly;
        db.update(mFinishAssemblies)
          .set({ autoRegistered: 1 })
          .where(eq(mFinishAssemblies.id, assembly.id))
          .run();
        byKey.set(key, assembly);
        if (setPartNumber === null && setPartName === "") {
          emptyPartBySignature.set(signature, assembly);
        }
        added += 1;
      }
      if (set.assemblyId !== assembly.id) {
        set.assemblyId = assembly.id;
        changed = true;
      }
    });
    if (!changed) return;
    db.update(table)
      .set({
        lowerJson: JSON.stringify(sets),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(table.id, sheet.id))
      .run();
  });
  tidyAutoAssemblies(db, projectId);
  return added;
}

/**
 * 自動登録した物件セットを片付ける。
 * 中身が同じものは1件へまとめ、どの計算書でも使わなくなったものは消す。
 */
export function tidyAutoAssemblies(db: AppDatabase, projectId: number): number {
  mergeDuplicateAutoAssemblies(db, projectId);
  return removeUnusedAutoAssemblies(db, projectId);
}

/** 計算書から自動登録した物件セットのIDを集める */
function autoAssemblyIds(db: AppDatabase, projectId: number): Set<number> {
  return new Set(
    db
      .select()
      .from(mFinishAssemblies)
      .where(
        and(
          eq(mFinishAssemblies.projectId, projectId),
          eq(mFinishAssemblies.autoRegistered, 1),
        ),
      )
      .all()
      .map((row) => row.id),
  );
}

/**
 * 中身がまったく同じ物件セットが複数ある場合、1件へまとめる（使う側の控えを付け替える）。
 * 付け替えで使われなくなった自動登録のセットは、この後の片付けで消える。
 */
function mergeDuplicateAutoAssemblies(
  db: AppDatabase,
  projectId: number,
): number {
  const auto = autoAssemblyIds(db, projectId);
  const keepByKey = new Map<string, number>();
  const remap = new Map<number, number>();
  listAssemblies(db, projectId).forEach((assembly) => {
    const key = assemblyKey(
      assembly.items,
      assembly.setPartNumber,
      assembly.setPartName,
    );
    const keep = keepByKey.get(key);
    if (keep === undefined) keepByKey.set(key, assembly.id);
    else if (auto.has(assembly.id)) remap.set(assembly.id, keep);
  });
  if (remap.size === 0) return 0;
  projectSheetTables().forEach((table) => {
    db.select()
      .from(table)
      .where(eq(table.projectId, projectId))
      .all()
      .forEach((sheet) => {
        const sets = parseSets(sheet.lowerJson);
        let changed = false;
        sets.forEach((set) => {
          const keep =
            typeof set.assemblyId === "number"
              ? remap.get(set.assemblyId)
              : undefined;
          if (keep === undefined) return;
          set.assemblyId = keep;
          changed = true;
        });
        if (!changed) return;
        db.update(table)
          .set({
            lowerJson: JSON.stringify(sets),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(table.id, sheet.id))
          .run();
      });
  });
  remap.forEach((keep, from) => {
    db.update(projectRoomFinishes)
      .set({ finishAssemblyId: keep })
      .where(eq(projectRoomFinishes.finishAssemblyId, from))
      .run();
  });
  return remap.size;
}

/** 現在の計算書内容と部屋仕上が使用する物件セットのIDを集める */
function usedAssemblyIds(db: AppDatabase, projectId: number): Set<number> {
  const usedKeys = new Set<string>();
  liveSheets(db, projectId).forEach(({ sheet }) => {
    parseSets(sheet.lowerJson).forEach((set) => {
      const items = itemsOfCalcSet(set);
      if (items.length === 0) return;
      usedKeys.add(
        assemblyKey(items, set.partNumber ?? null, set.partName.trim()),
      );
    });
  });
  const used = new Set<number>();
  const matchedKeys = new Set<string>();
  // 重複セットはmergeDuplicateAutoAssembliesが一覧の先頭へ寄せるため、キーごとに1件だけ残す。
  listAssemblies(db, projectId).forEach((assembly) => {
    const key = assemblyKey(
      assembly.items,
      assembly.setPartNumber,
      assembly.setPartName,
    );
    if (!usedKeys.has(key) || matchedKeys.has(key)) return;
    matchedKeys.add(key);
    used.add(assembly.id);
  });
  db.select()
    .from(projectRoomFinishes)
    .where(eq(projectRoomFinishes.projectId, projectId))
    .all()
    .forEach((finish) => {
      if (finish.finishAssemblyId !== null) used.add(finish.finishAssemblyId);
    });
  return used;
}

/**
 * 計算書から自動登録した物件セットのうち、どの計算書でも使わなくなったものを片付ける。
 * 人が作った（自動登録でない）セットと基本セットは消さない。
 */
function removeUnusedAutoAssemblies(
  db: AppDatabase,
  projectId: number,
): number {
  const used = usedAssemblyIds(db, projectId);
  const stale = db
    .select()
    .from(mFinishAssemblies)
    .where(
      and(
        eq(mFinishAssemblies.projectId, projectId),
        eq(mFinishAssemblies.autoRegistered, 1),
      ),
    )
    .all()
    .filter((row) => !used.has(row.id));
  stale.forEach((row) => {
    db.delete(mFinishAssemblyItems)
      .where(eq(mFinishAssemblyItems.assemblyId, row.id))
      .run();
    db.delete(mFinishAssemblies).where(eq(mFinishAssemblies.id, row.id)).run();
  });
  return stale.length;
}

/** 内容（構成明細の並びと文字）が完全一致する別セットを探す */
function findDuplicate(
  db: AppDatabase,
  assembly: FinishAssembly,
): FinishAssembly | null {
  const key = assemblyKey(
    assembly.items,
    assembly.setPartNumber,
    assembly.setPartName,
  );
  return (
    listAssemblies(db, assembly.projectId).find(
      (other) =>
        other.id !== assembly.id &&
        assemblyKey(other.items, other.setPartNumber, other.setPartName) ===
          key,
    ) ?? null
  );
}

function assemblyKey(
  items: AssemblyItem[],
  setPartNumber: number | null,
  setPartName: string,
): string {
  return `${assemblySignature(items)}\u001d${setPartNumber ?? ""}\u001f${setPartName.trim()}`;
}

export function getAssembly(db: AppDatabase, id: number): FinishAssembly {
  const row = db
    .select()
    .from(mFinishAssemblies)
    .where(eq(mFinishAssemblies.id, id))
    .get();
  if (!row) throw new Error(`仕上明細セットが見つかりません: id=${id}`);
  return {
    id: row.id,
    scope: toScope(row.scope),
    projectId: row.projectId,
    setPartNumber: row.setPartNumber,
    setPartName: row.setPartName,
    note: row.note,
    displayOrder: row.displayOrder,
    items: listItems(db, row.id),
  };
}

/**
 * 内容が同じになった2つのセットを1つへ統合する。
 * 計算書など参照している側を残す側へ付け替えてから、重複したセットを取り除く。
 * （工事専用マスターからの任意削除は誤操作防止のため設けない）
 */
export function mergeAssemblies(
  db: AppDatabase,
  keepId: number,
  mergedId: number,
): FinishAssembly {
  if (keepId === mergedId) return getAssembly(db, keepId);
  const survivingId = db.transaction((tx) => {
    const keep = tx
      .select({ id: mFinishAssemblies.id })
      .from(mFinishAssemblies)
      .where(eq(mFinishAssemblies.id, keepId))
      .get();
    const merged = tx
      .select({
        id: mFinishAssemblies.id,
        projectId: mFinishAssemblies.projectId,
      })
      .from(mFinishAssemblies)
      .where(eq(mFinishAssemblies.id, mergedId))
      .get();
    if (!keep) return merged?.id ?? keepId;
    if (!merged) return keepId;

    projectSheetTables().forEach((table) => {
      const sheets =
        merged.projectId === null
          ? tx.select().from(table).all()
          : tx
              .select()
              .from(table)
              .where(eq(table.projectId, merged.projectId))
              .all();
      sheets.forEach((sheet) => {
        const sets = parseSets(sheet.lowerJson);
        let changed = false;
        sets.forEach((set) => {
          if (set.assemblyId !== mergedId) return;
          set.assemblyId = keepId;
          changed = true;
        });
        if (!changed) return;
        tx.update(table)
          .set({
            lowerJson: JSON.stringify(sets),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(table.id, sheet.id))
          .run();
      });
    });
    tx.update(projectRoomFinishes)
      .set({ finishAssemblyId: keepId })
      .where(eq(projectRoomFinishes.finishAssemblyId, mergedId))
      .run();
    tx.delete(mFinishAssemblies)
      .where(eq(mFinishAssemblies.id, mergedId))
      .run();
    return keepId;
  });
  return getAssembly(db, survivingId);
}

/** 全物件共通の基本セットだけを削除する（工事専用セットは削除しない）。 */
export function deleteAssembly(db: AppDatabase, id: number): void {
  db.transaction((tx) => {
    const row = tx
      .select({
        scope: mFinishAssemblies.scope,
        projectId: mFinishAssemblies.projectId,
      })
      .from(mFinishAssemblies)
      .where(eq(mFinishAssemblies.id, id))
      .get();
    if (!row) throw new Error(`仕上明細セットが見つかりません: id=${id}`);
    if (row.scope !== "basic" || row.projectId !== null) {
      throw new Error("工事専用の仕上明細セットは削除できません");
    }
    tx.delete(mFinishAssemblies)
      .where(eq(mFinishAssemblies.id, id))
      .run();
  });
}

/**
 * 積算入力時に組まれた物件セットを、全物件共通の基本セットへ昇格（複製）する。
 */
export function promoteAssemblyToBasic(
  db: AppDatabase,
  id: number,
): FinishAssembly {
  const source = getAssembly(db, id);
  const { assembly } = saveAssembly(db, {
    id: null,
    scope: "basic",
    projectId: null,
    setPartNumber: source.setPartNumber,
    setPartName: source.setPartName,
    note: source.note,
    items: source.items.map((item) => ({ ...item, id: null })),
  });
  db.update(mFinishAssemblies)
    .set({ sourceAssemblyId: source.id })
    .where(eq(mFinishAssemblies.id, assembly.id))
    .run();
  return getAssembly(db, assembly.id);
}
