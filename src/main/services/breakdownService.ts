/**
 * 内訳書。
 * 集計書兼工事マスター（最新の集計）から変換転記して内訳書の行を作り、提出の回ごとに保存する。
 * 1回目は確定するまで何度転記しても1回目。確定すると次の転記は2回目になる。
 */

import { asc, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import {
  appSettings,
  projectBreakdownRows,
  projectBreakdownSettings,
  projectBreakdownVersions,
} from "../db/schema";
import {
  buildBreakdownRows,
  buildGroupedBreakdownRows,
  collectSubjectOrder,
  collectUnits,
  mergeSubjectOrder,
  DEFAULT_BREAKDOWN_SETTINGS,
  type BreakdownGroupSource,
  type BreakdownSettings,
  type BreakdownSourceItem,
  type BreakdownSubject,
  type TextReplacement,
} from "../../core/breakdown/breakdown";
import {
  aggregateByPart,
  aggregateByRoom,
  type AggregatedItem,
} from "../../core/aggregate/aggregate";
import { detailsToEntries } from "../../core/aggregate/detailEntries";
import { getAggregate, unusedMasterKeys } from "./aggregationService";
import { listEstimateRows } from "./estimateRowService";
import { listProjectSubjects } from "./projectMasterService";
import type {
  AggregateItem,
  BreakdownGrouping,
  BreakdownRowRecord,
  BreakdownSettingsRecord,
  BreakdownVersion,
  BreakdownView,
} from "../../shared/types";

const BREAKDOWN_DEFAULT_SETTINGS_KEY = "breakdownDefaultSettings";

function parseReplacements(json: string): TextReplacement[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const record = entry as { from?: unknown; to?: unknown };
    if (typeof record.from !== "string" || typeof record.to !== "string")
      return [];
    return [{ from: record.from, to: record.to }];
  });
}

function parsePartTitles(json: string): { from: number; title: string }[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const record = entry as { from?: unknown; title?: unknown };
    if (typeof record.from !== "number" || typeof record.title !== "string")
      return [];
    return [{ from: record.from, title: record.title }];
  });
}

function parseNumbers(json: string): number[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((value): value is number => typeof value === "number");
}

function parseStrings(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((value): value is string => typeof value === "string");
}

/** 1ページの明細数。空欄や壊れた値のときは既定の数に戻す */
function pageCount(value: number | null, fallback: number): number {
  if (value === null || !Number.isFinite(value) || value < 1) return fallback;
  return Math.floor(value);
}

function clampDescriptionWidth(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_BREAKDOWN_SETTINGS.descriptionWidth;
  return Math.max(0, Math.min(200, Math.round(value)));
}

function defaultBreakdownSettingsRecord(
  projectId: number,
): BreakdownSettingsRecord {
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

function parseDefaultBreakdownSettings(
  json: string,
  defaults: BreakdownSettingsRecord,
): BreakdownSettingsRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return null;

  const value = parsed as Record<string, unknown>;
  const numberField = (key: string, fallback: number): number => {
    const field = value[key];
    return typeof field === "number" && Number.isFinite(field)
      ? field
      : fallback;
  };
  const stringField = (key: string, fallback: string): string => {
    const field = value[key];
    return typeof field === "string" ? field : fallback;
  };
  const booleanField = (key: string, fallback: boolean): boolean => {
    const field = value[key];
    return typeof field === "boolean" ? field : fallback;
  };
  const arrayField = <T>(key: string, fallback: T[]): T[] => {
    const field = value[key];
    return Array.isArray(field) ? (field as T[]) : fallback;
  };

  return {
    ...defaults,
    layout: numberField("layout", defaults.layout),
    namePattern: numberField("namePattern", defaults.namePattern),
    nameWidth: stringField("nameWidth", defaults.nameWidth),
    descriptionCharWidth: stringField(
      "descriptionCharWidth",
      defaults.descriptionCharWidth,
    ),
    descriptionWidth: numberField(
      "descriptionWidth",
      defaults.descriptionWidth,
    ),
    roundThreshold1: numberField("roundThreshold1", defaults.roundThreshold1),
    roundDecimals1: numberField("roundDecimals1", defaults.roundDecimals1),
    roundThreshold2: numberField("roundThreshold2", defaults.roundThreshold2),
    roundDecimals2: numberField("roundDecimals2", defaults.roundDecimals2),
    roundDecimals3: numberField("roundDecimals3", defaults.roundDecimals3),
    subjectOrder: arrayField("subjectOrder", defaults.subjectOrder),
    replacements: arrayField("replacements", defaults.replacements),
    unitOrder: arrayField("unitOrder", defaults.unitOrder),
    unitReplacements: arrayField("unitReplacements", defaults.unitReplacements),
    partTitlesOn: booleanField("partTitlesOn", defaults.partTitlesOn),
    continuousPages: booleanField("continuousPages", defaults.continuousPages),
    partTitles: arrayField("partTitles", defaults.partTitles),
    detailsPerPage: numberField("detailsPerPage", defaults.detailsPerPage),
    detailsPerPageLater: numberField(
      "detailsPerPageLater",
      defaults.detailsPerPageLater,
    ),
    workCategory: stringField("workCategory", defaults.workCategory),
  };
}

function writeBreakdownSettings(
  db: AppDatabase,
  settings: BreakdownSettingsRecord,
): void {
  db.update(projectBreakdownSettings)
    .set({
      layout: settings.layout,
      namePattern: settings.namePattern,
      nameWidth: settings.nameWidth,
      descriptionCharWidth: settings.descriptionCharWidth,
      descriptionWidth: clampDescriptionWidth(settings.descriptionWidth),
      roundThreshold1: settings.roundThreshold1,
      roundDecimals1: settings.roundDecimals1,
      roundThreshold2: settings.roundThreshold2,
      roundDecimals2: settings.roundDecimals2,
      roundDecimals3: settings.roundDecimals3,
      subjectOrderJson: JSON.stringify(settings.subjectOrder),
      replacementsJson: JSON.stringify(settings.replacements),
      unitOrderJson: JSON.stringify(settings.unitOrder),
      unitReplacementsJson: JSON.stringify(settings.unitReplacements),
      partTitlesOn: settings.partTitlesOn ? 1 : 0,
      continuousPages: settings.continuousPages ? 1 : 0,
      partTitlesJson: JSON.stringify(settings.partTitles),
      detailsPerPage: pageCount(
        settings.detailsPerPage,
        DEFAULT_BREAKDOWN_SETTINGS.detailsPerPage,
      ),
      detailsPerPageLater: pageCount(
        settings.detailsPerPageLater,
        DEFAULT_BREAKDOWN_SETTINGS.detailsPerPageLater,
      ),
      workCategory: settings.workCategory,
    })
    .where(eq(projectBreakdownSettings.projectId, settings.projectId))
    .run();
}

/** 部屋別集計の並びに使う、部位別入力表に出てくる部屋名の順 */
function roomOrderOf(db: AppDatabase, projectId: number): string[] {
  const order: string[] = [];
  listEstimateRows(db, projectId).forEach((row) => {
    const room = row.part3.trim();
    if (room !== "" && !order.includes(room)) order.push(room);
  });
  return order;
}

/** 内訳書の設定。無ければ既定値で作る */
export function getBreakdownSettings(
  db: AppDatabase,
  projectId: number,
): BreakdownSettingsRecord {
  const row = db
    .select()
    .from(projectBreakdownSettings)
    .where(eq(projectBreakdownSettings.projectId, projectId))
    .get();
  if (!row) {
    db.insert(projectBreakdownSettings).values({ projectId }).run();
    const defaults = defaultBreakdownSettingsRecord(projectId);
    const savedDefaults = db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, BREAKDOWN_DEFAULT_SETTINGS_KEY))
      .get();
    if (!savedDefaults) return defaults;

    const copiedDefaults = parseDefaultBreakdownSettings(
      savedDefaults.valueJson,
      defaults,
    );
    if (!copiedDefaults) return defaults;

    writeBreakdownSettings(db, copiedDefaults);
    return getBreakdownSettings(db, projectId);
  }
  return {
    projectId,
    layout: row.layout,
    namePattern: row.namePattern,
    nameWidth: row.nameWidth,
    descriptionCharWidth: row.descriptionCharWidth,
    descriptionWidth: clampDescriptionWidth(row.descriptionWidth),
    roundThreshold1: row.roundThreshold1,
    roundDecimals1: row.roundDecimals1,
    roundThreshold2: row.roundThreshold2,
    roundDecimals2: row.roundDecimals2,
    roundDecimals3: row.roundDecimals3,
    subjectOrder: parseNumbers(row.subjectOrderJson),
    replacements: parseReplacements(row.replacementsJson),
    unitOrder: parseStrings(row.unitOrderJson),
    unitReplacements: parseReplacements(row.unitReplacementsJson),
    partTitlesOn: row.partTitlesOn === 1,
    continuousPages: row.continuousPages === 1,
    partTitles: parsePartTitles(row.partTitlesJson),
    detailsPerPage: pageCount(
      row.detailsPerPage,
      DEFAULT_BREAKDOWN_SETTINGS.detailsPerPage,
    ),
    detailsPerPageLater: pageCount(
      row.detailsPerPageLater,
      DEFAULT_BREAKDOWN_SETTINGS.detailsPerPageLater,
    ),
    workCategory: row.workCategory,
  };
}

export function saveBreakdownSettings(
  db: AppDatabase,
  settings: BreakdownSettingsRecord,
): BreakdownSettingsRecord {
  getBreakdownSettings(db, settings.projectId);
  writeBreakdownSettings(db, settings);
  return getBreakdownSettings(db, settings.projectId);
}

export function saveBreakdownSettingsAsDefault(
  db: AppDatabase,
  projectId: number,
): void {
  const { projectId: _projectId, ...settings } = getBreakdownSettings(
    db,
    projectId,
  );
  void _projectId;
  const valueJson = JSON.stringify(settings);
  db.insert(appSettings)
    .values({ key: BREAKDOWN_DEFAULT_SETTINGS_KEY, valueJson })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson },
    })
    .run();
}

function toCoreSettings(record: BreakdownSettingsRecord): BreakdownSettings {
  return {
    layout: record.layout,
    namePattern: record.namePattern,
    nameWidth: record.nameWidth,
    descriptionCharWidth: record.descriptionCharWidth,
    descriptionWidth: clampDescriptionWidth(record.descriptionWidth),
    roundThreshold1: record.roundThreshold1,
    roundDecimals1: record.roundDecimals1,
    roundThreshold2: record.roundThreshold2,
    roundDecimals2: record.roundDecimals2,
    roundDecimals3: record.roundDecimals3,
    subjectOrder: record.subjectOrder,
    replacements: record.replacements,
    unitOrder: record.unitOrder,
    unitReplacements: record.unitReplacements,
    partTitlesOn: record.partTitlesOn,
    continuousPages: record.continuousPages,
    partTitles: record.partTitles,
    detailsPerPage: record.detailsPerPage,
    detailsPerPageLater: record.detailsPerPageLater,
  };
}

function groupingOf(value: string): BreakdownGrouping {
  return value === "room" || value === "part" ? value : "subject";
}

function toBreakdownVersion(
  row: typeof projectBreakdownVersions.$inferSelect,
): BreakdownVersion {
  return {
    ...row,
    grouping: groupingOf(row.grouping),
    newSubjects: parseNumbers(row.newSubjectsJson ?? "[]"),
  };
}

export function listBreakdownVersions(
  db: AppDatabase,
  projectId: number,
): BreakdownVersion[] {
  return db
    .select()
    .from(projectBreakdownVersions)
    .where(eq(projectBreakdownVersions.projectId, projectId))
    .orderBy(desc(projectBreakdownVersions.round))
    .all()
    .map(toBreakdownVersion);
}

function listRows(db: AppDatabase, versionId: number): BreakdownRowRecord[] {
  return db
    .select()
    .from(projectBreakdownRows)
    .where(eq(projectBreakdownRows.versionId, versionId))
    .orderBy(asc(projectBreakdownRows.displayOrder))
    .all();
}

export function getBreakdown(
  db: AppDatabase,
  projectId: number,
  versionId?: number,
): BreakdownView {
  const settings = getBreakdownSettings(db, projectId);
  const versions = listBreakdownVersions(db, projectId);
  const version = versionId
    ? versions.find((item) => item.id === versionId)
    : versions[0];
  if (!version) return { version: null, rows: [], settings };
  return { version, rows: listRows(db, version.id), settings };
}

/** 工事専用の科目マスター（無ければ基本マスター）を使う */
function subjectList(db: AppDatabase, projectId: number): BreakdownSubject[] {
  return listProjectSubjects(db, projectId).map((subject) => ({
    id: subject.id,
    name: subject.name,
    displayOrder: subject.displayOrder,
  }));
}

/**
 * 集計書兼工事マスターから内訳書へ変換転記する。
 * 未確定の回があればその回を作り直し、無ければ次の回を作る。
 * newRound が true のときは、開いている回を確定してから次の回を作る
 * （確定を押し忘れて転記したとき、上書きではなく新しい回にできる）。
 */
/** 集計書兼工事マスターの1明細 → 内訳書の元 */
function toSourceItem(
  item: AggregateItem | AggregatedItem,
): BreakdownSourceItem {
  return {
    id: "id" in item ? item.id : null,
    masterKey: item.masterKey,
    subjectId: item.subjectId,
    part1: item.part1,
    part2: item.part2,
    partNumber: item.partNumber,
    partName: item.partName,
    name: item.name,
    descriptionUpper: item.descriptionUpper,
    descriptionLower: item.descriptionLower,
    quantity: item.quantity,
    unit: item.unit,
    remarksUpper: item.remarksUpper,
    remarksLower: item.remarksLower,
  };
}

/**
 * 集計書兼工事マスターから内訳書へ変換転記する。
 * 未確定の回があればその回を作り直し、無ければ次の回を作る。
 * newRound が true のときは、開いている回を確定してから次の回を作る
 * （確定を押し忘れて転記したとき、上書きではなく新しい回にできる）。
 * grouping はまとめ方：subject＝科目別（いままで通り）、room＝部屋別集計、part＝部位別集計。
 * runId は集計の回。画面で見ている回と同じ集計から転記するために渡す。
 */
export function transferBreakdown(
  db: AppDatabase,
  projectId: number,
  newRound = false,
  grouping: BreakdownGrouping = "subject",
  runId?: number,
): BreakdownView {
  const aggregate = getAggregate(db, projectId, runId);
  const subjects = subjectList(db, projectId);

  // 部屋別・部位別のまとめのときは、まとめごとの明細を作る
  let groups: BreakdownGroupSource[] | null = null;
  let items: BreakdownSourceItem[];
  if (grouping === "subject") {
    // 不要明細（人が印を付けた明細）は内訳書へ飛ばさない
    items = aggregate.items
      .filter((item) => !item.unused)
      .map(toSourceItem);
  } else {
    const skipPart2 = new Set(
      listProjectSubjects(db, projectId)
        .filter((subject) => subject.skipPart2 === 1)
        .map((subject) => subject.id),
    );
    const detailFirstSubjectIds = new Set(
      listProjectSubjects(db, projectId)
        .filter((subject) => subject.detailFirst === 1)
        .map((subject) => subject.id),
    );
    const unused = unusedMasterKeys(db, projectId);
    const entries = detailsToEntries(aggregate.details);
    const grouped =
      grouping === "room"
        ? aggregateByRoom(
            entries,
            roomOrderOf(db, projectId),
            skipPart2,
            unused,
            detailFirstSubjectIds,
          )
        : aggregateByPart(entries, skipPart2, unused, detailFirstSubjectIds);
    groups = grouped.map((group) => ({
      name: group.label,
      items: group.items
        .filter((item) => !item.unused)
        .map(toSourceItem),
    }));
    items = groups.flatMap((group) => group.items);
  }

  // 集計書で使っている工種科目・単位を自動的に用意する。
  // 並べ替えた並びは物件の設定として残し、2回目以降もそのまま持ち越す
  // （その回で使わなかった科目・単位も並びから消さない）。
  const stored = getBreakdownSettings(db, projectId);
  const used = collectSubjectOrder(items, subjects);
  // 新しい科目は、科目マスターの並びで直前に来る科目の直後へ入れる（後ろに並べない）
  const subjectOrder = mergeSubjectOrder(stored.subjectOrder, used, subjects);
  const units = collectUnits(items);
  const unitOrder = [
    ...stored.unitOrder,
    ...units.filter((unit) => !stored.unitOrder.includes(unit)),
  ];
  const settings = saveBreakdownSettings(db, {
    ...stored,
    subjectOrder,
    unitOrder,
  });

  const versions = listBreakdownVersions(db, projectId);
  const openStored = versions.find((version) => version.confirmed === 0);
  // 新しい回を選んだときは、開いている回を確定して次の回へ進む
  if (newRound && openStored !== undefined) {
    db.update(projectBreakdownVersions)
      .set({ confirmed: 1 })
      .where(eq(projectBreakdownVersions.id, openStored.id))
      .run();
  }
  const open = newRound ? undefined : openStored;
  // この回で初めて出てきた工種科目＝前の回に無かったもの
  // （作り直す開いている回は数えない。確定した回の中にあれば「新しい」ではない）
  const previousSubjects = new Set<number>();
  versions
    .filter((version) => version.id !== open?.id)
    .forEach((version) => {
      listRows(db, version.id).forEach((row) => {
        if (row.rowKind === "subject" && row.subjectId !== null)
          previousSubjects.add(row.subjectId);
      });
    });
  const newSubjects = used.filter((id) => !previousSubjects.has(id));
  let versionId: number;
  if (open) {
    versionId = open.id;
    db.delete(projectBreakdownRows)
      .where(eq(projectBreakdownRows.versionId, versionId))
      .run();
    db.update(projectBreakdownVersions)
      .set({
        aggregateRunId: aggregate.run?.id ?? null,
        grouping,
        newSubjectsJson: JSON.stringify(newSubjects),
      })
      .where(eq(projectBreakdownVersions.id, versionId))
      .run();
  } else {
    const round = versions.length === 0 ? 1 : versions[0].round + 1;
    const created = db
      .insert(projectBreakdownVersions)
      .values({
        projectId,
        round,
        aggregateRunId: aggregate.run?.id ?? null,
        grouping,
        newSubjectsJson: JSON.stringify(newSubjects),
      })
      .returning()
      .get();
    versionId = created.id;
  }

  const rows =
    groups === null
      ? buildBreakdownRows(items, subjects, toCoreSettings(settings))
      : buildGroupedBreakdownRows(groups, toCoreSettings(settings));
  rows.forEach((row, index) => {
    db.insert(projectBreakdownRows)
      .values({
        versionId,
        displayOrder: index,
        rowKind: row.rowKind,
        subjectId: row.subjectId,
        subjectName: row.subjectName,
        masterKey: row.masterKey,
        aggregateItemId: row.aggregateItemId,
        partName: row.partName,
        nameUpper: row.nameUpper,
        nameLower: row.nameLower,
        descriptionUpper: row.descriptionUpper,
        descriptionLower: row.descriptionLower,
        quantity: row.quantity,
        unit: row.unit,
        unitPrice: row.unitPrice,
        amount: row.amount,
        remarksUpper: row.remarksUpper,
        remarksLower: row.remarksLower,
        struck: 0,
        wrap: row.wrap ?? "",
        wrapGlue: row.wrapGlue ?? "",
        wrapUpper: row.wrapUpper ?? "",
        wrapGlueUpper: row.wrapGlueUpper ?? "",
        wrapUpperSource: row.wrapUpperSource ?? "",
        wrapOrder: row.wrapOrder ?? 0,
        wrapOrderUpper: row.wrapOrderUpper ?? 0,
      })
      .run();
  });

  return getBreakdown(db, projectId, versionId);
}

/** 画面の並びをそのまま保存する（比較のための行挿入・上下移動を含む） */
export function saveBreakdownRows(
  db: AppDatabase,
  versionId: number,
  rows: BreakdownRowRecord[],
): BreakdownRowRecord[] {
  db.delete(projectBreakdownRows)
    .where(eq(projectBreakdownRows.versionId, versionId))
    .run();
  rows.forEach((row, index) => {
    db.insert(projectBreakdownRows)
      .values({
        versionId,
        displayOrder: index,
        rowKind: row.rowKind,
        subjectId: row.subjectId,
        subjectName: row.subjectName,
        masterKey: row.masterKey,
        aggregateItemId: row.aggregateItemId,
        partName: row.partName,
        nameUpper: row.nameUpper,
        nameLower: row.nameLower,
        descriptionUpper: row.descriptionUpper,
        descriptionLower: row.descriptionLower,
        quantity: row.quantity,
        unit: row.unit,
        unitPrice: row.unitPrice,
        amount: row.amount,
        remarksUpper: row.remarksUpper,
        remarksLower: row.remarksLower,
        struck: row.struck,
        wrap: row.wrap ?? "",
        wrapGlue: row.wrapGlue ?? "",
        wrapUpper: row.wrapUpper ?? "",
        wrapGlueUpper: row.wrapGlueUpper ?? "",
        wrapUpperSource: row.wrapUpperSource ?? "",
        wrapOrder: row.wrapOrder ?? 0,
        wrapOrderUpper: row.wrapOrderUpper ?? 0,
      })
      .run();
  });
  return listRows(db, versionId);
}

/** 作った回を消す（その回の行も消える。集計書と計算書はそのまま） */
export function deleteBreakdownVersion(
  db: AppDatabase,
  versionId: number,
): void {
  db.delete(projectBreakdownRows)
    .where(eq(projectBreakdownRows.versionId, versionId))
    .run();
  db.delete(projectBreakdownVersions)
    .where(eq(projectBreakdownVersions.id, versionId))
    .run();
}

/** 提出した回を確定する（次の転記は新しい回になる） */
export function confirmBreakdownVersion(
  db: AppDatabase,
  versionId: number,
): BreakdownVersion | null {
  db.update(projectBreakdownVersions)
    .set({ confirmed: 1 })
    .where(eq(projectBreakdownVersions.id, versionId))
    .run();
  const row = db
    .select()
    .from(projectBreakdownVersions)
    .where(eq(projectBreakdownVersions.id, versionId))
    .get();
  return row === undefined ? null : toBreakdownVersion(row);
}
