import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
  EstimateRow,
  EstimateRowCheck,
  EstimateRowCheckCell,
  EstimateRowDraft,
  MasterOptions,
  ProjectSummary,
} from "@shared/types";
import MasterCodeInput, {
  MasterCodeOptions,
} from "../../components/MasterCodeInput";
import { buildPastePreview } from "../grid/gridClipboard";
import {
  buildEstimateColumns,
  buildEstimateTabs,
  copyRowsInto,
  duplicateRoomFlags,
  emptyRow,
  estimateTabKey,
  formatNumber,
  hasRowInput,
  insertRow,
  moveRow,
  overwriteRowsInto,
  parseMultiplier,
  removeRow,
  resolveInherited,
  subtotalRow,
  subtotalSums,
  toDrafts,
  updateRow,
  visibleEstimateRows,
  withInitialRows,
} from "./estimateRows";
import RoomSheetPage from "./RoomSheetPage";
import FrameSheetPage from "./FrameSheetPage";
import OtherProjectPartsPicker from "./OtherProjectPartsPicker";
import GeneralSheetPage from "./GeneralSheetPage";
import PitSheetPage from "./PitSheetPage";
import { parseSize } from "../fittings/fittingRows";
import "./EstimatePartsPage.css";
import { displayedValue } from "../../../../core/room/calcSheet";
import { toHalfWidthName } from "../../../../core/text/halfWidth";
import { useTableResize } from "../../hooks/useTableResize";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";
import { ask } from "../common/askDialog";
import type { CalcDetailJump } from "./RoomCalcSheet";

export interface EstimatePartsJumpTarget {
  estimateRowId: number;
  setId?: string;
  detailId?: string;
  tick: number;
}

interface Props {
  project: ProjectSummary;
  options: MasterOptions;
  onBack: () => void;
  /** 開いたときにすぐこの行（部位別入力表の行id）の計算書を出す（建具表の「計算書」から飛んできたとき） */
  initialEstimateRowId?: number | null;
  jumpTarget?: EstimatePartsJumpTarget | null;
}

/** 計算書から拾った数量を表示するチェック列（既定は仕上） */
const CHECK_COLUMNS = ["床", "巾木", "壁", "柱", "梁", "張天井", "廻り縁"];
const ESTIMATE_PARTS_TABLE_WIDTHS_KEY = "table-widths-estimate-parts-v1";
const ESTIMATE_PARTS_CALC_TYPE_COLUMN_INDEX = 8;
const MIN_NO_COLUMN_WIDTH = 121;
const PREVIOUS_NO_COLUMN_WIDTH = 230;

function estimatePartsMinimumColumnWidth(
  table: HTMLTableElement,
  index: number,
): number {
  if (
    index !== ESTIMATE_PARTS_CALC_TYPE_COLUMN_INDEX ||
    !window.matchMedia("screen").matches
  )
    return 0;
  const select = table.querySelector<HTMLSelectElement>(
    "tbody td.calc-type select",
  );
  return select
    ? Number.parseFloat(window.getComputedStyle(select).minWidth) || 0
    : 0;
}

if (typeof window !== "undefined") {
  try {
    const savedWidths = window.localStorage.getItem(
      ESTIMATE_PARTS_TABLE_WIDTHS_KEY,
    );
    if (savedWidths) {
      const parsed: unknown = JSON.parse(savedWidths);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        const widths = parsed as Record<string, unknown>;
        if (
          typeof widths["0"] === "number" &&
          (widths["0"] < MIN_NO_COLUMN_WIDTH ||
            widths["0"] === PREVIOUS_NO_COLUMN_WIDTH)
        ) {
          window.localStorage.setItem(
            ESTIMATE_PARTS_TABLE_WIDTHS_KEY,
            JSON.stringify({ ...widths, 0: MIN_NO_COLUMN_WIDTH }),
          );
        }
      }
    }
  } catch {}
}

export default function EstimatePartsPage({
  project,
  options,
  onBack,
  initialEstimateRowId = null,
  jumpTarget = null,
}: Props): JSX.Element {
  const tableRef = useTableResize(
    ESTIMATE_PARTS_TABLE_WIDTHS_KEY,
    estimatePartsMinimumColumnWidth,
  );
  /** 計算書を開く前の画面の位置（戻ったときに同じ所を出す） */
  const pageRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef(0);
  const restoreScrollRef = useRef(false);
  const [rows, setRows] = useState<EstimateRowDraft[]>([]);
  const [activeTabs, setActiveTabs] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);
  /** 複数行選択の終わり（Shift+クリックで広げる） */
  const [selectedEnd, setSelectedEnd] = useState(0);
  const [message, setMessage] = useState("");
  const [clipboard, setClipboard] = useState<EstimateRowDraft[]>([]);
  /** 他物件の部位別入力表から部位を選んでコピーする窓を出しているか */
  const [others, setOthers] = useState(false);
  /** 計算書を開いている行（部位別入力表の行が1部屋＝1計算書） */
  const [openedSheet, setOpenedSheet] = useState<number | null>(null);
  const [activeJumpDetail, setActiveJumpDetail] =
    useState<CalcDetailJump | null>(null);
  /** 軸組の「置ける部屋」から部屋計算書へ飛んだとき、戻り先の軸組計算書 */
  const [returnSheet, setReturnSheet] = useState<number | null>(null);
  /** チェック列に表示する材種区分（仕上以外でもチェックできる） */
  const [checkCategory, setCheckCategory] = useState(
    options.materialCategories.some((category) => category.name === "仕上")
      ? "仕上"
      : (options.materialCategories[0]?.name ?? "仕上"),
  );
  /** チェック列の数量に倍率をかけるか（なしなら計算書そのままの数量） */
  const [applyMultiplier, setApplyMultiplier] = useState(false);
  const columns = useMemo(
    () => buildEstimateColumns(options.formworkCategories),
    [options.formworkCategories],
  );
  const inherited = useMemo(() => resolveInherited(rows), [rows]);
  const estimateTabs = useMemo(
    () => buildEstimateTabs(rows, inherited),
    [inherited, rows],
  );
  const visibleRows = useMemo(
    () => visibleEstimateRows(rows, inherited, activeTabs),
    [activeTabs, inherited, rows],
  );
  const activeTabsRef = useRef(activeTabs);
  activeTabsRef.current = activeTabs;
  const tabSelectionRevisionRef = useRef(0);
  const estimateTabsRef = useRef(estimateTabs);
  estimateTabsRef.current = estimateTabs;
  const activeTabsBeforePrintRef = useRef<string[] | null>(null);
  useEffect(() => {
    const selectedTabs = estimateTabs.filter((tab) =>
      activeTabs.includes(tab.key),
    );
    const normalized = selectedTabs.map((tab) => tab.key);
    if (
      normalized.length !== activeTabs.length ||
      normalized.some((key, index) => key !== activeTabs[index])
    )
      setActiveTabs(normalized);
  }, [activeTabs, estimateTabs]);
  useEffect(() => {
    const beforePrint = (): void => {
      if (activeTabsBeforePrintRef.current !== null) return;
      const currentTabs = activeTabsRef.current;
      activeTabsBeforePrintRef.current = [...currentTabs];
      if (currentTabs.length > 0) flushSync(() => setActiveTabs([]));
    };
    const afterPrint = (): void => {
      const previous = activeTabsBeforePrintRef.current;
      if (previous === null) return;
      activeTabsBeforePrintRef.current = null;
      const restored = estimateTabsRef.current
        .filter((tab) => previous.includes(tab.key))
        .map((tab) => tab.key);
      if (restored.length > 0) flushSync(() => setActiveTabs(restored));
    };
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);
  const visibleNeighbor = useCallback(
    (index: number, direction: -1 | 1): number | null => {
      if (activeTabs.length === 0) {
        const target = index + direction;
        return target >= 0 && target < rows.length ? target : null;
      }
      for (
        let target = index + direction;
        target >= 0 && target < rows.length;
        target += direction
      ) {
        if (visibleRows[target]) return target;
      }
      return null;
    },
    [activeTabs.length, rows.length, visibleRows],
  );
  /** 同じ部屋名（部位Ⅰ＋部位Ⅱ＋部位Ⅲ）が重なっている行 */
  const duplicated = useMemo(() => duplicateRoomFlags(rows), [rows]);
  /** チェック列（1部位＝名称＋数量の2列）。各行の計算書から拾う */
  const [checks, setChecks] = useState<EstimateRowCheck[]>([]);
  /** ↶戻る・↷進む用の履歴 */
  const pastRef = useRef<EstimateRowDraft[][]>([]);
  const futureRef = useRef<EstimateRowDraft[][]>([]);
  const [historyTick, setHistoryTick] = useState(0);
  /** 計算書の種類 → 表示名（他物件コピー窓の一覧で使う） */
  const calcSheetNameMap = useMemo(
    () => new Map(options.calcSheets.map((sheet) => [sheet.key, sheet.name])),
    [options.calcSheets],
  );
  const checkColumns = useMemo(
    () =>
      options.aggregationParts.length > 0
        ? options.aggregationParts.map((part) => part.name)
        : CHECK_COLUMNS,
    [options.aggregationParts],
  );
  const checkOf = useCallback(
    (rowId: number | null, partName: string) => {
      if (rowId === null) return null;
      const found = checks.find((check) => check.estimateRowId === rowId);
      return found?.cells.find((cell) => cell.partName === partName) ?? null;
    },
    [checks],
  );
  /**
   * チェック列に出す数量。数量は保存済みの内容から集計されるので、
   * 直したばかりの室数（倍率）がまだ保存前でも今の倍率で出す
   */
  const checkQuantityOf = useCallback(
    (cell: EstimateRowCheckCell, liveMultiplier: number) =>
      applyMultiplier
        ? displayedValue(
            cell.baseQuantity * (liveMultiplier === 0 ? 1 : liveMultiplier),
          )
        : cell.baseQuantity,
    [applyMultiplier],
  );

  /** 小計行に入れる部位ごとの数量合計（ひとつ上の小計行から下の分） */
  const partSums = useMemo(
    () =>
      subtotalSums(rows, checkColumns, (row, partName) => {
        const cell = checkOf(row.id, partName);
        return cell === null ? null : checkQuantityOf(cell, row.multiplier);
      }),
    [rows, checkColumns, checkOf, checkQuantityOf],
  );

  /** 行ごとに中身の入っている計算書の種類（種類を変える前の確認に使う） */
  const [filledSheets, setFilledSheets] = useState<Record<number, string[]>>(
    {},
  );

  const { markSaved } = useSaveOnLeave(rows, () => save());

  const reload = useCallback(async () => {
    const next = withInitialRows(
      toDrafts(await window.sekisan.listEstimateRows(project.id)),
    );
    setRows(next);
    markSaved(next);
    setFilledSheets(await window.sekisan.listFilledCalcSheets(project.id));
  }, [markSaved, project.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** 出所から飛んできたときは、行を読んだあとにその計算書を開く */
  const jumpedRef = useRef<string | null>(null);
  useEffect(() => {
    const estimateRowId = jumpTarget?.estimateRowId ?? initialEstimateRowId;
    const jumpKey =
      jumpTarget !== null
        ? `source-${jumpTarget.tick}`
        : estimateRowId === null
          ? null
          : `row-${estimateRowId}`;
    if (jumpKey === null || jumpedRef.current === jumpKey) return;
    const at = rows.findIndex((row) => row.id === estimateRowId);
    if (at < 0) return;
    jumpedRef.current = jumpKey;
    setActiveJumpDetail(
      jumpTarget?.setId && jumpTarget.detailId
        ? {
            setId: jumpTarget.setId,
            detailId: jumpTarget.detailId,
            tick: jumpTarget.tick,
          }
        : null,
    );
    setSelected(at);
    setSelectedEnd(at);
    setOpenedSheet(at);
  }, [initialEstimateRowId, jumpTarget, rows]);

  /** チェック列の読み込み番号（遅れて届いた古い結果で上書きしないため） */
  const checksSeq = useRef(0);
  useEffect(() => {
    const seq = (checksSeq.current += 1);
    void (async () => {
      const next = await window.sekisan.getEstimateRowChecks(
        project.id,
        checkCategory,
      );
      if (seq === checksSeq.current) setChecks(next);
    })();
  }, [checkCategory, project.id, rows]);

  /** 今の行の中身（欄を離れたときなど、描き直しよりあとで使う） */
  const rowsRef = useRef<EstimateRowDraft[]>(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  /** 直したときは1つ前の内容を履歴へ積む（↶戻る・↷進む用） */
  const editRows = useCallback(
    (next: EstimateRowDraft[]): void => {
      const previous = rowsRef.current;
      if (activeTabs.length > 0) {
        const beforeVisible = visibleEstimateRows(
          previous,
          resolveInherited(previous),
          activeTabs,
        );
        const previousVisibility = new Map<EstimateRowDraft, boolean>();
        previous.forEach((row, index) =>
          previousVisibility.set(row, beforeVisible[index]),
        );
        const nextInherited = resolveInherited(next);
        const addedKeys = [
          ...new Set(
            next.flatMap((row, index) => {
              if (row.rowType === "subtotal") return [];
              const wasVisible = previousVisibility.get(row);
              if (wasVisible === false) return [];
              return [estimateTabKey(nextInherited[index])];
            }),
          ),
        ];
        if (addedKeys.length > 0) {
          setActiveTabs((current) => {
            if (current.length === 0) return current;
            const additions = addedKeys.filter((key) => !current.includes(key));
            return additions.length > 0 ? [...current, ...additions] : current;
          });
        }
      }
      pastRef.current = [...pastRef.current.slice(-99), previous];
      futureRef.current = [];
      setHistoryTick((tick) => tick + 1);
      rowsRef.current = next;
      setRows(next);
    },
    [activeTabs],
  );

  const canUndo = useMemo(
    () => historyTick >= 0 && pastRef.current.length > 0,
    [historyTick],
  );
  const canRedo = useMemo(
    () => historyTick >= 0 && futureRef.current.length > 0,
    [historyTick],
  );

  const undoRows = useCallback((): void => {
    const previous = pastRef.current[pastRef.current.length - 1];
    if (previous === undefined) {
      setMessage("戻せる操作がありません");
      return;
    }
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [rows, ...futureRef.current];
    setHistoryTick((tick) => tick + 1);
    setRows(previous);
    setMessage("1つ前に戻しました（保存すると確定します）");
  }, [rows]);

  const redoRows = useCallback((): void => {
    const next = futureRef.current[0];
    if (next === undefined) {
      setMessage("進める操作がありません");
      return;
    }
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current, rows];
    setHistoryTick((tick) => tick + 1);
    setRows(next);
    setMessage("1つ先へ進めました（保存すると確定します）");
  }, [rows]);

  const saveRows = useCallback(
    async (next: EstimateRowDraft[], note: string) => {
      const saved = await window.sekisan.saveEstimateRows({
        projectId: project.id,
        rows: next,
      });
      const drafts = toDrafts(saved);
      setRows(drafts);
      markSaved(drafts);
      // 貼り付けで複製した計算書も「入力済み」として扱う（種類を変える前の確認に使う）
      setFilledSheets(await window.sekisan.listFilledCalcSheets(project.id));
      setMessage(note);
    },
    [markSaved, project.id],
  );

  const save = useCallback(async () => {
    await saveRows(rows, "保存しました");
  }, [rows, saveRows]);

  const selectionStart = Math.min(selected, selectedEnd);
  const selectionEnd = Math.max(selected, selectedEnd);

  /** 行コピー（Shift+クリックで選んだ範囲、無ければカーソルの1行） */
  const copyRows = useCallback(() => {
    const copied =
      activeTabs.length === 0
        ? rows.slice(selectionStart, selectionEnd + 1)
        : rows.filter(
            (_row, index) =>
              index >= selectionStart &&
              index <= selectionEnd &&
              visibleRows[index],
          );
    if (copied.length === 0) return;
    setClipboard(copied);
    setMessage(
      `⧉ ${copied.length} 行をコピーしました（貼り付けたい行にカーソルを置いて「上書貼付」「挿入貼付」「追加貼付」）`,
    );
  }, [activeTabs.length, rows, selectionEnd, selectionStart, visibleRows]);

  /** 貼付はその場で保存して、計算書の中身まで複製する */
  const pasteRows = useCallback(
    async (mode: "over" | "insert" | "append") => {
      const copied = clipboard;
      if (copied.length === 0) return;
      const selectionRevision = tabSelectionRevisionRef.current;
      const activeTabsBeforePaste = activeTabs;
      const at =
        mode === "over"
          ? selectionStart
          : mode === "insert"
            ? selectionStart
            : rows.length;
      const next =
        mode === "over"
          ? overwriteRowsInto(rows, at, copied)
          : copyRowsInto(rows, at, copied);
      const mergedRows =
        mode === "over"
          ? copied.filter((source, offset) => {
              const target = rows[at + offset];
              return (
                target !== undefined &&
                target.rowType === "room" &&
                source.rowType === "room" &&
                hasRowInput(target) &&
                (source.id ?? source.copySourceId) !== target.id
              );
            })
          : [];
      const where =
        mode === "over"
          ? "カーソルの行から上書き"
          : mode === "insert"
            ? "カーソルの行の上へ挿入"
            : "最終行の下へ追加";
      const message =
        mergedRows.length > 0
          ? `${copied.length} 行を上書きしました（入力のある${mergedRows.length}行は入力を残して計算書の中身だけ複製）`
          : `${copied.length} 行を${where}しました（計算書の中身も複製）`;
      const nextInherited =
        activeTabs.length === 0 ? [] : resolveInherited(next);
      const addedTabKeys =
        activeTabs.length === 0
          ? []
          : [
              ...new Set(
                next
                  .slice(at, Math.min(at + copied.length, next.length))
                  .flatMap((row, offset) =>
                    row.rowType === "subtotal"
                      ? []
                      : [estimateTabKey(nextInherited[at + offset])],
                  ),
              ),
            ];
      await saveRows(next, message);
      if (
        addedTabKeys.length > 0 &&
        tabSelectionRevisionRef.current === selectionRevision
      ) {
        setActiveTabs((current) => {
          const selected = current.length > 0 ? current : activeTabsBeforePaste;
          const additions = addedTabKeys.filter(
            (key) => !selected.includes(key),
          );
          return additions.length > 0 ? [...selected, ...additions] : selected;
        });
      }
    },
    [activeTabs, clipboard, rows, saveRows, selectionStart],
  );

  /** Excelの表をそのまま貼り付ける（選択行の部位Ⅰ列から取り込む） */
  const pasteFromExcel = useCallback(async () => {
    const text = await navigator.clipboard.readText();
    if (!text.trim()) return;
    const preview = buildPastePreview(rows, columns, text, selected, 0, () =>
      emptyRow(),
    );
    editRows(preview.rows);
    const notes = [
      `${preview.addedRows} 行追加`,
      preview.errorCount > 0 ? `取り込めない値 ${preview.errorCount} 件` : "",
    ].filter(Boolean);
    setMessage(`貼り付けました（${notes.join("／")}）`);
  }, [columns, rows, selected]);

  /** 他物件の部位別入力表から選んだ行を控えに入れる（あとは挿入貼付・追加貼付で入れる） */
  const copyFromOtherProject = useCallback((picked: EstimateRow[]) => {
    const copied = toDrafts(picked);
    setClipboard(copied);
    setOthers(false);
    setMessage(
      `${copied.length} 行を控えました（挿入貼付・追加貼付で入ります）`,
    );
  }, []);

  const selectEstimateTab = (key: string, toggle: boolean): void => {
    tabSelectionRevisionRef.current += 1;
    const selectedKeys = toggle
      ? activeTabs.includes(key)
        ? activeTabs.filter((activeKey) => activeKey !== key)
        : [...activeTabs, key]
      : [key];
    const nextActiveTabs = estimateTabs
      .filter((tab) => selectedKeys.includes(tab.key))
      .map((tab) => tab.key);
    setActiveTabs(nextActiveTabs);
    const nextVisible = visibleEstimateRows(rows, inherited, nextActiveTabs);
    if (!nextVisible[selected]) {
      const firstVisible = nextVisible.findIndex(Boolean);
      if (firstVisible >= 0) {
        setSelected(firstVisible);
        setSelectedEnd(firstVisible);
      }
    }
  };

  const moveSelectedRow = (direction: -1 | 1): void => {
    if (activeTabs.length === 0) {
      editRows(moveRow(rows, selected, selected + direction));
      setSelected(
        direction < 0
          ? Math.max(selected - 1, 0)
          : Math.min(selected + 1, rows.length - 1),
      );
      return;
    }
    const target = visibleNeighbor(selected, direction);
    if (target === null) return;
    editRows(moveRow(rows, selected, target));
    setSelected(target);
  };

  // 計算書から戻ったときは、開く前に見ていた位置へ戻す（下の方の部屋でも探し直さずに済む）
  useEffect(() => {
    if (openedSheet !== null || !restoreScrollRef.current) return;
    const page = pageRef.current;
    if (!page || rows.length === 0) return;
    page.scrollTop = scrollRef.current;
    restoreScrollRef.current = false;
  }, [openedSheet, rows]);

  /**
   * 計算書は保存済みの行にしか作れないので、開く前に画面の内容を保存する。
   * 保存しないまま開くと、戻ったときの読み直しで消した行が戻ってしまう。
   */
  const openCalcSheet = useCallback(
    async (index: number) => {
      scrollRef.current = pageRef.current?.scrollTop ?? 0;
      restoreScrollRef.current = true;
      const row = rows[index];
      if (!row || row.rowType === "subtotal") return;
      const saved = toDrafts(
        await window.sekisan.saveEstimateRows({
          projectId: project.id,
          rows,
        }),
      );
      setRows(saved);
      if (!saved[index] || saved[index].id === null) {
        setMessage("保存してから計算書を開いてください");
        return;
      }
      setActiveJumpDetail(null);
      setOpenedSheet(index);
    },
    [project.id, rows],
  );

  const numberCell = (
    index: number,
    value: number | null,
    decimals: number,
    parse: (text: string) => { value: number | null; error?: string },
    apply: (parsed: number | null) => Partial<EstimateRowDraft>,
  ): JSX.Element => {
    const rowId = rows[index]?.id ?? null;
    return (
      <input
        className="num"
        defaultValue={formatNumber(value, decimals)}
        key={`${index}-${formatNumber(value, decimals)}`}
        onBlur={(e) => {
          const parsed = parse(e.target.value);
          if (parsed.error) {
            setMessage(parsed.error);
            return;
          }
          // 欄を離れるまでに行が増えていても、同じ行へ入れる
          const current = rowsRef.current;
          const at =
            rowId === null
              ? index
              : current.findIndex((row) => row.id === rowId);
          if (at < 0) return;
          editRows(updateRow(current, at, apply(parsed.value)));
        }}
      />
    );
  };

  const ceilingHeightCell = (
    index: number,
    value: number | null,
    formula: string,
  ): JSX.Element => {
    const rowId = rows[index]?.id ?? null;
    return (
      <input
        className="num"
        title={formula === "" ? undefined : `計算式：${formula}`}
        defaultValue={formatNumber(value, 2)}
        key={`${index}-${formula}-${formatNumber(value, 2)}`}
        onFocus={(e) => {
          if (formula !== "") e.target.value = formula;
        }}
        onBlur={(e) => {
          const parsed = parseSize(e.target.value);
          if (parsed.error) {
            setMessage(parsed.error);
            e.target.value = formula === "" ? formatNumber(value, 2) : formula;
            return;
          }
          e.target.value = formatNumber(parsed.value, 2);
          const current = rowsRef.current;
          const at =
            rowId === null
              ? index
              : current.findIndex((row) => row.id === rowId);
          if (at < 0) return;
          editRows(
            updateRow(current, at, {
              ceilingHeight: parsed.value,
              ceilingHeightFormula: parsed.formula,
            }),
          );
        }}
      />
    );
  };

  /** 計算書に出す部屋名。部位Ⅱは空欄なら上の行から引き継いだ内容を使う */
  const openedPart2 =
    openedSheet !== null && rows[openedSheet]
      ? (inherited[openedSheet]?.part2 ?? rows[openedSheet].part2)
      : "";
  const openedPart3 =
    openedSheet !== null && rows[openedSheet] ? rows[openedSheet].part3 : "";
  const openedRoomName = `${openedPart2} ${openedPart3}`.trim();
  const openedRoomPartName = toHalfWidthName(
    openedPart2.trim() + openedPart3.trim(),
  );

  if (openedSheet !== null && rows[openedSheet]?.calcType === "frame") {
    return (
      <FrameSheetPage
        project={project}
        row={rows[openedSheet]}
        roomName={openedRoomName}
        roomPartName={openedRoomPartName}
        jumpDetail={activeJumpDetail}
        onWorkHeightChange={(height) => {
          if (openedSheet === null) return;
          const current = rowsRef.current;
          const row = current[openedSheet];
          if (!row) return;
          editRows(
            updateRow(current, openedSheet, {
              ceilingHeight: height,
              ...(height !== row.ceilingHeight
                ? { ceilingHeightFormula: "" }
                : {}),
            }),
          );
        }}
        onBack={() => {
          setActiveJumpDetail(null);
          setOpenedSheet(null);
          void reload();
        }}
        onOpenRoomSheet={(estimateRowId) => {
          const index = rows.findIndex((each) => each.id === estimateRowId);
          if (index < 0) {
            setMessage("その部屋の行が見つかりません");
            return;
          }
          setSelected(index);
          setReturnSheet(openedSheet);
          setActiveJumpDetail(null);
          setOpenedSheet(index);
        }}
      />
    );
  }

  if (openedSheet !== null && rows[openedSheet]?.calcType === "general") {
    return (
      <GeneralSheetPage
        project={project}
        row={rows[openedSheet]}
        roomName={openedRoomName}
        roomPartName={openedRoomPartName}
        jumpDetail={activeJumpDetail}
        onCeilingHeightChange={(height) => {
          if (openedSheet === null) return;
          const current = rowsRef.current;
          const row = current[openedSheet];
          if (!row) return;
          editRows(
            updateRow(current, openedSheet, {
              ceilingHeight: height,
              ...(height !== row.ceilingHeight
                ? { ceilingHeightFormula: "" }
                : {}),
            }),
          );
        }}
        onBack={() => {
          setActiveJumpDetail(null);
          setOpenedSheet(null);
          void reload();
        }}
      />
    );
  }

  // 面積計算書はピット計算書と同じもの（表の題名だけ変える）
  if (
    openedSheet !== null &&
    (rows[openedSheet]?.calcType === "pit" ||
      rows[openedSheet]?.calcType === "area")
  ) {
    return (
      <PitSheetPage
        project={project}
        row={rows[openedSheet]}
        roomName={openedRoomName}
        roomPartName={openedRoomPartName}
        jumpDetail={activeJumpDetail}
        sheetName={
          rows[openedSheet]?.calcType === "area" ? "面積計算書" : undefined
        }
        onBack={() => {
          setActiveJumpDetail(null);
          setOpenedSheet(null);
          void reload();
        }}
      />
    );
  }

  if (openedSheet !== null && rows[openedSheet]) {
    return (
      <RoomSheetPage
        project={project}
        row={rows[openedSheet]}
        roomName={openedRoomName}
        roomPartName={openedRoomPartName}
        jumpDetail={activeJumpDetail}
        onCeilingHeightChange={(height) => {
          if (openedSheet === null) return;
          const current = rowsRef.current;
          const row = current[openedSheet];
          if (!row) return;
          editRows(
            updateRow(current, openedSheet, {
              ceilingHeight: height,
              ...(height !== row.ceilingHeight
                ? { ceilingHeightFormula: "" }
                : {}),
            }),
          );
        }}
        onBack={() => {
          setActiveJumpDetail(null);
          if (returnSheet !== null) {
            setOpenedSheet(returnSheet);
            setReturnSheet(null);
            return;
          }
          setOpenedSheet(null);
          void reload();
        }}
      />
    );
  }

  return (
    <div className="estimate-page" ref={pageRef}>
      {/* 操作ボタンとチェック表示の切替は、画面を下げても上に残す */}
      <div className="sticky-top">
        <div className="toolbar">
          <div className="left-actions">
            <button type="button" onClick={onBack}>
              ← 工事管理画面へ
            </button>
            <div className="three">
              {/* 計算書は行ごとの「開く」欄から開く（上の帯のボタンは使わない） */}
              <button
                type="button"
                disabled
                title="計算書は行ごとの「📐 開く」から開いてください"
              >
                📐 計算書を開く
              </button>
              <button type="button" onClick={() => void pasteFromExcel()}>
                📋 Excelから貼り付け
              </button>
              <button type="button" onClick={() => void save()}>
                💾 保存
              </button>
            </div>
          </div>
          <h2>部位別入力表</h2>
          <span className="project">
            {project.managementNo} {project.name}
          </span>
          <button
            type="button"
            disabled={!canUndo}
            title="1つ前の内容に戻します"
            onClick={undoRows}
          >
            ↶ 戻る
          </button>
          <button
            type="button"
            disabled={!canRedo}
            title="戻した内容を1つ先へ進めます"
            onClick={redoRows}
          >
            ↷ 進む
          </button>
          <button
            type="button"
            onClick={() => editRows(insertRow(rows, selected))}
          >
            ⤒ 行挿入
          </button>
          <button
            type="button"
            onClick={() => editRows(insertRow(rows, rows.length))}
          >
            ⤓ 最終行に追加
          </button>
          <button
            type="button"
            title="選んでいる行の上に小計行を挿入します"
            onClick={() =>
              editRows([
                ...rows.slice(0, selected),
                subtotalRow(),
                ...rows.slice(selected),
              ])
            }
          >
            Σ 小計行
          </button>
          <button
            type="button"
            onClick={() => editRows(removeRow(rows, selected))}
          >
            🗑 行削除
          </button>
          <button
            type="button"
            disabled={
              activeTabs.length > 0 && visibleNeighbor(selected, -1) === null
            }
            onClick={() => moveSelectedRow(-1)}
          >
            ↑ 上へ
          </button>
          <button
            type="button"
            disabled={
              activeTabs.length > 0 && visibleNeighbor(selected, 1) === null
            }
            onClick={() => moveSelectedRow(1)}
          >
            ↓ 下へ
          </button>
          <button
            type="button"
            title="カーソルの行（Shift+クリックで選んだ範囲）をコピーします"
            onClick={copyRows}
          >
            ⧉ 行コピー（複数可）
          </button>
          <button
            type="button"
            title="カーソルの行から、コピーした行で上書きします。入力のある行は部位Ⅰ〜倍率・備考を残して空欄だけ埋め、計算書の中身を貼り付けます。"
            disabled={clipboard.length === 0}
            onClick={() => void pasteRows("over")}
          >
            📋 上書貼付
          </button>
          <button
            type="button"
            title="カーソルの行の上へ、コピーした行を挿入します"
            disabled={clipboard.length === 0}
            onClick={() => void pasteRows("insert")}
          >
            📋 挿入貼付
          </button>
          <button
            type="button"
            title="最終行の下へ、コピーした行を足します（カーソル位置に関係なし）"
            disabled={clipboard.length === 0}
            onClick={() => void pasteRows("append")}
          >
            📋 追加貼付
          </button>
          <button
            type="button"
            title="他の物件の部位別入力表を開き、コピーしたい部位の行を選んで控えに入れます"
            onClick={() => setOthers(true)}
          >
            🏢 他物件から
          </button>
          <span className="status">{message}</span>
        </div>

        <div className="check-setting">
          <span>チェック表示の材種区分</span>
          <select
            value={checkCategory}
            onChange={(e) => setCheckCategory(e.target.value)}
          >
            {options.materialCategories.map((category) => (
              <option key={category.id} value={category.name}>
                {category.name}
              </option>
            ))}
          </select>
          <span>数量</span>
          <select
            value={applyMultiplier ? "on" : "off"}
            onChange={(e) => setApplyMultiplier(e.target.value === "on")}
          >
            <option value="off">倍率なし</option>
            <option value="on">倍率あり</option>
          </select>
          <span className="note">
            部位ごとに「名称」と「数量」の2列で、その行の計算書から拾った
            {checkCategory}
            だけを表示します（計算書の作成後に反映）。「倍率なし」は倍率をかける前の計算書そのままの数量です。
          </span>
        </div>
        <div className="estimate-part-tabs" role="tablist">
          <button
            type="button"
            className={activeTabs.length === 0 ? "active" : undefined}
            title="全ての行を表示します"
            aria-pressed={activeTabs.length === 0}
            onClick={() => {
              tabSelectionRevisionRef.current += 1;
              setActiveTabs([]);
            }}
          >
            全体
          </button>
          {estimateTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={activeTabs.includes(tab.key) ? "active" : undefined}
              title="この部位Ⅰ＋部位Ⅱの行だけを表示します（表示だけ。計算・集計・印刷は変わりません）。Ctrlを押しながら押すと複数選べます"
              aria-pressed={activeTabs.includes(tab.key)}
              onClick={(event) =>
                selectEstimateTab(tab.key, event.ctrlKey || event.metaKey)
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {others && (
        <OtherProjectPartsPicker
          currentProjectId={project.id}
          calcSheetNames={calcSheetNameMap}
          onPick={copyFromOtherProject}
          onClose={() => setOthers(false)}
        />
      )}

      <MasterCodeOptions
        entries={options.formworkCategories}
        listId="formwork-list"
      />

      <table className="grid estimate" ref={tableRef}>
        <thead>
          <tr>
            <th className="no">No</th>
            <th className="part">部位Ⅰ</th>
            <th className="part">部位Ⅱ</th>
            <th className="flag">部位Ⅱ別仕訳</th>
            <th className="formwork">型枠</th>
            <th className="room">部位Ⅲ（部屋名）</th>
            <th className="num">天井高さ</th>
            <th className="num">倍率</th>
            <th className="calc-type">計算書</th>
            <th className="open">開く</th>
            <th className="note">備考</th>
            {checkColumns.map((label) => (
              <th key={label} className="check" colSpan={2}>
                {label}
              </th>
            ))}
          </tr>
          <tr>
            <th colSpan={11} />
            {checkColumns.flatMap((label) => [
              <th key={`n-${label}`} className="check">
                {checkCategory}名称
              </th>,
              <th key={`q-${label}`} className="check">
                {applyMultiplier ? "数量" : "数量(倍率なし)"}
              </th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            if (!visibleRows[index]) return null;
            const shown = inherited[index];
            const isSubtotal = row.rowType === "subtotal";
            const previousVisible = visibleNeighbor(index, -1);
            const nextVisible = visibleNeighbor(index, 1);
            return (
              <tr
                key={row.id ?? `new-${index}`}
                className={
                  [
                    index >= selectionStart && index <= selectionEnd
                      ? "selected"
                      : "",
                    isSubtotal ? "subtotal" : "",
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                onClick={(e) => {
                  if (e.shiftKey) {
                    setSelectedEnd(index);
                    return;
                  }
                  setSelected(index);
                  setSelectedEnd(index);
                }}
                onDoubleClick={(e) => {
                  // 入力欄の中でのダブルクリックは文字を選ぶ操作。計算書は開かない
                  if (
                    e.target instanceof HTMLElement &&
                    e.target.closest("input, select, textarea, button") !== null
                  ) {
                    return;
                  }
                  void openCalcSheet(index);
                }}
              >
                <td className="no">
                  <span className="no-cell">
                    <span className="row-no">{index + 1}</span>
                    <span className="row-move">
                      <button
                        type="button"
                        title="この行の上へ空行を挿入"
                        onClick={(e) => {
                          e.stopPropagation();
                          editRows(insertRow(rows, index));
                          setSelected(index);
                          setSelectedEnd(index);
                        }}
                      >
                        ＋
                      </button>
                      <button
                        type="button"
                        title="この行を1つ上へ"
                        disabled={previousVisible === null}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (previousVisible === null) return;
                          editRows(moveRow(rows, index, previousVisible));
                          setSelected(previousVisible);
                          setSelectedEnd(previousVisible);
                        }}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        title="この行を1つ下へ"
                        disabled={nextVisible === null}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (nextVisible === null) return;
                          editRows(moveRow(rows, index, nextVisible));
                          setSelected(nextVisible);
                          setSelectedEnd(nextVisible);
                        }}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="row-delete"
                        title="この行を削除"
                        onClick={(e) => {
                          e.stopPropagation();
                          editRows(removeRow(rows, index));
                          const nextSelected =
                            index === selected
                              ? Math.max(0, Math.min(index, rows.length - 2))
                              : index < selected
                                ? selected - 1
                                : selected;
                          setSelected(nextSelected);
                          setSelectedEnd(nextSelected);
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  </span>
                </td>
                <td>
                  {isSubtotal ? (
                    ""
                  ) : (
                    <input
                      lang="ja"
                      value={row.part1}
                      placeholder={shown.part1}
                      title="空欄のときは入力のある上の行を引き継ぎます"
                      onChange={(e) =>
                        editRows(
                          updateRow(rows, index, { part1: e.target.value }),
                        )
                      }
                    />
                  )}
                </td>
                <td>
                  {isSubtotal ? (
                    ""
                  ) : (
                    <input
                      lang="ja"
                      value={row.part2}
                      placeholder={shown.part2}
                      title="空欄のときは入力のある上の行を引き継ぎます"
                      onChange={(e) =>
                        editRows(
                          updateRow(rows, index, { part2: e.target.value }),
                        )
                      }
                    />
                  )}
                </td>
                <td className="flag">
                  {isSubtotal ? (
                    ""
                  ) : (
                    <input
                      type="checkbox"
                      checked={row.part2Split === 1}
                      title="集計時に部位Ⅱ別で仕分ける"
                      onChange={(e) =>
                        editRows(
                          updateRow(rows, index, {
                            part2Split: e.target.checked ? 1 : 0,
                          }),
                        )
                      }
                    />
                  )}
                </td>
                <td>
                  {isSubtotal ? (
                    ""
                  ) : (
                    <MasterCodeInput
                      entries={options.formworkCategories}
                      listId="formwork-list"
                      value={row.formwork}
                      placeholder={shown.formwork}
                      title="型枠分類のIDを入力すると種類名に変換されます。空欄のときは入力のある上の行を引き継ぎます"
                      onChange={(value) =>
                        editRows(updateRow(rows, index, { formwork: value }))
                      }
                    />
                  )}
                </td>
                <td className={duplicated[index] ? "duplicate-room" : ""}>
                  {isSubtotal ? (
                    <span className="subtotal-label">
                      {row.part3 || "小計"}
                    </span>
                  ) : (
                    <>
                      {duplicated[index] && (
                        <span
                          className="duplicate-mark"
                          title="同じ部位Ⅰ＋部位Ⅱ＋部位Ⅲの行が他にもあります。集計は2部屋分になりますが、数量根拠では見分けられません"
                        >
                          ⚠
                        </span>
                      )}
                      <input
                        lang="ja"
                        value={row.part3}
                        onChange={(e) =>
                          editRows(
                            updateRow(rows, index, { part3: e.target.value }),
                          )
                        }
                      />
                    </>
                  )}
                </td>
                <td>
                  {isSubtotal
                    ? ""
                    : ceilingHeightCell(
                        index,
                        row.ceilingHeight,
                        row.ceilingHeightFormula,
                      )}
                </td>
                <td>
                  {isSubtotal
                    ? ""
                    : numberCell(
                        index,
                        row.multiplier,
                        0,
                        parseMultiplier,
                        (value) => ({
                          multiplier: value ?? 1,
                        }),
                      )}
                </td>
                <td className="calc-type">
                  {isSubtotal ? (
                    ""
                  ) : (
                    <select
                      value={row.calcType}
                      onChange={(e) => {
                        const filled =
                          row.id === null ? [] : (filledSheets[row.id] ?? []);
                        const picked = e.target.value;
                        if (!filled.includes(row.calcType)) {
                          editRows(
                            updateRow(rows, index, { calcType: picked }),
                          );
                          return;
                        }
                        const before = row.calcType;
                        e.target.value = before;
                        void ask(
                          "入力済みの計算書があります。種類を変えると集計に入らなくなります（中身は残ります）。変えますか？",
                        ).then((ok) => {
                          if (ok)
                            editRows(
                              updateRow(rows, index, { calcType: picked }),
                            );
                        });
                      }}
                    >
                      {options.calcSheets.map((sheet) => (
                        <option key={sheet.key} value={sheet.key}>
                          {sheet.name}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td className="open">
                  {isSubtotal ? (
                    ""
                  ) : (
                    <button
                      type="button"
                      title="選んだ計算書を開きます"
                      onClick={() => void openCalcSheet(index)}
                    >
                      📐 開く
                    </button>
                  )}
                </td>
                <td>
                  {isSubtotal ? (
                    ""
                  ) : (
                    <>
                      {row.calcError !== undefined && (
                        <span
                          className="calc-error"
                          title={`${row.calcError}。計算書を開いて直してください`}
                        >
                          計算エラー
                        </span>
                      )}
                      {row.scalePending === true && (
                        <span
                          className="scale-pending"
                          title="この行の計算書で図面を置いたあと縮尺合わせが済んでいません（図面を外したあとも残ります）。計算書で図面を呼び出して「⤢ 縮尺合わせ」で合わせると消えます"
                        >
                          縮尺調整（未）
                        </span>
                      )}
                      <input
                        lang="ja"
                        value={row.note}
                        onChange={(e) =>
                          editRows(
                            updateRow(rows, index, { note: e.target.value }),
                          )
                        }
                      />
                    </>
                  )}
                </td>
                {checkColumns.flatMap((label) => {
                  // 小計行は部位ごとの合計だけを出す（名称は出さない）
                  const sum = partSums[index]?.[label];
                  const cell = isSubtotal ? null : checkOf(row.id, label);
                  const quantity = isSubtotal
                    ? sum
                    : cell
                      ? checkQuantityOf(cell, row.multiplier)
                      : undefined;
                  const quantityText =
                    quantity === undefined ? "" : quantity.toFixed(2);
                  const quantityClass =
                    Number(quantityText) < 0 ? " minus" : "";
                  return [
                    <td
                      key={`n-${label}`}
                      className="check"
                      title={cell?.name || undefined}
                    >
                      <div className="check-name calc-value">
                        {cell?.name ?? ""}
                      </div>
                    </td>,
                    <td
                      key={`q-${label}`}
                      className={`check number calc-value${quantityClass}`}
                    >
                      {quantityText}
                    </td>,
                  ];
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">
        部位Ⅰ・部位Ⅱは空欄なら入力のある上の行を引き継ぎます（薄い文字が引き継ぐ内容）。部位Ⅱ別仕訳に✔を付けた行は
        集計時に部位Ⅱ別で仕分けます（工種科目マスターで「部位Ⅱ分不要」の科目は仕分けません）。型枠は型枠分類のIDを
        入力すると種類名に変換します。倍率は部屋を入力した時点で1、−99〜99で指定できます。部屋名は記号を含めて自由に
        入力できます。
      </p>
    </div>
  );
}
