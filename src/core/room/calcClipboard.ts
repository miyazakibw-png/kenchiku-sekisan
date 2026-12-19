/**
 * セット明細計算表（下段）のコピー・貼り付け。
 * ・Excelの表をそのまま貼り付ける（明細欄／計算式欄）
 * ・セット単位・明細単位のコピー貼り付け（Excelへも貼れるようTSVにする）
 */

import { normalizePastedMatrix, parseTsv, toTsv } from "../../shared/tsv";
import {
  calcDetail,
  calcLine,
  calcSet,
  commentSet,
  isCommentSet,
  padLines,
  setRowCount,
  type CalcDetail,
  type CalcLine,
  type CalcSet,
} from "./calcSheet";

/** コピーした行に混ざっていた※行（at＝その※行より上にある明細の数） */
export type CopiedBanner = {
  at: number;
  text: string;
  color: string;
  text2?: string;
};

/** コピーした行のセットの区切りと左端の部位（at＝そのセットの先頭の明細番号） */
export type CopiedPart = {
  at: number;
  partNumber: number | null;
  partName: string;
};

/** 明細欄へ貼り付けるときの列（画面の並びと同じ） */
export const DETAIL_PASTE_COLUMNS = [
  "部位名",
  "名称",
  "摘要（上）",
  "摘要（下）",
  "単位",
  "掛け率",
  "備考（上）",
  "備考（下）",
  "積算用表示",
] as const;

/** 計算式欄へ貼り付けるときの列（1列だけのときは計算式Ａとして扱う） */
export const LINE_PASTE_COLUMNS = ["コメント", "計算式Ａ", "計算式Ｂ"] as const;

/**
 * 行（明細＋計算式）をコピーするときの列。
 * 明細の列をそのまま並べたあとに計算式の列を足すので、
 * 明細欄へ貼り直しても列がずれない。
 */
export const ROW_PASTE_COLUMNS = [
  ...DETAIL_PASTE_COLUMNS,
  ...LINE_PASTE_COLUMNS,
] as const;

/** 明細の列数（この列より後ろは計算式の列） */
const DETAIL_COLUMN_COUNT = DETAIL_PASTE_COLUMNS.length;

function coefficientOf(text: string, fallback: number): number {
  if (text.trim() === "") return fallback;
  const value = Number(text);
  return Number.isFinite(value) && value !== 0 ? value : fallback;
}

/** Excelの表を明細（1行＝1明細）として取り込む */
export function pasteDetails(
  details: CalcDetail[],
  startIndex: number,
  clipboardText: string,
): CalcDetail[] {
  const matrix = normalizePastedMatrix(parseTsv(clipboardText));
  const next = [...details];
  const at = Math.min(Math.max(startIndex, 0), next.length);
  matrix.forEach((row, offset) => {
    const index = at + offset;
    const base = next[index] ?? calcDetail();
    const [
      partName,
      name,
      descriptionUpper,
      descriptionLower,
      unit,
      coefficient,
      remarksUpper,
      remarksLower,
      estimateDisplay,
    ] = row;
    const merged: CalcDetail = {
      ...base,
      partName: partName ?? base.partName,
      name: name ?? base.name,
      descriptionUpper: descriptionUpper ?? base.descriptionUpper,
      descriptionLower: descriptionLower ?? base.descriptionLower,
      unit: unit ?? base.unit,
      coefficient: coefficientOf(coefficient ?? "", base.coefficient),
      remarksUpper: remarksUpper ?? base.remarksUpper,
      remarksLower: remarksLower ?? base.remarksLower,
      estimateDisplay: estimateDisplay ?? base.estimateDisplay,
    };
    if (index < next.length) next[index] = merged;
    else next.push(merged);
  });
  return next;
}

/** Excelの数量表を計算式（1行＝1計算行）として取り込む */
export function pasteLines(
  lines: CalcLine[],
  startIndex: number,
  clipboardText: string,
): CalcLine[] {
  const matrix = normalizePastedMatrix(parseTsv(clipboardText));
  const next = [...lines];
  const at = Math.min(Math.max(startIndex, 0), next.length);
  matrix.forEach((row, offset) => {
    const index = at + offset;
    const base = next[index] ?? calcLine();
    // 1列だけのときは計算式Ａ。2列以上はコメント／計算式Ａ／計算式Ｂ
    const [comment, formulaA, formulaB] =
      row.length === 1 ? ["", row[0], ""] : row;
    const merged: CalcLine = {
      ...base,
      comment: comment ?? base.comment,
      formulaA: formulaA ?? base.formulaA,
      formulaB: formulaB ?? base.formulaB,
      // 記号はセットに1つなので貼り付けでは動かさない
      bSymbol: base.bSymbol,
    };
    if (index < next.length) next[index] = merged;
    else next.push(merged);
  });
  return next;
}

/** 明細1件につき計算式1行になるよう、足りない計算式行を足す */
export function fillLines(
  details: CalcDetail[],
  lines: CalcLine[],
): CalcLine[] {
  const next = [...lines];
  while (next.length < Math.max(details.length, 1)) next.push(calcLine());
  return next;
}

/** セットの記号Ｂを先頭行だけに置く */
export function withSetSymbol(lines: CalcLine[], symbol: string): CalcLine[] {
  return lines.map((line, index) => ({
    ...line,
    bSymbol: index === 0 ? symbol : "",
  }));
}

/** コピーした行・セットに含まれる記号Ｂを返す */
export function copiedSymbol(lines: CalcLine[]): string {
  return lines.find((line) => line.bSymbol.trim() !== "")?.bSymbol.trim() ?? "";
}

/** コピーに記号Ｂがあれば優先し、無ければ貼り先の記号Ｂを残す */
export function symbolForPastedSet(
  copiedLines: CalcLine[],
  targetLines: CalcLine[],
): string {
  return copiedSymbol(copiedLines) || copiedSymbol(targetLines);
}

/**
 * 画面の列の並び（左から）。カーソルのある列から貼り付けるときに使う。
 * null の列は貼り付けても入らない（計算で出る欄・記号）。
 */
export const SHEET_PASTE_FIELDS = [
  "setPartName",
  "partNumber",
  "materialCategory",
  "subjectId",
  "detailNumber",
  "partName",
  "name",
  "descriptionLower",
  "descriptionUpper",
  "unit",
  "coefficient",
  null,
  "comment",
  "formulaA",
  "formulaB",
  null,
  null,
  null,
  "remarksLower",
  "remarksUpper",
  "estimateDisplay",
] as const;

type SheetPasteField = (typeof SHEET_PASTE_FIELDS)[number];

/** 明細の部位名の列（画面の左から6列目） */
export const SHEET_PART_NAME_COLUMN = SHEET_PASTE_FIELDS.indexOf("partName");

function numberOf(text: string): number | null {
  const value = Number(text.trim());
  return text.trim() !== "" && Number.isFinite(value) ? value : null;
}

function assignCell(
  detail: CalcDetail,
  line: CalcLine,
  field: SheetPasteField,
  text: string,
): void {
  if (field === null || field === "setPartName") return;
  switch (field) {
    case "subjectId":
      detail.subjectId = numberOf(text);
      break;
    case "partNumber":
      detail.partNumber = numberOf(text);
      break;
    case "detailNumber":
      detail.detailNumber = numberOf(text);
      break;
    case "coefficient":
      detail.coefficient = coefficientOf(text, detail.coefficient);
      break;
    case "comment":
      line.comment = text;
      break;
    case "formulaA":
      line.formulaA = text;
      break;
    case "formulaB":
      line.formulaB = text;
      break;
    default:
      detail[field] = text;
  }
}

function gridRows(sets: CalcSet[]): { setIndex: number; rowIndex: number }[] {
  const rows: { setIndex: number; rowIndex: number }[] = [];
  sets.forEach((set, setIndex) => {
    if (isCommentSet(set)) return;
    for (let rowIndex = 0; rowIndex < setRowCount(set); rowIndex += 1)
      rows.push({ setIndex, rowIndex });
  });
  return rows;
}

/**
 * カーソルのある列から、画面の並びどおりにエクセルの表を取り込む。
 * 部位ID・名称IDなどの左側の列に貼り付けても列がずれない。
 */
export function pasteSheet(
  details: CalcDetail[],
  lines: CalcLine[],
  startIndex: number,
  startColumn: number,
  clipboardText: string,
): { details: CalcDetail[]; lines: CalcLine[] } {
  const matrix = normalizePastedMatrix(parseTsv(clipboardText));
  const nextDetails = [...details];
  const nextLines = [...lines];
  const at = Math.min(Math.max(startIndex, 0), nextDetails.length);
  matrix.forEach((row, offset) => {
    const index = at + offset;
    const detail = { ...(nextDetails[index] ?? calcDetail()) };
    const line = { ...(nextLines[index] ?? calcLine()) };
    row.forEach((text, cell) => {
      const field =
        SHEET_PASTE_FIELDS[Math.max(startColumn, 0) + cell] ?? undefined;
      if (field !== undefined) assignCell(detail, line, field, text);
    });
    if (index < nextDetails.length) nextDetails[index] = detail;
    else nextDetails.push(detail);
    if (index < nextLines.length) nextLines[index] = line;
    else nextLines.push(line);
  });
  return { details: nextDetails, lines: fillLines(nextDetails, nextLines) };
}

export function cellsAsTsv(
  sets: CalcSet[],
  rowFrom: number,
  rowTo: number,
  colFrom: number,
  colTo: number,
): string {
  const rows = gridRows(sets);
  const firstRow = Math.max(0, Math.min(rowFrom, rowTo));
  const lastRow = Math.min(rows.length - 1, Math.max(rowFrom, rowTo));
  const firstCol = Math.max(0, Math.min(colFrom, colTo));
  const lastCol = Math.min(
    SHEET_PASTE_FIELDS.length - 1,
    Math.max(colFrom, colTo),
  );
  const output: string[][] = [];
  for (let gridRow = firstRow; gridRow <= lastRow; gridRow += 1) {
    const location = rows[gridRow];
    if (!location) continue;
    const set = sets[location.setIndex];
    const detail = set.details[location.rowIndex];
    const line = set.lines[location.rowIndex];
    output.push(
      Array.from({ length: lastCol - firstCol + 1 }, (_, offset) => {
        const field = SHEET_PASTE_FIELDS[firstCol + offset];
        if (field === null) return "";
        if (field === "setPartName")
          return location.rowIndex === 0 ? set.partName : "";
        if (field === "comment" || field === "formulaA" || field === "formulaB")
          return line?.[field] ?? "";
        if (!detail) return "";
        switch (field) {
          case "subjectId":
          case "partNumber":
            return detail[field] === null ? "" : String(detail[field]);
          case "detailNumber":
            return detail.detailNumber?.toFixed(2) ?? "";
          case "coefficient":
            return String(detail.coefficient);
          default:
            return detail[field];
        }
      }),
    );
  }
  return toTsv(output);
}

export function pasteCells(
  sets: CalcSet[],
  startRow: number,
  startCol: number,
  text: string,
): CalcSet[] {
  const lastSetIndex = sets.findLastIndex((set) => !isCommentSet(set));
  if (lastSetIndex < 0) return sets;
  const matrix = normalizePastedMatrix(parseTsv(text));
  if (matrix.length === 0) return sets;

  const next = [...sets];
  const drafts = new Map<number, CalcSet>();
  const getDraft = (setIndex: number): CalcSet => {
    let draft = drafts.get(setIndex);
    if (!draft) {
      const original = next[setIndex];
      draft = {
        ...original,
        details: [...original.details],
        lines: [...original.lines],
      };
      drafts.set(setIndex, draft);
      next[setIndex] = draft;
    }
    return draft;
  };
  const rows = gridRows(sets);
  const firstRow = Math.max(0, startRow);
  matrix.forEach((row, rowOffset) => {
    const gridRow = firstRow + rowOffset;
    while (gridRow >= rows.length) {
      const last = getDraft(lastSetIndex);
      const rowIndex = setRowCount(last);
      const details = [...last.details];
      const lines = [...last.lines];
      while (details.length <= rowIndex) details.push(calcDetail());
      while (lines.length <= rowIndex) lines.push(calcLine());
      const extended = { ...last, details, lines };
      drafts.set(lastSetIndex, extended);
      next[lastSetIndex] = extended;
      rows.push({ setIndex: lastSetIndex, rowIndex });
    }
    const { setIndex, rowIndex } = rows[gridRow];
    const draft = getDraft(setIndex);
    const details = [...draft.details];
    const lines = [...draft.lines];
    while (details.length <= rowIndex) details.push(calcDetail());
    while (lines.length <= rowIndex) lines.push(calcLine());
    const detail = { ...details[rowIndex] };
    const line = { ...lines[rowIndex] };
    row.forEach((value, cell) => {
      const field =
        SHEET_PASTE_FIELDS[Math.max(startCol, 0) + cell] ?? undefined;
      if (field !== undefined) assignCell(detail, line, field, value);
    });
    details[rowIndex] = detail;
    lines[rowIndex] = line;
    const updated = { ...draft, details, lines };
    drafts.set(setIndex, updated);
    next[setIndex] = updated;
  });
  drafts.forEach((set, setIndex) => {
    next[setIndex] = {
      ...set,
      lines: fillLines(set.details, set.lines),
    };
  });
  return next;
}

export function fillCells(
  sets: CalcSet[],
  rowFrom: number,
  rowTo: number,
  colFrom: number,
  colTo: number,
  text: string,
): CalcSet[] {
  const rows = gridRows(sets);
  const firstRow = Math.max(0, Math.min(rowFrom, rowTo));
  const lastRow = Math.min(rows.length - 1, Math.max(rowFrom, rowTo));
  const firstCol = Math.max(0, Math.min(colFrom, colTo));
  const lastCol = Math.min(
    SHEET_PASTE_FIELDS.length - 1,
    Math.max(colFrom, colTo),
  );
  if (lastRow < firstRow || lastCol < firstCol) return sets;

  const next = [...sets];
  const drafts = new Map<number, CalcSet>();
  for (let gridRow = firstRow; gridRow <= lastRow; gridRow += 1) {
    const { setIndex, rowIndex } = rows[gridRow];
    const original = drafts.get(setIndex) ?? next[setIndex];
    const details = [...original.details];
    const lines = [...original.lines];
    while (details.length <= rowIndex) details.push(calcDetail());
    while (lines.length <= rowIndex) lines.push(calcLine());
    const detail = { ...details[rowIndex] };
    const line = { ...lines[rowIndex] };
    for (let col = firstCol; col <= lastCol; col += 1) {
      const field = SHEET_PASTE_FIELDS[col];
      if (field !== null) assignCell(detail, line, field, text);
    }
    details[rowIndex] = detail;
    lines[rowIndex] = line;
    const updated = { ...original, details, lines };
    drafts.set(setIndex, updated);
    next[setIndex] = updated;
  }
  drafts.forEach((set, setIndex) => {
    next[setIndex] = {
      ...set,
      lines: fillLines(set.details, set.lines),
    };
  });
  return next;
}

/** 明細1件をExcelへ貼れる形（1行）にする */
export function detailAsTsv(detail: CalcDetail): string {
  return toTsv([
    [
      detail.partName,
      detail.name,
      detail.descriptionUpper,
      detail.descriptionLower,
      detail.unit,
      String(detail.coefficient),
      detail.remarksUpper,
      detail.remarksLower,
      detail.estimateDisplay,
    ],
  ]);
}

/** 明細1件と計算式1行を、コピー用の1行（列はROW_PASTE_COLUMNS）にする */
function rowCells(
  detail: CalcDetail | undefined,
  line: CalcLine | undefined,
): string[] {
  return [
    detail?.partName ?? "",
    detail?.name ?? "",
    detail?.descriptionUpper ?? "",
    detail?.descriptionLower ?? "",
    detail?.unit ?? "",
    detail === undefined ? "" : String(detail.coefficient),
    detail?.remarksUpper ?? "",
    detail?.remarksLower ?? "",
    detail?.estimateDisplay ?? "",
    line?.comment ?? "",
    line?.formulaA ?? "",
    line?.formulaB ?? "",
  ];
}

/** 選んだ行（明細＋計算式）をExcelへ貼れる形にする */
export function rowsAsTsv(details: CalcDetail[], lines: CalcLine[]): string {
  const rowCount = Math.max(details.length, lines.length, 1);
  const matrix: string[][] = [];
  for (let index = 0; index < rowCount; index += 1) {
    matrix.push(rowCells(details[index], lines[index]));
  }
  return toTsv(matrix);
}

/** セット1つをExcelへ貼れる形（明細と計算式を横に並べる）にする */
export function setAsTsv(set: CalcSet): string {
  const rowCount = Math.max(set.details.length, set.lines.length, 1);
  const matrix: string[][] = [];
  for (let index = 0; index < rowCount; index += 1) {
    const cells = rowCells(set.details[index], set.lines[index]);
    // セットの部位名は、明細に部位名が無いときだけ1行目へ入れる
    if (index === 0 && cells[0] === "") cells[0] = set.partName;
    matrix.push(cells);
  }
  return toTsv(matrix);
}

/**
 * 明細と計算式を横に並べた表（ROW_PASTE_COLUMNS）を取り込む。
 * 計算式の列が無い表（明細だけ）でも貼り付けできる。
 */
export function pasteRows(
  details: CalcDetail[],
  lines: CalcLine[],
  startIndex: number,
  clipboardText: string,
): { details: CalcDetail[]; lines: CalcLine[] } {
  const matrix = normalizePastedMatrix(parseTsv(clipboardText));
  const nextDetails = pasteDetails(details, startIndex, clipboardText);
  const nextLines = [...lines];
  const at = Math.min(Math.max(startIndex, 0), nextDetails.length);
  matrix.forEach((row, offset) => {
    if (row.length <= DETAIL_COLUMN_COUNT) return;
    const index = at + offset;
    const base = nextLines[index] ?? calcLine();
    const merged: CalcLine = {
      ...base,
      comment: row[DETAIL_COLUMN_COUNT] ?? base.comment,
      formulaA: row[DETAIL_COLUMN_COUNT + 1] ?? base.formulaA,
      formulaB: row[DETAIL_COLUMN_COUNT + 2] ?? base.formulaB,
      // 記号はセットに1つなので貼り付けでは動かさない
      bSymbol: base.bSymbol,
    };
    if (index < nextLines.length) nextLines[index] = merged;
    else nextLines.push(merged);
  });
  return { details: nextDetails, lines: fillLines(nextDetails, nextLines) };
}

/**
 * コピーした行（※行を含む）をセットの並びに戻す。
 * ※行とセットの区切りで分けるので、貼り付けても並びと左端の部位が変わらない。
 */
export function rowsToSets(
  details: CalcDetail[],
  lines: CalcLine[],
  banners: CopiedBanner[],
  parts: CopiedPart[],
): CalcSet[] {
  const created: CalcSet[] = [];
  const clamp = (at: number): number =>
    Math.min(Math.max(at, 0), details.length);
  const partAt = new Map<number, CopiedPart>();
  parts.forEach((part) => partAt.set(clamp(part.at), part));
  let from = 0;
  const pushRows = (to: number): void => {
    if (to <= from) return;
    const chunk = details.slice(from, to);
    const part = partAt.get(from);
    const setLines = padLines(chunk, lines.slice(from, to));
    created.push({
      ...calcSet(0),
      partNumber: part?.partNumber ?? null,
      partName: part?.partName ?? "",
      details: chunk,
      lines: withSetSymbol(setLines, copiedSymbol(setLines)),
    });
    from = to;
  };
  const stops = [
    ...new Set([...banners, ...parts].map((item) => clamp(item.at))),
  ].sort((a, b) => a - b);
  stops.forEach((at) => {
    pushRows(at);
    banners
      .filter((banner) => clamp(banner.at) === at)
      .forEach((banner) =>
        created.push(commentSet(banner.text, banner.color, banner.text2)),
      );
  });
  pushRows(details.length);
  return created;
}

/** 明細を写す（IDは新しくする。写し元の明細IDは根拠として残す） */
export function duplicateDetail(detail: CalcDetail): CalcDetail {
  const { id: _id, ...rest } = detail;
  return calcDetail(rest);
}

/** 計算式行を写す（IDは新しくする） */
export function duplicateLine(line: CalcLine): CalcLine {
  const { id: _id, ...rest } = line;
  return calcLine(rest);
}

/** セットを写す（セットIDと行IDを新しくする） */
export function duplicateSet(set: CalcSet): CalcSet {
  const created = calcSet(0);
  return {
    ...created,
    partNumber: set.partNumber,
    partName: set.partName,
    banner: set.banner ? { ...set.banner } : null,
    details: set.details.map(duplicateDetail),
    lines: set.lines.map(duplicateLine),
  };
}
