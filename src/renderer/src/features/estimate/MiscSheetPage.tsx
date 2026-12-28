import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  Detail,
  MasterEntry,
  MasterOptions,
  MiscSheet,
  ProjectSummary,
} from "@shared/types";
import {
  cellValue,
  columnTotal,
  isEmptyColumn,
  miscColumn,
  miscRow,
  syncRowsFromEstimate,
  type MiscColumn,
  type MiscRow,
} from "../../../../core/misc/miscSheet";
import PickInput, { type PickEntry } from "../../components/PickInput";
import { resolvePartNumberInput } from "./partNumberInput";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";
import { useUndoRedo } from "../../hooks/useUndoRedo";
import { useZoomScreen } from "../../hooks/useDisplayZoom";
import "./RoomCalcSheet.css";
import "./EstimatePartsPage.css";
import "./MiscSheetPage.css";

interface Props {
  project: ProjectSummary;
  options: MasterOptions;
  /** 管理表で選んだ表 */
  sheetId: number;
  onBack: () => void;
}

function parseJson<T>(json: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed === null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/** マスターの番号でも名前でも選べるようにする（RoomCalcSheetと同じ考え方） */
function pickMaster(
  entries: MasterEntry[],
  text: string,
): { id: number | null; name: string } {
  const value = text.trim();
  if (value === "") return { id: null, name: "" };
  const byId = entries.find((entry) => String(entry.id) === value);
  if (byId) return { id: byId.id, name: byId.name };
  const byName = entries.find((entry) => entry.name === value);
  if (byName) return { id: byName.id, name: byName.name };
  return { id: null, name: value };
}

/** 明細（タテ1列）の見出し。上から順に1行ずつ出す */
type HeadKind = "subject" | "pickupPart" | "detailNumber" | "unit" | "text";

const HEADS: { key: keyof MiscColumn; label: string; kind: HeadKind }[] = [
  { key: "subjectId", label: "科目", kind: "subject" },
  { key: "partNumber", label: "部位ID", kind: "pickupPart" },
  { key: "detailNumber", label: "名称ID", kind: "detailNumber" },
  { key: "partName", label: "部位", kind: "text" },
  { key: "name", label: "名称", kind: "text" },
  { key: "descriptionUpper", label: "摘要(上段)", kind: "text" },
  { key: "descriptionLower", label: "摘要(下段)", kind: "text" },
  { key: "unit", label: "単位", kind: "unit" },
  { key: "remarksUpper", label: "備考(上段)", kind: "text" },
  { key: "remarksLower", label: "備考(下段)", kind: "text" },
];

/** 呼出先（計算書と同じ。この表は1列＝1明細なのでセット明細は使わない） */
type CallSource = "basic" | "project";

const SOURCE_LABEL: Record<CallSource, string> = {
  basic: "基準マスター（明細）",
  project: "工事マスター（明細）",
};

const LEFT_LABELS = [
  "部位Ⅰ",
  "部位Ⅱ",
  "部位Ⅱ別仕訳",
  "部位Ⅲ（部屋名）",
  "倍率",
];
const LEFT_DEFAULTS = [90, 90, 80, 150, 56];
/** タテの明細（列）の標準の幅 */
const COLUMN_DEFAULT = 221;
/** 列幅は文字が見えなくなるほど細くできる */
const MIN_WIDTH = 8;

/** 列幅（左の4列＋明細の列ごと）をこのパソコンに覚えておく */
function readWidths(key: string): Record<string, number> {
  const saved = window.localStorage.getItem(key);
  if (saved === null) return {};
  try {
    const parsed: unknown = JSON.parse(saved);
    if (parsed === null || typeof parsed !== "object") return {};
    const result: Record<string, number> = {};
    Object.entries(parsed as Record<string, unknown>).forEach(([id, value]) => {
      if (typeof value === "number" && value >= MIN_WIDTH) result[id] = value;
    });
    return result;
  } catch {
    return {};
  }
}

function textOf(column: MiscColumn, key: keyof MiscColumn): string {
  const value = column[key];
  if (value === null) return "";
  return typeof value === "string" ? value : String(value);
}

/**
 * 部位別雑・金物入力表。
 * 明細を1列ずつタテに書き、部屋（部位別入力表の行）をヨコに並べて数量を拾う。
 * 集計では「その部屋の計算書に入れた」のと同じ扱いになる。
 */
export default function MiscSheetPage({
  project,
  options,
  sheetId,
  onBack,
}: Props): JSX.Element {
  useZoomScreen("sheet:misc");
  const [sheet, setSheet] = useState<MiscSheet | null>(null);
  const [columns, setColumns] = useState<MiscColumn[]>([]);
  const [rows, setRows] = useState<MiscRow[]>([]);
  const [message, setMessage] = useState("");
  /** カーソル（選んでいる明細の列と部屋の行） */
  const [pickedColumn, setPickedColumn] = useState<string | null>(null);
  const [pickedRow, setPickedRow] = useState<string | null>(null);
  /** 名称ID欄の候補（選んだ科目の明細） */
  const [numberOptions, setNumberOptions] = useState<Detail[]>([]);
  /** 明細（列）コピーで控えた列（この計算書の中だけ） */
  const [colClipboard, setColClipboard] = useState<{
    column: MiscColumn;
    values: string[];
  } | null>(null);
  /** マスター呼出画面（計算書と同じ作り） */
  const [callOpen, setCallOpen] = useState(false);
  const [callSource, setCallSource] = useState<CallSource>("basic");
  const [callInsert, setCallInsert] = useState(false);
  const [callSubjectId, setCallSubjectId] = useState<number | null>(null);
  const [callSubjectNumber, setCallSubjectNumber] = useState("");
  const [callDetails, setCallDetails] = useState<Detail[]>([]);
  const widthKey = `misc-widths:${project.id}`;
  const [widths, setWidths] = useState<Record<string, number>>(() =>
    readWidths(`misc-widths:${project.id}`),
  );
  const widthRef = useRef(widths);
  widthRef.current = widths;
  /** 見出しを画面に残すための高さ（明細の行ごとの上からの位置） */
  const headRows = useRef<(HTMLTableRowElement | null)[]>([]);
  const [topOffsets, setTopOffsets] = useState<number[]>([]);
  const [totalTop, setTotalTop] = useState(0);

  const { markSaved } = useSaveOnLeave({ columns, rows }, () => save(true));

  /** ↶戻る・↷進む用の履歴（部屋の行と明細の列をまとめて1つの履歴にする） */
  const history = useUndoRedo<{ columns: MiscColumn[]; rows: MiscRow[] }>();
  const contentRef = useRef({ columns, rows });
  useEffect(() => {
    contentRef.current = { columns, rows };
  });

  /** 部屋の行を直す（直す前の中身を履歴へ積む） */
  const changeRows = useCallback(
    (next: React.SetStateAction<MiscRow[]>): void => {
      history.push(contentRef.current);
      setRows(next);
    },
    [history],
  );

  /** 明細の列を直す（直す前の中身を履歴へ積む） */
  const changeColumns = useCallback(
    (next: React.SetStateAction<MiscColumn[]>): void => {
      history.push(contentRef.current);
      setColumns(next);
    },
    [history],
  );

  const undo = useCallback((): void => {
    const previous = history.undo(contentRef.current);
    if (previous === null) {
      setMessage("戻せる操作がありません");
      return;
    }
    setColumns(previous.columns);
    setRows(previous.rows);
    setMessage("1つ前に戻しました（保存すると確定します）");
  }, [history]);

  const redo = useCallback((): void => {
    const next = history.redo(contentRef.current);
    if (next === null) {
      setMessage("進める操作がありません");
      return;
    }
    setColumns(next.columns);
    setRows(next.rows);
    setMessage("1つ先へ進めました（保存すると確定します）");
  }, [history]);

  const save = useCallback(
    async (quiet = false): Promise<void> => {
      if (!sheet) return;
      const saved = await window.sekisan.saveMiscSheet({
        id: sheet.id,
        name: sheet.name,
        columnsJson: JSON.stringify(columns),
        rowsJson: JSON.stringify(rows),
        note: sheet.note,
      });
      setSheet(saved);
      markSaved({ columns, rows });
      if (!quiet) setMessage("保存しました（集計実行で集計書に入ります）");
    },
    [columns, markSaved, rows, sheet],
  );

  useEffect(() => {
    void (async () => {
      const loaded = await window.sekisan.getMiscSheet(sheetId);
      const nextColumns = parseJson<MiscColumn[]>(loaded.columnsJson, []);
      const nextRows = parseJson<MiscRow[]>(loaded.rowsJson, []);
      const columnsOrOne =
        nextColumns.length > 0 ? nextColumns : [miscColumn()];
      setSheet(loaded);
      setColumns(columnsOrOne);
      setRows(nextRows);
      markSaved({ columns: columnsOrOne, rows: nextRows });
      history.clear();
    })();
    // historyは毎回作り直すので入れない（入れると明細を足すたびに読み直して消えてしまう）
  }, [markSaved, sheetId]);

  useEffect(() => {
    window.localStorage.setItem(widthKey, JSON.stringify(widths));
  }, [widthKey, widths]);

  // 呼出画面に出す明細（基準マスター＝全明細／工事マスター＝この工事でできた明細）
  useEffect(() => {
    if (!callOpen || callSubjectId === null) {
      setCallDetails([]);
      return;
    }
    void (async () =>
      setCallDetails(
        callSource === "project"
          ? await window.sekisan.listProjectDetailsInUse(
              callSubjectId,
              project.id,
            )
          : await window.sekisan.listDetails(callSubjectId, project.id),
      ))();
  }, [callOpen, callSource, callSubjectId, project.id]);

  /** 見出しの右端をドラッグして列幅を変える */
  const startResize = useCallback(
    (id: string, defaultWidth: number, event: React.MouseEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const startX = event.clientX;
      const startWidth = widthRef.current[id] ?? defaultWidth;
      const move = (e: MouseEvent): void =>
        setWidths({
          ...widthRef.current,
          [id]: Math.max(MIN_WIDTH, startWidth + e.clientX - startX),
        });
      const up = (): void => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [],
  );

  const widthOf = (id: string, defaultWidth: number): number =>
    widths[id] ?? defaultWidth;

  /** 見出し（明細の行）と左の列（部位Ⅰ〜倍率）は、スクロールしても残す */
  const leftStyle = (index: number): { left: number } => {
    let left = 0;
    for (let i = 0; i < index; i += 1)
      left += widthOf(`left${i}`, LEFT_DEFAULTS[i]);
    return { left };
  };

  /** 表の幅は列幅の合計にする（こうしないと見出しの文字で列が広がってしまう） */
  const tableWidth =
    LEFT_DEFAULTS.reduce(
      (sum, value, index) => sum + widthOf(`left${index}`, value),
      0,
    ) +
    columns.reduce(
      (sum, column) => sum + widthOf(column.id, COLUMN_DEFAULT),
      0,
    );

  useLayoutEffect(() => {
    const tops: number[] = [];
    let top = 0;
    headRows.current.forEach((row) => {
      tops.push(top);
      top += row === null ? 0 : row.getBoundingClientRect().height;
    });
    setTopOffsets((current) =>
      current.length === tops.length && current.every((v, i) => v === tops[i])
        ? current
        : tops,
    );
    setTotalTop((current) => (current === top ? current : top));
  }, [columns, rows, widths]);

  /** 部位別入力表の部屋を取り込む（入れてある数量はそのまま残す） */
  const loadRooms = useCallback(async (): Promise<void> => {
    const estimateRows = await window.sekisan.listEstimateRows(project.id);
    changeRows((current) => {
      const next = syncRowsFromEstimate(current, estimateRows);
      setMessage(`部位別入力表から ${next.length} 行を出しました`);
      return next;
    });
  }, [project.id, changeRows]);

  const editColumn = useCallback(
    (id: string, patch: Partial<MiscColumn>): void =>
      changeColumns((current) =>
        current.map((column) =>
          column.id === id ? { ...column, ...patch } : column,
        ),
      ),
    [changeColumns],
  );

  const editRow = useCallback(
    (id: string, patch: Partial<MiscRow>): void =>
      changeRows((current) =>
        current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
      ),
    [changeRows],
  );

  const editCell = useCallback(
    (rowId: string, columnId: string, text: string): void =>
      changeRows((current) =>
        current.map((row) =>
          row.id === rowId
            ? { ...row, values: { ...row.values, [columnId]: text } }
            : row,
        ),
      ),
    [changeRows],
  );

  /**
   * 行を足す（カーソルの行の上／いちばん下）。
   * 足した行はすぐ上の行を覚えておき、転記し直しても同じ場所に残す。
   */
  const addRow = useCallback(
    (insert: boolean): void => {
      const at = rows.findIndex((row) => row.id === pickedRow);
      const place = !insert || at < 0 ? rows.length : at;
      const above = place > 0 ? rows[place - 1] : null;
      const created = miscRow({
        anchorRowId: above === null ? null : above.id,
      });
      changeRows([...rows.slice(0, place), created, ...rows.slice(place)]);
      setPickedRow(created.id);
      setMessage(
        insert
          ? "行を挿入しました（転記し直しても残ります）"
          : "行を足しました（転記し直しても残ります）",
      );
    },
    [pickedRow, rows, changeRows],
  );

  /** 明細（列）を足す（カーソルの列の左／いちばん右） */
  const addColumn = useCallback(
    (insert: boolean): void => {
      const created = miscColumn();
      changeColumns((current) => {
        const at = current.findIndex((column) => column.id === pickedColumn);
        if (!insert || at < 0) return [...current, created];
        return [...current.slice(0, at), created, ...current.slice(at)];
      });
      setPickedColumn(created.id);
      setMessage(insert ? "明細を挿入しました" : "明細を足しました");
    },
    [pickedColumn, changeColumns],
  );

  /** 指定した明細（列）の左へ空の明細を挿入する */
  const insertColumnBefore = useCallback(
    (id: string): void => {
      const created = miscColumn();
      changeColumns((current) => {
        const at = current.findIndex((column) => column.id === id);
        if (at < 0) return [...current, created];
        return [...current.slice(0, at), created, ...current.slice(at)];
      });
      setPickedColumn(created.id);
      setMessage("明細を挿入しました");
    },
    [changeColumns],
  );

  /** 指定した明細（列）を左右へ動かす */
  const moveColumnById = useCallback(
    (id: string, step: number): void =>
      changeColumns((current) => {
        const at = current.findIndex((column) => column.id === id);
        const to = at + step;
        if (at < 0 || to < 0 || to >= current.length) return current;
        const next = [...current];
        const [moved] = next.splice(at, 1);
        next.splice(to, 0, moved);
        return next;
      }),
    [changeColumns],
  );

  /** 選んだ明細（列）を左右へ動かす */
  const moveColumn = useCallback(
    (step: number): void =>
      changeColumns((current) => {
        const at = current.findIndex((column) => column.id === pickedColumn);
        const to = at + step;
        if (at < 0 || to < 0 || to >= current.length) return current;
        const next = [...current];
        const [moved] = next.splice(at, 1);
        next.splice(to, 0, moved);
        return next;
      }),
    [pickedColumn, changeColumns],
  );

  /** 選んでいる明細（列）の見出しと行ごとの数量をまとめて控える */
  const copyColumn = useCallback((): void => {
    const column = columns.find((item) => item.id === pickedColumn);
    if (column === undefined) {
      setMessage("コピーする明細の列を選んでください");
      return;
    }
    const values = rows.map((row) => row.values[column.id] ?? "");
    setColClipboard({ column, values });
    setMessage(
      `⧉ 「${column.name || "明細"}」をコピーしました（貼り付けたい列を選んで「上書貼付」「挿入貼付」「追加貼付」）`,
    );
  }, [columns, pickedColumn, rows]);

  /** コピーした明細（列）を貼る（上書き＝選んでいる列／挿入＝その左／追加＝いちばん右。行ごとの数量も一緒に） */
  const pasteColumn = useCallback(
    (mode: "over" | "insert" | "append"): void => {
      if (colClipboard === null) return;
      const at = columns.findIndex((column) => column.id === pickedColumn);
      history.push(contentRef.current);
      let targetId: string;
      let nextColumns: MiscColumn[];
      if (mode === "over" && at >= 0) {
        targetId = columns[at].id;
        nextColumns = columns.map((column, index) =>
          index === at ? { ...colClipboard.column, id: column.id } : column,
        );
      } else {
        targetId = miscColumn().id;
        const created = { ...colClipboard.column, id: targetId };
        nextColumns =
          mode === "insert" && at >= 0
            ? [...columns.slice(0, at), created, ...columns.slice(at)]
            : [...columns, created];
      }
      setColumns(nextColumns);
      setRows(
        rows.map((row, index) => ({
          ...row,
          values: {
            ...row.values,
            [targetId]: colClipboard.values[index] ?? "",
          },
        })),
      );
      setPickedColumn(targetId);
      const where =
        mode === "over" ? "上書き" : mode === "insert" ? "挿入" : "追加";
      setMessage(`明細を${where}貼付しました（保存で確定）`);
    },
    [colClipboard, columns, history, pickedColumn, rows],
  );

  /** 名称ID欄に入ったとき、その科目の明細を候補として読み込む */
  const loadNumberOptions = useCallback(
    async (subjectId: number | null): Promise<void> => {
      if (subjectId === null) {
        setNumberOptions([]);
        return;
      }
      const forProject = await window.sekisan.listDetails(
        subjectId,
        project.id,
      );
      const basic = await window.sekisan.listDetails(subjectId, null);
      const numbers = new Set(forProject.map((row) => row.detailNumber));
      setNumberOptions([
        ...forProject,
        ...basic.filter((row) => !numbers.has(row.detailNumber)),
      ]);
    },
    [project.id],
  );

  /** 名称ID（明細番号）を入れたら、その明細をマスターから呼び出して列に入れる */
  const applyDetailNumber = useCallback(
    async (column: MiscColumn, text: string): Promise<void> => {
      const value = text.trim();
      if (value === "") {
        editColumn(column.id, { detailNumber: null });
        return;
      }
      const number = Number.parseFloat(value);
      if (Number.isNaN(number)) {
        setMessage("名称ID（明細番号）は数字で入れてください");
        return;
      }
      editColumn(column.id, { detailNumber: number });
      const targets =
        column.subjectId === null
          ? options.subjects.map((subject) => subject.id)
          : [column.subjectId];
      let found: Detail | undefined;
      for (const subjectKey of targets) {
        for (const scope of [project.id, null]) {
          const list = await window.sekisan.listDetails(subjectKey, scope);
          const hits = list.filter(
            (item) =>
              item.detailNumber !== null &&
              Math.abs(item.detailNumber - number) < 0.005,
          );
          if (hits.length === 0) continue;
          const part = column.partName.trim();
          found =
            (part === ""
              ? undefined
              : hits.find((item) => item.partName.trim() === part)) ?? hits[0];
          break;
        }
        if (found) break;
      }
      if (!found) {
        setMessage(`名称ID ${value} の明細が見つかりません`);
        return;
      }
      const keepPart = column.partNumber !== null || column.partName !== "";
      editColumn(column.id, {
        sourceDetailId: found.id,
        subjectId: found.subjectId,
        detailNumber: found.detailNumber,
        materialCategory: found.materialCategory || column.materialCategory,
        // 部位IDは工事マスター（明細）の通りに入れる（部位名から探さない）
        partNumber: keepPart ? column.partNumber : (found.partNumber ?? null),
        partName: keepPart ? column.partName : found.partName,
        name: found.name,
        descriptionUpper: found.descriptionUpper,
        descriptionLower: found.descriptionLower,
        unit: found.unit || column.unit,
        remarksUpper: found.remarksUpper,
        remarksLower: found.remarksLower,
      });
      setMessage(`${found.name} を呼び出しました`);
    },
    [editColumn, options.pickupParts, options.subjects, project.id],
  );

  /** 呼出画面から明細を入れる（上書き呼出＝選んだ列／挿入呼出＝その左に足す） */
  const callDetail = useCallback(
    (detail: Detail): void => {
      const patch: Partial<MiscColumn> = {
        subjectId: detail.subjectId,
        materialCategory: detail.materialCategory,
        // 部位IDは工事マスター（明細）の通りに入れる（部位名から探さない）
        partNumber: detail.partNumber ?? null,
        detailNumber: detail.detailNumber,
        partName: detail.partName,
        name: detail.name,
        descriptionUpper: detail.descriptionUpper,
        descriptionLower: detail.descriptionLower,
        unit: detail.unit,
        remarksUpper: detail.remarksUpper,
        remarksLower: detail.remarksLower,
        sourceDetailId: detail.id,
      };
      changeColumns((current) => {
        const at = current.findIndex((column) => column.id === pickedColumn);
        // 挿入呼出は左へ。上書き呼出は選んでいる列の中身をそのまま入れ替える
        if (at < 0) {
          const created = miscColumn(patch);
          setPickedColumn(created.id);
          return [...current, created];
        }
        if (callInsert) {
          const created = miscColumn(patch);
          setPickedColumn(created.id);
          return [...current.slice(0, at), created, ...current.slice(at)];
        }
        // 書き込んだら次の列へ進む（部屋計算書と同じ）。次が無ければ新しい明細列を足してそこへ進む
        const next = [
          ...current.slice(0, at),
          { ...current[at], ...patch },
          ...current.slice(at + 1),
        ];
        if (at + 1 < next.length) {
          setPickedColumn(next[at + 1].id);
          return next;
        }
        const created = miscColumn();
        setPickedColumn(created.id);
        return [...next, created];
      });
      setMessage(`${detail.name} を呼び出しました`);
    },
    [callInsert, options.pickupParts, pickedColumn],
  );

  const totals = useMemo(
    () =>
      new Map(
        columns.map((column) => [
          column.id,
          columnTotal({ columns, rows }, column.id),
        ]),
      ),
    [columns, rows],
  );

  const subjectEntries: PickEntry[] = useMemo(
    () =>
      options.subjects.map((subject) => ({
        value: String(subject.id),
        label: subject.name,
      })),
    [options.subjects],
  );
  const pickupPartEntries: PickEntry[] = useMemo(
    () =>
      options.pickupParts.map((part) => ({
        value: String(part.id),
        label: `${part.name}${part.note ? `　${part.note}` : ""}`,
      })),
    [options.pickupParts],
  );
  const unitEntries: PickEntry[] = useMemo(
    () =>
      options.units.map((unit) => ({
        value: unit.name,
        label: `${unit.id}　${unit.name}`,
      })),
    [options.units],
  );
  const numberEntries: PickEntry[] = useMemo(
    () =>
      numberOptions.map((item) => ({
        value: item.detailNumber?.toFixed(2) ?? "",
        label: `${item.partName} ${item.name} ${item.descriptionLower}`.trim(),
      })),
    [numberOptions],
  );

  /** 明細（列）の1マス分の入力欄 */
  const headCell = (
    column: MiscColumn,
    head: HeadKind,
    key: keyof MiscColumn,
  ): JSX.Element => {
    if (head === "subject") {
      return (
        <PickInput
          entries={subjectEntries}
          halfWidth
          value={column.subjectId === null ? "" : String(column.subjectId)}
          title={
            options.subjects.find((item) => item.id === column.subjectId)
              ?.name ?? "工種科目のID（一覧から選べます）"
          }
          onFocus={() => setPickedColumn(column.id)}
          onCommit={(text) => {
            const id = Number.parseInt(text.trim(), 10);
            editColumn(column.id, {
              subjectId: Number.isNaN(id) ? null : id,
            });
          }}
        />
      );
    }
    if (head === "pickupPart") {
      return (
        <PickInput
          entries={pickupPartEntries}
          halfWidth
          value={column.partNumber === null ? "" : String(column.partNumber)}
          title="明細用部位のID。入れると部位名にマスターの文字が入ります"
          onFocus={() => setPickedColumn(column.id)}
          onCommit={(text) => {
            const part = resolvePartNumberInput(
              options.pickupParts,
              text,
              column.partName,
            );
            editColumn(column.id, {
              partNumber: part.partNumber,
              partName: part.partName,
            });
          }}
        />
      );
    }
    if (head === "detailNumber") {
      return (
        <PickInput
          entries={numberEntries}
          halfWidth
          commitOnBlur
          value={column.detailNumber?.toFixed(2) ?? ""}
          title="明細番号を入れるとマスターの明細を呼び出します（科目を入れると一覧から選べます）"
          onFocus={() => {
            setPickedColumn(column.id);
            void loadNumberOptions(column.subjectId);
          }}
          onCommit={(text) => {
            if (text.trim() === (column.detailNumber?.toFixed(2) ?? "")) return;
            void applyDetailNumber(column, text);
          }}
        />
      );
    }
    if (head === "unit") {
      return (
        <PickInput
          entries={unitEntries}
          halfWidth
          value={column.unit}
          title="単位。番号を打つと名称に変わります"
          onFocus={() => setPickedColumn(column.id)}
          onCommit={(text) =>
            editColumn(column.id, {
              name: column.name,
              unit: pickMaster(options.units, text).name,
            })
          }
        />
      );
    }
    return (
      <input
        lang="ja"
        value={textOf(column, key)}
        onFocus={() => setPickedColumn(column.id)}
        onChange={(e) =>
          editColumn(column.id, {
            [key]: e.target.value,
          } as Partial<MiscColumn>)
        }
      />
    );
  };

  return (
    <div className="estimate-page misc-page">
      <div className="toolbar">
        <button
          type="button"
          onClick={() => {
            void (async () => {
              await save(true);
              onBack();
            })();
          }}
        >
          ← 一覧へ
        </button>
        <h2>{sheet === null ? "部位別雑・金物入力表" : sheet.name}</h2>
        <span className="project">
          {project.managementNo} {project.name}
        </span>
        <button
          type="button"
          disabled={!history.canUndo}
          title="1つ前の内容に戻します"
          onClick={undo}
        >
          ↶ 戻る
        </button>
        <button
          type="button"
          disabled={!history.canRedo}
          title="戻した内容を1つ先へ進めます"
          onClick={redo}
        >
          ↷ 進む
        </button>
        <button type="button" onClick={() => void loadRooms()}>
          📄 部位別入力表から転記
        </button>
        <button type="button" onClick={() => addRow(false)}>
          ⤓ 行追加
        </button>
        <button type="button" onClick={() => addRow(true)}>
          ⇱ 行挿入
        </button>
        <button type="button" onClick={() => addColumn(false)}>
          ➕ 明細追加
        </button>
        <button type="button" onClick={() => addColumn(true)}>
          ⇲ 明細挿入
        </button>
        <button
          type="button"
          title="選んでいる明細を左へ動かします"
          onClick={() => moveColumn(-1)}
        >
          ← 明細
        </button>
        <button
          type="button"
          title="選んでいる明細を右へ動かします"
          onClick={() => moveColumn(1)}
        >
          明細 →
        </button>
        <button
          type="button"
          title="選んでいる明細（列）を、行ごとの数量も一緒にコピーします"
          onClick={copyColumn}
        >
          ⧉ 列コピー
        </button>
        <button
          type="button"
          title="選んでいる明細の列へ、コピーした列を上書きします"
          disabled={colClipboard === null}
          onClick={() => pasteColumn("over")}
        >
          📋 上書貼付
        </button>
        <button
          type="button"
          title="選んでいる明細の列の左へ、コピーした列を挿入します"
          disabled={colClipboard === null}
          onClick={() => pasteColumn("insert")}
        >
          ⇲ 挿入貼付
        </button>
        <button
          type="button"
          title="いちばん右へ、コピーした列を足します"
          disabled={colClipboard === null}
          onClick={() => pasteColumn("append")}
        >
          ⤓ 追加貼付
        </button>
        <button
          type="button"
          className={callOpen ? "on" : ""}
          onClick={() => setCallOpen(!callOpen)}
        >
          📂 マスター呼出
        </button>
        <button type="button" onClick={() => void save()}>
          💾 保存
        </button>
        <span className="status">{message}</span>
      </div>

      {callOpen && (
        <div className="room-calc-sheet">
          <div className="call-window">
            <div className="section-bar">
              <span>マスター呼出</span>
              {(Object.keys(SOURCE_LABEL) as CallSource[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={callSource === key ? "on" : ""}
                  onClick={() => setCallSource(key)}
                >
                  {SOURCE_LABEL[key]}
                </button>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={!callInsert}
                  onChange={() => setCallInsert(false)}
                />
                上書き呼出
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={callInsert}
                  onChange={() => setCallInsert(true)}
                />
                挿入呼出
              </label>
              <span className="call-target">
                書込先：
                {pickedColumn === null
                  ? "（新しい明細）"
                  : `${columns.findIndex((column) => column.id === pickedColumn) + 1}列目`}
              </span>
              <button type="button" onClick={() => setCallOpen(false)}>
                ✕ 閉じる
              </button>
            </div>
            <div className="call-subject">
              <span>工種科目</span>
              <input
                className="num"
                value={callSubjectNumber}
                title="工種科目の番号を入れると、その科目の明細を出します"
                onChange={(e) => {
                  const text = e.target.value.trim();
                  setCallSubjectNumber(e.target.value);
                  const found = options.subjects.find(
                    (subject) => String(subject.id) === text,
                  );
                  setCallSubjectId(found?.id ?? null);
                }}
              />
              <select
                value={callSubjectId === null ? "" : String(callSubjectId)}
                onChange={(e) => {
                  const id = Number.parseInt(e.target.value, 10);
                  setCallSubjectId(Number.isNaN(id) ? null : id);
                  setCallSubjectNumber(Number.isNaN(id) ? "" : String(id));
                }}
              >
                <option value="">（工種科目を選ぶ）</option>
                {options.subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.id}：{subject.name}
                  </option>
                ))}
              </select>
              <span className="count">
                <span className="calc-value">{callDetails.length}</span>件
              </span>
            </div>
            <div className="call-scroll">
              <table className="call-table">
                {/* 部位名／名称・摘要はいまの1.5倍。表は窓より広いので横スクロール */}
                <colgroup>
                  <col className="no" />
                  <col className="no" />
                  <col className="name" />
                  <col className="desc" />
                  <col className="unit" />
                  <col className="flex" />
                </colgroup>
                <thead>
                  <tr>
                    <th className="no">部位ID</th>
                    <th className="no">番号</th>
                    <th>部位名／名称</th>
                    <th>摘要</th>
                    <th className="unit">単位</th>
                    <th>備考</th>
                  </tr>
                </thead>
                <tbody>
                  {callDetails.map((detail, index) => (
                    <tr
                      key={`${detail.id}-${index}`}
                      tabIndex={0}
                      onDoubleClick={() => callDetail(detail)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") callDetail(detail);
                      }}
                    >
                      <td className="no">{detail.partNumber ?? ""}</td>
                      <td className="no">
                        {detail.detailNumber?.toFixed(2) ?? ""}
                      </td>
                      <td>
                        <div className="upper">{detail.partName}</div>
                        <div className="lower">{detail.name}</div>
                      </td>
                      <td>
                        <div className="upper">{detail.descriptionUpper}</div>
                        <div className="lower">{detail.descriptionLower}</div>
                      </td>
                      <td className="unit">{detail.unit}</td>
                      <td>
                        <div className="upper">{detail.remarksUpper}</div>
                        <div className="lower">{detail.remarksLower}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="note">
              選んでダブルクリック（またはEnter）で呼び出します。呼出画面は閉じないので続けて呼び出せます。
            </p>
          </div>
        </div>
      )}

      <div className="misc-table-wrap">
        <table className="grid misc" style={{ width: tableWidth }}>
          <colgroup>
            {LEFT_LABELS.map((label, index) => (
              <col
                key={label}
                style={{ width: widthOf(`left${index}`, LEFT_DEFAULTS[index]) }}
              />
            ))}
            {columns.map((column) => (
              <col
                key={column.id}
                style={{ width: widthOf(column.id, COLUMN_DEFAULT) }}
              />
            ))}
          </colgroup>
          <thead>
            <tr
              ref={(el) => {
                headRows.current[0] = el;
              }}
            >
              <th
                className="head-label fix corner"
                colSpan={LEFT_LABELS.length}
                style={{ left: 0, top: topOffsets[0] ?? 0 }}
              >
                操作
              </th>
              {columns.map((column, index) => (
                <th
                  key={column.id}
                  className={
                    pickedColumn === column.id
                      ? "col fix on ops"
                      : "col fix ops"
                  }
                  style={{ top: topOffsets[0] ?? 0 }}
                  onClick={() => setPickedColumn(column.id)}
                >
                  <span className="row-move">
                    <button
                      type="button"
                      title="この列の左へ空の明細を挿入"
                      onClick={(event) => {
                        event.stopPropagation();
                        insertColumnBefore(column.id);
                      }}
                    >
                      ＋
                    </button>
                    <button
                      type="button"
                      title="右へ移動"
                      disabled={index === columns.length - 1}
                      onClick={() => moveColumnById(column.id, 1)}
                    >
                      →
                    </button>
                    <button
                      type="button"
                      title="左へ移動"
                      disabled={index === 0}
                      onClick={() => moveColumnById(column.id, -1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="row-delete"
                      title="この明細（列）を消します"
                      onClick={(event) => {
                        event.stopPropagation();
                        changeColumns((current) =>
                          current.filter((each) => each.id !== column.id),
                        );
                      }}
                    >
                      ✕
                    </button>
                  </span>
                </th>
              ))}
            </tr>
            {HEADS.map((head, headIndex) => (
              <tr
                key={String(head.key)}
                ref={(el) => {
                  headRows.current[headIndex + 1] = el;
                }}
              >
                <th
                  className="head-label fix corner"
                  colSpan={LEFT_LABELS.length}
                  style={{ left: 0, top: topOffsets[headIndex + 1] ?? 0 }}
                >
                  {head.label}
                </th>
                {columns.map((column) => (
                  <th
                    key={column.id}
                    className={
                      pickedColumn === column.id ? "col fix on" : "col fix"
                    }
                    style={{ top: topOffsets[headIndex + 1] ?? 0 }}
                    onClick={() => setPickedColumn(column.id)}
                  >
                    <span className="cellbox">
                      {headCell(column, head.kind, head.key)}
                      {headIndex === 0 && (
                        <span
                          className="resizer"
                          onMouseDown={(e) =>
                            startResize(column.id, COLUMN_DEFAULT, e)
                          }
                        />
                      )}
                    </span>
                  </th>
                ))}
              </tr>
            ))}
            <tr className="total-row">
              {LEFT_LABELS.map((label, index) => (
                <th
                  key={label}
                  className="left fix corner"
                  style={{ ...leftStyle(index), top: totalTop }}
                >
                  <span className="cellbox">
                    {label}
                    <span
                      className="resizer"
                      onMouseDown={(e) =>
                        startResize(`left${index}`, LEFT_DEFAULTS[index], e)
                      }
                    />
                  </span>
                </th>
              ))}
              {columns.map((column) => (
                <th
                  key={column.id}
                  className="num fix"
                  style={{ top: totalTop }}
                >
                  {isEmptyColumn(column)
                    ? ""
                    : (totals.get(column.id) ?? 0).toFixed(2)}
                  <button
                    type="button"
                    className="drop"
                    title="この明細（列）を消します"
                    onClick={() =>
                      changeColumns((current) =>
                        current.filter((each) => each.id !== column.id),
                      )
                    }
                  >
                    🗑
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={[
                  row.estimateRowId === null ? "added" : "",
                  pickedRow === row.id ? "on" : "",
                ]
                  .filter((each) => each !== "")
                  .join(" ")}
                title={
                  row.estimateRowId === null
                    ? "ここで足した部屋（転記し直しても残ります）"
                    : undefined
                }
              >
                <td className="part fix" style={leftStyle(0)}>
                  <input
                    lang="ja"
                    value={row.part1}
                    onFocus={() => setPickedRow(row.id)}
                    onChange={(e) => editRow(row.id, { part1: e.target.value })}
                  />
                </td>
                <td className="part fix" style={leftStyle(1)}>
                  <input
                    lang="ja"
                    value={row.part2}
                    onFocus={() => setPickedRow(row.id)}
                    onChange={(e) => editRow(row.id, { part2: e.target.value })}
                  />
                </td>
                <td className="flag fix" style={leftStyle(2)}>
                  <input
                    type="checkbox"
                    checked={row.part2Split}
                    onFocus={() => setPickedRow(row.id)}
                    onChange={(e) =>
                      editRow(row.id, { part2Split: e.target.checked })
                    }
                  />
                </td>
                <td className="room fix" style={leftStyle(3)}>
                  <span className="cellbox">
                    {row.estimateRowId === null && (
                      <span className="added-mark" title="ここで足した部屋">
                        ＋
                      </span>
                    )}
                    <input
                      lang="ja"
                      value={row.part3}
                      onFocus={() => setPickedRow(row.id)}
                      onChange={(e) =>
                        editRow(row.id, { part3: e.target.value })
                      }
                    />
                    <button
                      type="button"
                      className="drop"
                      title="この行を消します"
                      onClick={() =>
                        changeRows((current) =>
                          current.filter((each) => each.id !== row.id),
                        )
                      }
                    >
                      🗑
                    </button>
                  </span>
                </td>
                <td className="multiplier fix" style={leftStyle(4)}>
                  <input
                    value={String(row.multiplier)}
                    title="倍率"
                    onFocus={() => setPickedRow(row.id)}
                    onChange={(e) => {
                      const parsed = Number.parseFloat(e.target.value);
                      editRow(row.id, {
                        multiplier: Number.isNaN(parsed) ? 0 : parsed,
                      });
                    }}
                  />
                </td>
                {columns.map((column) => {
                  const text = row.values[column.id] ?? "";
                  const value = cellValue(text);
                  return (
                    <td
                      key={column.id}
                      className={
                        text !== "" && value === null ? "num error" : "num"
                      }
                      title={
                        value === null ? "" : `計算結果 ${value.toFixed(2)}`
                      }
                    >
                      <input
                        value={text}
                        onFocus={() => {
                          setPickedRow(row.id);
                          setPickedColumn(column.id);
                        }}
                        onChange={(e) =>
                          editCell(row.id, column.id, e.target.value)
                        }
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="hint">
        ヨコの行は「📄
        部位別入力表から転記」で部屋を出します（行追加・行挿入で自分でも足せます）。
        交わるマスに数量（計算式も入ります）を入れると、その部屋の計算書に入れたのと同じ扱いで集計します。
      </p>
    </div>
  );
}
