/**
 * 部屋計算書の下段（セット明細計算表）。
 * 「部位」を持つ行がセットの先頭で、部位が空の行は上のセットに属する。
 * 明細欄と計算式欄はセットの中で別々に増減し、行数は多い方に合わせる。
 */

import { evaluateFormula, normalizeFormula } from "../formula/evaluate";
import { toHalfWidthName } from "../text/halfWidth";

/** セット明細の1明細（基本／工事マスターの明細を写し取ったもの） */
export interface CalcDetail {
  id: string;
  /** 写し取り元の明細（数量根拠の追跡用。連動はしない） */
  sourceDetailId: number | null;
  subjectId: number | null;
  detailNumber: number | null;
  materialCategory: string;
  /** 明細用部位マスターの番号（番号があれば表示名はマスターに合わせる） */
  partNumber: number | null;
  /** 上段に出す部位名（明細マスターと同じ上下2段の構成） */
  partName: string;
  name: string;
  descriptionUpper: string;
  descriptionLower: string;
  unit: string;
  remarksUpper: string;
  remarksLower: string;
  estimateDisplay: string;
  coefficient: number;
  /** 説明行（計算しない文字だけの明細。集計では数量0） */
  note?: boolean;
}

/** 仕上・下地摘要が空なら、名称を半角にして入れる（説明行・名称が空の行はそのまま） */
export function withAutoEstimateDisplay(detail: CalcDetail): CalcDetail {
  if (
    detail.note === true ||
    detail.name.trim() === "" ||
    detail.estimateDisplay.trim() !== ""
  )
    return detail;
  return {
    ...detail,
    estimateDisplay: toHalfWidthName(detail.name.trim()),
  };
}

/** 名称が変わった・新しく入った明細だけ、仕上・下地摘要が空なら名称の半角を入れる */
export function autoEstimateDisplayForChanged(
  before: CalcSet[],
  after: CalcSet[],
): CalcSet[] {
  const beforeNames = new Map<string, string>();
  for (const set of before)
    for (const detail of set.details) beforeNames.set(detail.id, detail.name);

  let changed = false;
  const next = after.map((set) => {
    let setChanged = false;
    const details = set.details.map((detail) => {
      const nameChanged =
        !beforeNames.has(detail.id) ||
        beforeNames.get(detail.id) !== detail.name;
      if (!nameChanged) return detail;
      const nextDetail = withAutoEstimateDisplay(detail);
      if (nextDetail === detail) return detail;
      setChanged = true;
      return nextDetail;
    });
    if (!setChanged) return set;
    changed = true;
    return { ...set, details };
  });
  return changed ? next : after;
}

/** セット明細の計算式1行（A・Bの2欄。両方あれば A×B） */
export interface CalcLine {
  id: string;
  formulaA: string;
  formulaB: string;
  comment: string;
  /** 他のセットから参照するための記号（B1〜B100。重複不可） */
  bSymbol: string;
}

/** セットの上に出す見出し行（目印。色を付けて部位のまとまりを見やすくする） */
export interface CalcBanner {
  text: string;
  /** コメント列の位置から書く2つ目の文字（入っていれば出す） */
  text2?: string;
  /** CSS の色（画面で選んだ登録色） */
  color: string;
}

/** 部位で始まる1セット */
export interface CalcSet {
  id: string;
  /** 部位マスターの番号（番号入力で名称に変換する） */
  partNumber: number | null;
  partName: string;
  details: CalcDetail[];
  lines: CalcLine[];
  /** セットの上に置く見出し行（無ければ付けない） */
  banner?: CalcBanner | null;
  /** 自動登録された仕上明細セットマスターのID（マスター修正の連動先） */
  assemblyId?: number | null;
}

/** セットの部位名（左端の部位。空なら明細の部位名で見る） */
export function partOfSet(set: CalcSet | undefined): string {
  if (!set) return "";
  const part = set.partName.trim();
  if (part !== "") return part;
  return (
    set.details.find((detail) => detail.partName.trim() !== "")?.partName ?? ""
  );
}

export function keepRowPart(
  row: Pick<CalcDetail, "partNumber" | "partName"> | undefined,
  called: { partNumber: number | null; partName: string },
): { partNumber: number | null; partName: string } {
  if (!row || (row.partNumber === null && row.partName.trim() === "")) {
    return called;
  }
  return { partNumber: row.partNumber, partName: row.partName };
}

let counter = 0;
function newId(prefix: string): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter}`;
}

export function calcDetail(patch: Partial<CalcDetail> = {}): CalcDetail {
  return {
    id: newId("d"),
    sourceDetailId: null,
    subjectId: null,
    detailNumber: null,
    materialCategory: "",
    partNumber: null,
    partName: "",
    name: "",
    descriptionUpper: "",
    descriptionLower: "",
    unit: "",
    remarksUpper: "",
    remarksLower: "",
    estimateDisplay: "",
    coefficient: 1,
    note: false,
    ...patch,
  };
}

export function noteNumbersFrom(
  prev: CalcDetail | undefined,
  detail: CalcDetail,
): Partial<CalcDetail> {
  if (!prev) return {};
  const patch: Partial<CalcDetail> = {};
  if (detail.subjectId === null && prev.subjectId !== null)
    patch.subjectId = prev.subjectId;
  if (detail.partNumber === null && prev.partNumber !== null)
    patch.partNumber = prev.partNumber;
  if (detail.detailNumber === null && prev.detailNumber !== null)
    patch.detailNumber = Math.round((prev.detailNumber + 0.01) * 100) / 100;
  return patch;
}

/**
 * 摘要の「○○面」「○○下」「○○用」（マスターに置いた印）。○○は隣の明細の積算用表示に変わる。
 * ○○面：下の行の積算用表示＋面　○○下・○○用：上の行の積算用表示＋下・用　該当が無ければ印ごと消す（前の空けも）
 */
const DESCRIPTION_MARK = /([ 　]?)[○〇]{2}(面|下|用)/g;

export function hasDescriptionMark(text: string): boolean {
  return /[○〇]{2}[面下用]/.test(text);
}

export function resolveDescriptionMark(
  text: string,
  upper: string,
  lower: string,
): string {
  if (!hasDescriptionMark(text)) return text;
  let removed = false;
  const replaced = text.replace(DESCRIPTION_MARK, (_match, space, kind) => {
    const base = (kind === "面" ? lower : upper).trim();
    if (base === "") {
      removed = true;
      return "";
    }
    return `${space}${base}${kind}`;
  });
  return removed ? replaced.trim() : replaced;
}

/** セットの明細の摘要（上段・下段）の○○面・○○下・○○用を、上下の行の積算用表示で置き換えた明細 */
export function resolveDescriptionMarks(details: CalcDetail[]): CalcDetail[] {
  return details.map((detail, index) => {
    if (
      !hasDescriptionMark(detail.descriptionLower) &&
      !hasDescriptionMark(detail.descriptionUpper)
    )
      return detail;
    const upper = details[index - 1]?.estimateDisplay ?? "";
    const lower = details[index + 1]?.estimateDisplay ?? "";
    return {
      ...detail,
      descriptionUpper: resolveDescriptionMark(
        detail.descriptionUpper,
        upper,
        lower,
      ),
      descriptionLower: resolveDescriptionMark(
        detail.descriptionLower,
        upper,
        lower,
      ),
    };
  });
}

export function calcLine(patch: Partial<CalcLine> = {}): CalcLine {
  return {
    id: newId("l"),
    formulaA: "",
    formulaB: "",
    comment: "",
    bSymbol: "",
    ...patch,
  };
}

/** コメント行（明細を持たない、色付きの1行だけのセット） */
export function commentSet(
  text: string,
  color: string,
  text2?: string,
): CalcSet {
  return {
    id: newId("s"),
    partNumber: null,
    partName: "",
    details: [],
    lines: [],
    banner: { text, text2, color },
    assemblyId: null,
  };
}

/** コメント行か（明細も計算式も持たない見出しだけの行） */
export function isCommentSet(set: CalcSet): boolean {
  return (
    set.banner != null && set.details.length === 0 && set.lines.length === 0
  );
}

export type BannerTab = {
  key: string;
  label: string;
  color: string | null;
  setIds: string[];
};

/** 下段の※行ごとの表示範囲 */
export function bannerTabs(sets: CalcSet[]): BannerTab[] {
  const firstBannerIndex = sets.findIndex(isCommentSet);
  if (firstBannerIndex < 0) return [];

  const tabs: BannerTab[] = [];
  const beforeIds = sets
    .slice(0, firstBannerIndex)
    .filter((set) => !isCommentSet(set))
    .map((set) => set.id);
  if (beforeIds.length > 0) {
    tabs.push({
      key: "__before",
      label: "※行の前",
      color: null,
      setIds: beforeIds,
    });
  }

  for (let index = firstBannerIndex; index < sets.length; index += 1) {
    const set = sets[index];
    if (!isCommentSet(set)) continue;
    const banner = set.banner;
    if (banner == null) continue;

    const setIds = [set.id];
    for (
      let nextIndex = index + 1;
      nextIndex < sets.length && !isCommentSet(sets[nextIndex]);
      nextIndex += 1
    ) {
      setIds.push(sets[nextIndex].id);
    }
    tabs.push({
      key: set.id,
      label: banner.text.trim() || "※",
      color: banner.color,
      setIds,
    });
  }

  return tabs;
}

/** 選んだタブの最後のセットの直後に挿入する位置 */
export function tabInsertIndex(sets: CalcSet[], setIds: string[]): number {
  const includedIds = new Set(setIds);
  let lastIndex = -1;
  sets.forEach((set, index) => {
    if (includedIds.has(set.id)) lastIndex = index;
  });
  return lastIndex < 0 ? sets.length : lastIndex + 1;
}

/** 選択範囲を表示中のセットに絞り、必要なときだけ※行を外す */
export function filterRangeRows(
  rows: { setId: string; index: number }[],
  sets: CalcSet[],
  visibleSetIds: string[] | null,
  dropBanners: boolean,
): { setId: string; index: number }[] {
  if (visibleSetIds === null) return rows;
  const visibleIds = new Set(visibleSetIds);
  const bannerIds = dropBanners
    ? new Set(sets.filter(isCommentSet).map((set) => set.id))
    : null;
  return rows.filter(
    (row) =>
      visibleIds.has(row.setId) &&
      (bannerIds === null || !bannerIds.has(row.setId)),
  );
}

/**
 * ※行をすべて独立した1行（コメント行）にそろえる。
 * 古いデータにはセットに付いた※行があるので、そのセットの上の行として切り離す。
 */
export function detachBanners(sets: CalcSet[]): CalcSet[] {
  const next: CalcSet[] = [];
  sets.forEach((item) => {
    // ※行に明細の無い空の計算式行が付いていたら落とす（空の明細行に見えてしまうため）
    const set =
      item.banner != null &&
      item.details.length === 0 &&
      item.lines.every(isEmptyLine)
        ? { ...item, lines: [] }
        : item;
    if (set.banner != null && !isCommentSet(set)) {
      next.push(
        commentSet(set.banner.text, set.banner.color, set.banner.text2),
      );
      next.push({ ...set, banner: null });
      return;
    }
    next.push(set);
  });
  return next;
}

/**
 * セットの上へ新しいセットを差し込む。
 * ※行が付いているセットの上へ入れるときは、※行を上に残して
 * その下（※行と元のセットの間）に新しいセットが並ぶようにする。
 */
export function insertSetBefore(
  sets: CalcSet[],
  at: number,
  created: CalcSet,
): CalcSet[] {
  const next = [...sets];
  const to = at < 0 || at > next.length ? next.length : at;
  const host = next[to];
  let added = created;
  if (host !== undefined && !isCommentSet(host) && host.banner != null) {
    added = { ...created, banner: host.banner };
    next[to] = { ...host, banner: null };
  }
  next.splice(to, 0, added);
  return next;
}

/** 空のセット明細（1明細＝1行） */
export function calcSet(detailCount = 1): CalcSet {
  return {
    id: newId("s"),
    partNumber: null,
    partName: "",
    details: Array.from({ length: detailCount }, () => calcDetail()),
    lines: Array.from({ length: Math.max(detailCount, 1) }, () => calcLine()),
    banner: null,
    assemblyId: null,
  };
}

/**
 * 保存済みの計算表を読み込むときに、足りない項目を埋める。
 * 古い工事のデータには無い項目があり、そのままだと集計で落ちるため。
 */
export function normalizeSets(sets: CalcSet[]): CalcSet[] {
  return detachBanners(
    sets.map((set) => {
      const details = (set.details ?? []).map((detail) => calcDetail(detail));
      const lines = (set.lines ?? []).map((line) => calcLine(line));
      return {
        ...set,
        id: set.id ?? newId("s"),
        partNumber: set.partNumber ?? null,
        partName: set.partName ?? "",
        banner: set.banner ?? null,
        assemblyId: set.assemblyId ?? null,
        details,
        lines: syncLines(details, lines),
      };
    }),
  );
}

/** 計算式行に何か入っているか（詰めてよい空行かの判定） */
function isEmptyLine(line: CalcLine): boolean {
  return (
    line.formulaA.trim() === "" &&
    line.formulaB.trim() === "" &&
    line.comment.trim() === "" &&
    line.bSymbol.trim() === ""
  );
}

/** 明細1件＝計算式1行になるよう、足りない計算式行を足す（明細を増やしても式が入れられるように） */
export function padLines(details: CalcDetail[], lines: CalcLine[]): CalcLine[] {
  const need = Math.max(details.length, 1);
  const next = [...lines];
  while (next.length < need) next.push(calcLine());
  return next;
}

/**
 * 明細の数に計算式行を合わせる（明細1件＝計算式1行）。
 * 余った末尾の空行は詰め、足りなければ足す（入力済みの行は残す）。
 */
export function syncLines(
  details: CalcDetail[],
  lines: CalcLine[],
): CalcLine[] {
  const need = Math.max(details.length, 1);
  const next = [...lines];
  while (next.length > need && isEmptyLine(next[next.length - 1])) next.pop();
  return padLines(details, next);
}

/**
 * セットに1行足す（明細と計算式を必ず同じ位置に1組ずつ）。
 * position を省くと末尾へ足す。入力も削除もできない行ができないよう、
 * どちらの欄から足しても明細と計算式行の数はそろえる。
 */
export function addSetRow(set: CalcSet, position?: number): CalcSet {
  const details = [...set.details];
  const lines = [...set.lines];
  const at = position ?? Math.max(details.length, lines.length);
  details.splice(Math.min(Math.max(at, 0), details.length), 0, calcDetail());
  lines.splice(Math.min(Math.max(at, 0), lines.length), 0, calcLine());
  return { ...set, details, lines: padLines(details, lines) };
}

/**
 * 明細欄に1行入れる（計算式の行は動かさない）。
 * 計算式はセットの先頭行に入れる使い方が多いため、
 * 明細を差し込んだだけで式が下の行へずれないようにする。
 */
export function addSetDetailRow(set: CalcSet, position?: number): CalcSet {
  const details = [...set.details];
  const at = Math.min(Math.max(position ?? details.length, 0), details.length);
  details.splice(at, 0, calcDetail());
  return { ...set, details, lines: padLines(details, set.lines) };
}

/** 計算式欄に1行入れる（明細の行は動かさない） */
export function addSetLineRow(set: CalcSet, position?: number): CalcSet {
  const lines = [...set.lines];
  const at = Math.min(Math.max(position ?? lines.length, 0), lines.length);
  lines.splice(at, 0, calcLine());
  return { ...set, lines };
}

/** 1行を消す（明細と計算式を同じ位置で1組ずつ） */
export function removeSetRow(set: CalcSet, index: number): CalcSet {
  const details = set.details.filter((_, rowIndex) => rowIndex !== index);
  const lines = set.lines.filter((_, rowIndex) => rowIndex !== index);
  return { ...set, details, lines: syncLines(details, lines) };
}

/** 明細を1件だけ消す（計算式の行は残して動かさない） */
export function removeSetDetail(set: CalcSet, index: number): CalcSet {
  const details = set.details.filter((_, rowIndex) => rowIndex !== index);
  // 明細が減った分、末尾に余った空の計算式行は詰める（空行が残らないように）
  return { ...set, details, lines: syncLines(details, set.lines) };
}

/** 明細を上下に入れ替える（計算式の行は動かさない） */
export function moveSetDetail(
  set: CalcSet,
  index: number,
  step: number,
): CalcSet {
  const to = index + step;
  if (index < 0 || index >= set.details.length) return set;
  if (to < 0 || to >= set.details.length) return set;
  const details = [...set.details];
  [details[index], details[to]] = [details[to], details[index]];
  return { ...set, details, lines: padLines(details, set.lines) };
}

/** その行が上下へ動かせるか（端では隣のセットへ出られるかも含める） */
export function canMoveRowAcross(
  sets: CalcSet[],
  setIndex: number,
  index: number,
  step: number,
): boolean {
  const set = sets[setIndex];
  if (!set || index < 0 || index >= set.details.length) return false;
  const to = index + step;
  if (to >= 0 && to < set.details.length) return true;
  return step < 0
    ? sets.slice(0, setIndex).some((item) => !isCommentSet(item))
    : sets.slice(setIndex + 1).some((item) => !isCommentSet(item));
}

/**
 * 明細を上下へ動かす。セット内なら隣と入れ替え、セットの端では
 * 隣の（※行でない）セットの端へ移す。※行は位置を変えない。
 * 計算式の行は動かさない（セット内の入れ替えと同じ考え方）。
 * 動かしたあとの明細の位置（セットID・行番号）を返す。動かせないときは null。
 */
export function moveDetailAcrossSets(
  sets: CalcSet[],
  setId: string,
  index: number,
  step: number,
): { sets: CalcSet[]; setId: string; index: number } | null {
  const at = sets.findIndex((set) => set.id === setId);
  if (at < 0) return null;
  const set = sets[at];
  if (index < 0 || index >= set.details.length) return null;
  const to = index + step;
  if (to >= 0 && to < set.details.length) {
    const moved = moveSetDetail(set, index, step);
    return {
      sets: sets.map((item, n) => (n === at ? moved : item)),
      setId,
      index: to,
    };
  }
  if (step < 0 && index !== 0) return null;
  if (step > 0 && index !== set.details.length - 1) return null;
  const targetIndex =
    step < 0
      ? sets.slice(0, at).findLastIndex((item) => !isCommentSet(item))
      : sets.findIndex(
          (item, n) => n > at && !isCommentSet(item),
        );
  if (targetIndex < 0) return null;
  const detail = set.details[index];
  const source = removeSetDetail(set, index);
  const next = sets.map((item, n) => {
    if (n === at) return source;
    if (n !== targetIndex) return item;
    const details =
      step < 0 ? [...item.details, detail] : [detail, ...item.details];
    return { ...item, details, lines: syncLines(details, item.lines) };
  });
  // 明細が無くなって残るのが空の計算式行だけのセットは消す（空の行が残らないように）
  const cleaned = next.filter(
    (item, n) =>
      n !== at ||
      item.details.length > 0 ||
      item.banner != null ||
      item.lines.some((line) => !isEmptyLine(line)),
  );
  return {
    sets: cleaned,
    setId: sets[targetIndex].id,
    index: step < 0 ? sets[targetIndex].details.length : 0,
  };
}

/**
 * 明細をドラッグで別の行の位置へ移す（移し先の行の「手前」に入る）。
 * 計算式の行は動かさない（↑↓移動と同じ考え方）。
 * 動かしたあとの明細の位置（セットID・行番号）を返す。動かせない・位置が変わらないときは null。
 */
export function moveDetailTo(
  sets: CalcSet[],
  setId: string,
  index: number,
  targetSetId: string,
  targetIndex: number,
): { sets: CalcSet[]; setId: string; index: number } | null {
  const at = sets.findIndex((set) => set.id === setId);
  const to = sets.findIndex((set) => set.id === targetSetId);
  if (at < 0 || to < 0) return null;
  const set = sets[at];
  const target = sets[to];
  if (
    isCommentSet(target) ||
    index < 0 ||
    index >= set.details.length ||
    targetIndex < 0
  )
    return null;
  const detail = set.details[index];
  if (at === to) {
    const details = set.details.filter((_, n) => n !== index);
    const clamped = Math.min(targetIndex, set.details.length - 1);
    // 下へ動かすときは、抜いた分だけ移し先が1つ前にずれる
    const insertAt = index < clamped ? clamped - 1 : clamped;
    details.splice(insertAt, 0, detail);
    if (details.every((item, n) => item === set.details[n])) return null;
    return {
      sets: sets.map((item, n) =>
        n === at
          ? { ...item, details, lines: syncLines(details, item.lines) }
          : item,
      ),
      setId,
      index: insertAt,
    };
  }
  const source = removeSetDetail(set, index);
  const details = [...target.details];
  const insertAt = Math.min(targetIndex, details.length);
  details.splice(insertAt, 0, detail);
  const next = sets.map((item, n) => {
    if (n === at) return source;
    if (n !== to) return item;
    return { ...item, details, lines: syncLines(details, item.lines) };
  });
  // 明細が無くなって残るのが空の計算式行だけのセットは消す（空の行が残らないように）
  const cleaned = next.filter(
    (item, n) =>
      n !== at ||
      item.details.length > 0 ||
      item.banner != null ||
      item.lines.some((line) => !isEmptyLine(line)),
  );
  return { sets: cleaned, setId: targetSetId, index: insertAt };
}

/** 明細の無い行に空の明細を用意して、名称や摘要を入れられるようにする */
export function openSetDetail(set: CalcSet, index: number): CalcSet {
  const details = [...set.details];
  while (details.length <= index) details.push(calcDetail());
  return { ...set, details, lines: padLines(details, set.lines) };
}

/** 明細の無い計算式だけの行を消す */
export function removeSetLine(set: CalcSet, index: number): CalcSet {
  const lines = set.lines.filter((_, rowIndex) => rowIndex !== index);
  return { ...set, lines: syncLines(set.details, lines) };
}

/** 明細に何か入力されているか */
export function isEmptyDetail(detail: CalcDetail): boolean {
  return (
    detail.subjectId === null &&
    detail.detailNumber === null &&
    (detail.partNumber ?? null) === null &&
    detail.materialCategory.trim() === "" &&
    detail.partName.trim() === "" &&
    detail.name.trim() === "" &&
    detail.descriptionUpper.trim() === "" &&
    detail.descriptionLower.trim() === "" &&
    detail.unit.trim() === "" &&
    detail.remarksUpper.trim() === "" &&
    detail.remarksLower.trim() === "" &&
    detail.estimateDisplay.trim() === ""
  );
}

/**
 * セット・明細・計算式行の目印（ID）が重なっているときに付け直す。
 * コピーで同じIDのセットが増えると、記号の差し込みや計算結果が別の行にも出てしまう。
 */
export function withUniqueIds(sets: CalcSet[]): CalcSet[] {
  const used = new Set<string>();
  const fresh = (id: string, prefix: string): string => {
    const keep = id !== "" && !used.has(id);
    const next = keep ? id : newId(prefix);
    used.add(next);
    return next;
  };
  return sets.map((set) => ({
    ...set,
    id: fresh(set.id, "s"),
    details: set.details.map((detail) => ({
      ...detail,
      id: fresh(detail.id, "d"),
    })),
    lines: set.lines.map((line) => ({ ...line, id: fresh(line.id, "l") })),
  }));
}

/**
 * 保存・読み込みのときに形をそろえる（※行の切り離しと計算式行の数合わせ）。
 * 空の明細行・空のセットは、下の余白として使うのでそのまま残す。
 */
export function trimEmptySets(sets: CalcSet[]): CalcSet[] {
  const trimmed: CalcSet[] = [];
  for (const set of detachBanners(sets)) {
    if (isCommentSet(set)) {
      trimmed.push(set);
      continue;
    }
    const details = [...set.details];
    const lines = [...set.lines];
    while (
      lines.length > Math.max(details.length, 1) &&
      isEmptyLine(lines[lines.length - 1])
    )
      lines.pop();
    trimmed.push({ ...set, details, lines });
  }
  return trimmed;
}

/**
 * セットの途中の行に部位を入れたとき、その行から下を別のセットに分ける。
 * 4明細のセットを2明細ずつに分ける、といった直しができる。
 */
export function splitSetAt(
  sets: CalcSet[],
  setId: string,
  index: number,
  part: { partNumber: number | null; partName: string },
): CalcSet[] {
  const at = sets.findIndex((set) => set.id === setId);
  if (at < 0) return sets;
  const target = sets[at];
  if (index <= 0 || index >= target.details.length) return sets;
  const head: CalcSet = {
    ...target,
    details: target.details.slice(0, index),
    lines: target.lines.slice(0, index),
  };
  const tail: CalcSet = {
    ...calcSet(0),
    partNumber: part.partNumber,
    partName: part.partName,
    details: target.details.slice(index),
    lines: target.lines.slice(index),
  };
  const next = [...sets];
  next.splice(at, 1, head, {
    ...tail,
    lines: padLines(tail.details, tail.lines),
  });
  return next;
}

/**
 * 明細の行を1つ消す。消したのが最後の1行で、残るのが空の計算式行だけなら
 * セットごと消す（明細入力に半分の行が残らないように。見出し行は残す）。
 * ↑↓移動でセットが空になったときと同じ片付け方。
 */
export function removeSheetRow(
  sets: CalcSet[],
  setId: string,
  index: number,
): CalcSet[] {
  const at = sets.findIndex((set) => set.id === setId);
  if (at < 0) return sets;
  const target = sets[at];
  if (index < 0 || index >= target.details.length) return sets;
  const next = sets.map((item, n) =>
    n === at ? removeSetRow(item, index) : item,
  );
  return next.filter(
    (item, n) =>
      n !== at ||
      item.details.length > 0 ||
      item.banner != null ||
      item.lines.some((line) => !isEmptyLine(line)),
    );
}

/** 明細表の複数行をまとめて消す（※行、明細・計算式、計算式だけの行を含む）。 */
export function removeSheetRows(
  sets: CalcSet[],
  rows: { setId: string; index: number }[],
): CalcSet[] {
  const removals = new Map<string, Set<number>>();
  rows.forEach(({ setId, index }) => {
    const indices = removals.get(setId) ?? new Set<number>();
    indices.add(index);
    removals.set(setId, indices);
  });
  if (removals.size === 0) return sets;

  return sets.flatMap((set) => {
    const indices = removals.get(set.id);
    if (!indices) return [set];
    if (isCommentSet(set)) return [];

    const details = set.details.filter((_, index) => !indices.has(index));
    const lines = syncLines(
      details,
      set.lines.filter((_, index) => !indices.has(index)),
    );
    const next = { ...set, details, lines };
    return details.length === 0 &&
      next.banner == null &&
      lines.every(isEmptyLine)
      ? []
      : [next];
  });
}

/**
 * セットを1つ消す。見出し（コメント行）が付いていたら、コメント行だけ残す。
 * コメント行は明細とは別のものなので、明細を消しても消えないようにする。
 */
export function removeSet(sets: CalcSet[], setId: string): CalcSet[] {
  const next: CalcSet[] = [];
  sets.forEach((set) => {
    if (set.id !== setId) {
      next.push(set);
      return;
    }
    if (isCommentSet(set)) return;
    if (set.banner != null)
      next.push(
        commentSet(set.banner.text, set.banner.color, set.banner.text2),
      );
  });
  return next;
}

/** 部位を消したとき、そのセットを一つ上のセットにつなげる（記号は先頭のものを残す） */
export function mergeWithPreviousSet(
  sets: CalcSet[],
  setId: string,
): CalcSet[] {
  const at = sets.findIndex((set) => set.id === setId);
  if (at <= 0) return sets;
  // コメント行はセットではないので飛ばして、その上の明細セットにつなげる
  let previousAt = at - 1;
  while (previousAt >= 0 && isCommentSet(sets[previousAt])) previousAt -= 1;
  if (previousAt < 0) return sets;
  const previous = sets[previousAt];
  const target = sets[at];
  const merged: CalcSet = {
    ...previous,
    details: [...previous.details, ...target.details],
    lines: [...previous.lines, ...target.lines],
  };
  const next = [...sets];
  // つなげたセットに見出しが付いていたら、コメント行として残す
  next.splice(
    at,
    1,
    ...(target.banner != null
      ? [
          commentSet(
            target.banner.text,
            target.banner.color,
            target.banner.text2,
          ),
        ]
      : []),
  );
  next[previousAt] = merged;
  return next;
}

/** セット内で表示する行数（明細1件＝1行。明細と計算式の多い方に合わせる） */
export function setRowCount(set: CalcSet): number {
  if (isCommentSet(set)) return 0;
  return Math.max(set.details.length, set.lines.length, 1);
}

/**
 * 計算結果の表示。小数点以下2桁まで。2桁では0になる場合は数字が出る桁まで伸ばす。
 * 見えない部分は四捨五入する（9.985→9.99、0.00035→0.0004）。
 */
export function displayQuantity(value: number): string {
  if (!Number.isFinite(value)) return "";
  for (let digits = 2; digits <= 10; digits += 1) {
    const rounded = roundTo(value, digits);
    if (rounded !== 0 || value === 0) return rounded.toFixed(digits);
  }
  return value.toFixed(10);
}

/** 表示されている数字を正とするため、表示桁で丸めた数値を返す */
export function displayedValue(value: number): number {
  const text = displayQuantity(value);
  return text === "" ? 0 : Number(text);
}

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  const shifted = value * scale;
  // 0.5 は絶対値の大きい側へ（四捨五入）
  const rounded =
    shifted >= 0 ? Math.round(shifted + 1e-9) : -Math.round(-shifted + 1e-9);
  return rounded / scale;
}

export interface LineResult {
  /** 表示に使う数量（表示桁で丸めた値） */
  value: number | null;
  text: string;
  /** そのセットの累計（表示値の合計） */
  total: number | null;
  totalText: string;
  /** 式が誤っているときの理由（紫文字で表示する） */
  error: string;
}

export interface CalcSheetResult {
  lines: Map<string, LineResult>;
  /** セットごとの合計（表示値の合計） */
  setTotals: Map<string, number>;
  /** 誤りのある計算式（画面を閉じるときの注意喚起に使う） */
  errors: { setId: string; lineId: string; message: string }[];
}

const SYMBOL_PATTERN = /<[^<>]+>|[A-Za-z][A-Za-z0-9]*/g;

function symbolsInFormula(formula: string): string[] {
  return normalizeFormula(formula).match(SYMBOL_PATTERN) ?? [];
}

/** 式の中で値が分からない記号を探す */
function unknownSymbols(
  formula: string,
  variables: Record<string, number>,
): string[] {
  return symbolsInFormula(formula).filter((name) => !(name in variables));
}

function firstSetBSymbol(set: CalcSet): string {
  return (
    set.lines
      .find((line) => line.bSymbol.trim() !== "")
      ?.bSymbol.trim()
      .toUpperCase() ?? ""
  );
}

/** 複数のセットで使われているＢ記号 */
export function duplicatedBSymbols(sets: CalcSet[]): Set<string> {
  const counts = new Map<string, number>();
  sets.forEach((set) => {
    if (isCommentSet(set)) return;
    const symbol = firstSetBSymbol(set);
    if (symbol !== "") counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
  });
  return new Set(
    [...counts].filter(([, count]) => count > 1).map(([symbol]) => symbol),
  );
}

/**
 * 下段の計算式をすべて評価する。
 * B1〜B100 は他のセットの累計を指すので、解けるものから順に繰り返し評価する。
 */
export function evaluateCalcSheet(
  sets: CalcSet[],
  variables: Record<string, number>,
  /** セットの部位によって値が変わる記号（建具記号の採用値など） */
  setVariables?: (set: CalcSet) => Record<string, number>,
): CalcSheetResult {
  const bValues: Record<string, number> = {};
  const pending = new Set(sets.map((set) => set.id));
  const setTotals = new Map<string, number>();
  const duplicatedSymbols = duplicatedBSymbols(sets);
  /** 計算式から参照できるB記号（他のセットの累計）。定義されているBは後で解けることがある */
  const definedB = usedBSymbols(sets);

  const evaluateSet = (
    set: CalcSet,
  ): { results: LineResult[]; resolved: boolean } => {
    let total = 0;
    let resolved = true;
    const perSet = setVariables ? setVariables(set) : {};
    const results = set.lines.map((line) => {
      const all = { ...variables, ...perSet, ...bValues };
      const a = line.formulaA.trim();
      const b = line.formulaB.trim();
      if (a === "") {
        return { value: null, text: "", total: null, totalText: "", error: "" };
      }
      const missing = [
        ...unknownSymbols(a, all),
        ...(b === "" ? [] : unknownSymbols(b, all)),
      ];
      // 表に無い記号は0として計算する（記号を全部入れた式でも止めない）。
      // 定義はあるのにまだ値が無いB記号（後で解けるもの・循環しているもの）は再評価に回す
      const pendingB = missing.filter(
        (name) => /^B([1-9]|[1-9][0-9])$/.test(name) && definedB.has(name),
      );
      if (pendingB.length > 0) resolved = false;
      const filled = { ...all };
      missing.forEach((name) => {
        filled[name] = 0;
      });
      const valueA = evaluateFormula(a, filled);
      const valueB = b === "" ? null : evaluateFormula(b, filled);
      if (valueA === null || (b !== "" && valueB === null)) {
        return {
          value: null,
          text: "",
          total: null,
          totalText: "",
          error: "計算式が正しくありません",
        };
      }
      const value = displayedValue(valueB === null ? valueA : valueA * valueB);
      total = displayedValue(total + value);
      return {
        value,
        text: displayQuantity(value),
        total,
        totalText: displayQuantity(total),
        error:
          pendingB.length > 0 ? `記号 ${pendingB[0]} の数量が分かりません` : "",
      };
    });
    return { results, resolved };
  };

  const lastResults = new Map<string, LineResult[]>();
  for (let pass = 0; pass <= sets.length; pass += 1) {
    let changed = false;
    for (const set of sets) {
      const { results, resolved } = evaluateSet(set);
      lastResults.set(set.id, results);
      if (!resolved) continue;
      const total = results.reduce(
        (sum, result) => displayedValue(sum + (result.value ?? 0)),
        0,
      );
      setTotals.set(set.id, total);
      set.lines.forEach((line) => {
        const symbol = line.bSymbol.trim().toUpperCase();
        if (symbol !== "" && bValues[symbol] !== total) {
          bValues[symbol] = total;
          changed = true;
        }
      });
      if (pending.delete(set.id)) changed = true;
    }
    if (!changed) break;
  }

  const lines = new Map<string, LineResult>();
  const errors: CalcSheetResult["errors"] = [];
  sets.forEach((set) => {
    const results = lastResults.get(set.id) ?? [];
    set.lines.forEach((line, index) => {
      let result = results[index] ?? {
        value: null,
        text: "",
        total: null,
        totalText: "",
        error: "",
      };
      const symbol = line.bSymbol.trim().toUpperCase();
      const referencedSymbol = [
        ...symbolsInFormula(line.formulaA),
        ...symbolsInFormula(line.formulaB),
      ].find((name) => duplicatedSymbols.has(name));
      const duplicateSymbol = duplicatedSymbols.has(symbol)
        ? symbol
        : referencedSymbol;
      if (result.error === "" && duplicateSymbol) {
        result = { ...result, error: `記号 ${duplicateSymbol} が2つあります` };
      }
      lines.set(line.id, result);
      if (result.error !== "")
        errors.push({ setId: set.id, lineId: line.id, message: result.error });
    });
  });
  return { lines, setTotals, errors };
}

/** 既に使われている B1〜B100 を集める（重複入力を防ぐ） */
export function usedBSymbols(sets: CalcSet[]): Set<string> {
  const used = new Set<string>();
  sets.forEach((set) =>
    set.lines.forEach((line) => {
      const symbol = line.bSymbol.trim().toUpperCase();
      if (symbol !== "") used.add(symbol);
    }),
  );
  return used;
}

/** まだ使っていない B 記号のうち、いちばん小さい番号 */
export function nextBSymbol(sets: CalcSet[]): string {
  const used = usedBSymbols(sets);
  for (let number = 1; number <= 100; number += 1) {
    const symbol = `B${number}`;
    if (!used.has(symbol)) return symbol;
  }
  return "";
}

/**
 * 部位・材種区分ごとの合計（部位別入力表のチェック表に使う）。
 * 明細が複数あるセットは、各明細に同じ数量が付く（セット明細の考え方）。
 */
export function quantityByPart(
  sets: CalcSet[],
  result: CalcSheetResult,
): { partName: string; materialCategory: string; quantity: number }[] {
  const totals = new Map<string, number>();
  sets.forEach((set) => {
    const total = result.setTotals.get(set.id) ?? 0;
    if (total === 0) return;
    set.details.forEach((detail) => {
      if (detail.name.trim() === "" || detail.note === true) return;
      const key = `${set.partName}\u0000${detail.materialCategory}`;
      const quantity = displayedValue(total * (detail.coefficient || 1));
      totals.set(key, displayedValue((totals.get(key) ?? 0) + quantity));
    });
  });
  return [...totals.entries()].map(([key, quantity]) => {
    const [partName, materialCategory] = key.split("\u0000");
    return { partName, materialCategory, quantity };
  });
}
