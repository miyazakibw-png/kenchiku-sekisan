import type {
  CalcType,
  EstimateRow,
  EstimateRowDraft,
  MasterEntry,
} from "@shared/types";
import { resolveMasterName } from "@shared/masters";
import type { GridColumn } from "../grid/gridClipboard";
import { parseSize } from "../fittings/fittingRows";

/** 計算タイプ（計算書書式）の既定値。書式マスターの先頭を使う */
export const DEFAULT_CALC_TYPE = "room";
const INITIAL_EMPTY_ROWS = 30;

export function toDrafts(rows: EstimateRow[]): EstimateRowDraft[] {
  return rows.map(
    ({ id, projectId: _projectId, displayOrder: _displayOrder, ...rest }) => ({
      id,
      ...rest,
    }),
  );
}

export function emptyRow(
  calcType: CalcType = DEFAULT_CALC_TYPE,
): EstimateRowDraft {
  return {
    id: null,
    rowType: "room",
    part1: "",
    part2: "",
    part2Split: 0,
    formwork: "",
    part3: "",
    ceilingHeight: null,
    ceilingHeightFormula: "",
    multiplier: 1,
    note: "",
    calcType,
  };
}

export function withInitialRows(rows: EstimateRowDraft[]): EstimateRowDraft[] {
  return rows.length > 0
    ? rows
    : Array.from({ length: INITIAL_EMPTY_ROWS }, () => emptyRow());
}

export function subtotalRow(): EstimateRowDraft {
  return { ...emptyRow(), rowType: "subtotal", part3: "小計", multiplier: 0 };
}

/**
 * 小計行に入れる部位ごとの数量合計。
 * ひとつ上の小計行の次から、その小計行の直前までの行を足す。
 */
export function subtotalSums(
  rows: EstimateRowDraft[],
  parts: string[],
  quantityOf: (row: EstimateRowDraft, partName: string) => number | null,
): (Record<string, number> | null)[] {
  const sums: (Record<string, number> | null)[] = rows.map(() => null);
  let running: Record<string, number> = {};
  rows.forEach((row, index) => {
    if (row.rowType === "subtotal") {
      sums[index] = running;
      running = {};
      return;
    }
    parts.forEach((part) => {
      const value = quantityOf(row, part);
      if (value === null) return;
      running[part] = (running[part] ?? 0) + value;
    });
  });
  return sums;
}

/**
 * 部位Ⅰ＋部位Ⅱ＋部位Ⅲが同じ部屋の行に印を付ける（重複＝true）。
 * 部位Ⅰ・部位Ⅱが空欄の行は、上の行の内容を引き継いだものとして見る。
 * 同じ部屋名が複数あると、集計書の数量根拠や軸組の「置ける部屋」で見分けられないため。
 */
export function duplicateRoomFlags(
  rows: readonly EstimateRowDraft[],
): boolean[] {
  const inherited = { part1: "", part2: "" };
  const keys = rows.map((row): string | null => {
    if (row.part1.trim() !== "") inherited.part1 = row.part1.trim();
    if (row.part2.trim() !== "") inherited.part2 = row.part2.trim();
    if (row.rowType !== "room") return null;
    const part3 = row.part3.trim();
    if (part3 === "") return null;
    return `${inherited.part1}\u0000${inherited.part2}\u0000${part3}`;
  });
  const counts = new Map<string, number>();
  keys.forEach((key) => {
    if (key === null) return;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return keys.map((key) => key !== null && (counts.get(key) ?? 0) > 1);
}

/** 天井高さ・倍率の表示（未入力は空欄） */
export function formatNumber(value: number | null, decimals = 2): string {
  return value === null ? "" : value.toFixed(decimals);
}

export function parseNumber(text: string): {
  value: number | null;
  error?: string;
} {
  const trimmed = text
    .trim()
    .replace(/[０-９．－]/g, (c) =>
      String.fromCharCode(c.charCodeAt(0) - 0xfee0),
    );
  if (trimmed === "") return { value: null };
  const value = Number(trimmed);
  if (Number.isNaN(value))
    return { value: null, error: "数値で入力してください" };
  return { value: Math.round(value * 100) / 100 };
}

/** 倍率は -999.99〜999.99 の範囲 */
export function parseMultiplier(text: string): {
  value: number | null;
  error?: string;
} {
  const parsed = parseNumber(text);
  if (parsed.error || parsed.value === null) return parsed;
  if (parsed.value < -999.99 || parsed.value > 999.99) {
    return { value: null, error: "倍率は -999.99〜999.99 で入力してください" };
  }
  return parsed;
}

/**
 * 部位Ⅰ・部位Ⅱ・型枠は未入力なら入力のある上の行を引き継ぐ。
 * 小計行は部位の区切りには使わず、直前の値をそのまま持ち越す。
 */
export function resolveInherited(rows: EstimateRowDraft[]): {
  part1: string;
  part2: string;
  part2Split: number;
  formwork: string;
}[] {
  let part1 = "";
  let part2 = "";
  let part2Split = 0;
  let formwork = "";
  return rows.map((row) => {
    if (row.part1.trim() !== "") part1 = row.part1;
    if (row.part2.trim() !== "") {
      part2 = row.part2;
      part2Split = row.part2Split;
    }
    if (row.formwork.trim() !== "") formwork = row.formwork;
    return {
      part1,
      part2,
      part2Split: row.part2.trim() !== "" ? row.part2Split : part2Split,
      formwork,
    };
  });
}

export function estimateTabKey(inh: { part1: string; part2: string }): string {
  return `${inh.part1.trim()}\u0000${inh.part2.trim()}`;
}

export function buildEstimateTabs(
  rows: readonly EstimateRowDraft[],
  inherited: readonly { part1: string; part2: string }[],
): { key: string; label: string }[] {
  const tabs = new Map<string, string>();
  rows.forEach((row, index) => {
    if (row.rowType === "subtotal") return;
    const part1 = inherited[index].part1.trim();
    const part2 = inherited[index].part2.trim();
    const key = estimateTabKey({ part1, part2 });
    if (tabs.has(key)) return;
    tabs.set(
      key,
      part1 && part2 ? `${part1}：${part2}` : part1 || part2 || "（部位なし）",
    );
  });
  return [...tabs].map(([key, label]) => ({ key, label }));
}

export function visibleEstimateRows(
  rows: readonly EstimateRowDraft[],
  inherited: readonly { part1: string; part2: string }[],
  activeKeys: readonly string[],
): boolean[] {
  if (activeKeys.length === 0) return rows.map(() => true);
  const active = new Set(activeKeys);
  const visible: boolean[] = [];
  rows.forEach((row, index) => {
    visible[index] =
      row.rowType === "subtotal"
        ? index > 0 && visible[index - 1] === true
        : active.has(estimateTabKey(inherited[index]));
  });
  return visible;
}

/**
 * 計算書に出す部屋名（部位Ⅱ＋部位Ⅲ）を行IDごとに作る。
 * 部位Ⅱが空欄の行は、入力のある上の行から引き継いだ内容を使う。
 */
export function roomNamesByRowId(
  rows: EstimateRowDraft[],
): Map<number, string> {
  const inherited = resolveInherited(rows);
  const names = new Map<number, string>();
  rows.forEach((row, index) => {
    if (row.id === null) return;
    names.set(row.id, `${inherited[index].part2} ${row.part3}`.trim());
  });
  return names;
}

export function insertRow(
  rows: EstimateRowDraft[],
  index: number,
): EstimateRowDraft[] {
  const at = Math.min(Math.max(index, 0), rows.length);
  return [...rows.slice(0, at), emptyRow(), ...rows.slice(at)];
}

export function removeRow(
  rows: EstimateRowDraft[],
  index: number,
): EstimateRowDraft[] {
  if (index < 0 || index >= rows.length) return rows;
  return rows.filter((_row, i) => i !== index);
}

export function updateRow(
  rows: EstimateRowDraft[],
  index: number,
  patch: Partial<EstimateRowDraft>,
): EstimateRowDraft[] {
  return rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
}

export function moveRow(
  rows: EstimateRowDraft[],
  from: number,
  to: number,
): EstimateRowDraft[] {
  if (
    from < 0 ||
    from >= rows.length ||
    to < 0 ||
    to >= rows.length ||
    from === to
  )
    return rows;
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * 他の行（同物件・他物件）を貼り込む。
 * IDを外して新しい行として複製するので、コピー元とは切り離される。
 * 元の行IDは copySourceId に残し、保存時に計算書の中身も複製する。
 */
export function copyRowsInto(
  rows: EstimateRowDraft[],
  index: number,
  copied: EstimateRowDraft[],
): EstimateRowDraft[] {
  const at = Math.min(Math.max(index, 0), rows.length);
  const cloned = copied.map((row) => ({
    ...row,
    id: null,
    copySourceId: row.id ?? row.copySourceId ?? null,
  }));
  return [...rows.slice(0, at), ...cloned, ...rows.slice(at)];
}

export function hasRowInput(row: EstimateRowDraft): boolean {
  return (
    row.rowType === "room" &&
    (row.part1.trim() !== "" ||
      row.part2.trim() !== "" ||
      row.formwork.trim() !== "" ||
      row.part3.trim() !== "" ||
      row.ceilingHeight !== null ||
      row.part2Split === 1)
  );
}

/** 空の行で計算書にも何も入っていない行は印刷しない */
export function isPrintableSheetRow(
  row: EstimateRowDraft,
  filled: Record<number, CalcType[]>,
): boolean {
  return (
    row.rowType !== "subtotal" &&
    row.id !== null &&
    (hasRowInput(row) || (filled[row.id] ?? []).includes(row.calcType))
  );
}

/**
 * 他の行を上書きで貼り込む（カーソルの行から、控えた行数だけ置き換える）。
 * 入力のある部屋行は入力を残し、計算書の複製元を設定する。
 * それ以外は新しい行として置き換え、足りない分は末尾へ足す。
 */
export function overwriteRowsInto(
  rows: EstimateRowDraft[],
  index: number,
  copied: EstimateRowDraft[],
): EstimateRowDraft[] {
  const at = Math.min(Math.max(index, 0), rows.length);
  const pasted = copied.map((source, offset) => {
    const target = rows[at + offset];
    if (
      target === undefined ||
      source.rowType !== "room" ||
      !hasRowInput(target)
    ) {
      return {
        ...source,
        id: null,
        copySourceId: source.id ?? source.copySourceId ?? null,
      };
    }

    const sourceId = source.id ?? source.copySourceId;
    if (sourceId === target.id) return target;

    const targetPart2 = target.part2.trim() !== "";
    return {
      ...target,
      id: target.id,
      part1: target.part1.trim() !== "" ? target.part1 : source.part1,
      part2: targetPart2 ? target.part2 : source.part2,
      part2Split: targetPart2 ? target.part2Split : source.part2Split,
      formwork:
        target.formwork.trim() !== "" ? target.formwork : source.formwork,
      part3: target.part3.trim() !== "" ? target.part3 : source.part3,
      ceilingHeight:
        target.ceilingHeight !== null
          ? target.ceilingHeight
          : source.ceilingHeight,
      ceilingHeightFormula:
        target.ceilingHeight !== null
          ? target.ceilingHeightFormula
          : source.ceilingHeightFormula,
      multiplier: target.multiplier,
      note: target.note.trim() !== "" ? target.note : source.note,
      calcType: source.calcType,
      rowType: "room" as const,
      copySourceId: source.id ?? source.copySourceId ?? null,
    };
  });
  return [...rows.slice(0, at), ...pasted, ...rows.slice(at + pasted.length)];
}

/** Excelからの貼り付け・コピーで扱う列（画面の列順と同じ） */
export function buildEstimateColumns(
  formworks: MasterEntry[],
): GridColumn<EstimateRowDraft>[] {
  return [
    {
      key: "part1",
      label: "部位Ⅰ",
      get: (row) => row.part1,
      set: (row, value) => ({ row: { ...row, part1: value.trim() } }),
    },
    {
      key: "part2",
      label: "部位Ⅱ",
      get: (row) => row.part2,
      set: (row, value) => ({ row: { ...row, part2: value.trim() } }),
    },
    {
      key: "part2Split",
      label: "部位Ⅱ別仕訳",
      get: (row) => (row.part2Split === 1 ? "✔" : ""),
      set: (row, value) => ({
        row: {
          ...row,
          part2Split: /^(✔|✓|1|レ|○|o|O|x|X)$/.test(value.trim()) ? 1 : 0,
        },
      }),
    },
    {
      key: "formwork",
      label: "型枠",
      get: (row) => row.formwork,
      set: (row, value) => ({
        row: { ...row, formwork: resolveMasterName(formworks, value) },
      }),
    },
    {
      key: "part3",
      label: "部位Ⅲ（部屋名）",
      get: (row) => row.part3,
      // 部屋名は記号を含め自由入力（Excelのシート名制限は無い）
      set: (row, value) => ({ row: { ...row, part3: value } }),
    },
    {
      key: "ceilingHeight",
      label: "天井高さ",
      get: (row) => formatNumber(row.ceilingHeight),
      set: (row, value) => {
        const parsed = parseSize(value);
        return parsed.error
          ? { row, error: parsed.error }
          : {
              row: {
                ...row,
                ceilingHeight: parsed.value,
                ceilingHeightFormula: parsed.formula,
              },
            };
      },
    },
    {
      key: "multiplier",
      label: "倍率",
      get: (row) => String(row.multiplier),
      set: (row, value) => {
        const parsed = parseMultiplier(value);
        if (parsed.error) return { row, error: parsed.error };
        return { row: { ...row, multiplier: parsed.value ?? 1 } };
      },
    },
    {
      key: "note",
      label: "備考",
      get: (row) => row.note,
      set: (row, value) => ({ row: { ...row, note: value } }),
    },
  ];
}
