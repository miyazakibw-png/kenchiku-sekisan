import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  Detail,
  EstimateRow,
  MasterOptions,
  ProjectSummary,
  TransferRowDraft,
} from "@shared/types";
import { resolveMasterName } from "@shared/masters";
import MasterCodeInput, {
  MasterCodeOptions,
} from "../../components/MasterCodeInput";
import PickInput, { type PickEntry } from "../../components/PickInput";
import { normalizePastedMatrix, parseTsv } from "@shared/tsv";
import {
  appendTransferRows,
  applyDetail,
  applyDetailKeepingPart,
  applyEstimateParts,
  emptyTransferRow,
  formatQuantity,
  insertTransferRow,
  insertTransferRows,
  moveTransferRow,
  overwriteTransferRows,
  parseQuantity,
  removeTransferRow,
  resolveTransferInherited,
  toTransferDrafts,
  updateTransferRow,
  withInitialTransferRows,
} from "./transferRows";
import {
  copyTransferCells,
  isCellInRange,
  pasteTransferCells,
  type TransferCellPos,
} from "./transferCells";
import { resolvePartNumberInput } from "./partNumberInput";
import { DETAIL_PICK_COLUMNS } from "./detailPickColumns";
import "./EstimatePartsPage.css";
import "./TransferSheetPage.css";
import { useTableResize } from "../../hooks/useTableResize";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";
import { useRowsHistory } from "../../hooks/useRowsHistory";

interface Props {
  project: ProjectSummary;
  options: MasterOptions;
  onBack: () => void;
}

type CallSource = "basic" | "project";

const SOURCE_LABEL: Record<CallSource, string> = {
  basic: "基本マスター（明細）",
  project: "物件専用マスター（明細）",
};

export default function TransferSheetPage({
  project,
  options,
  onBack,
}: Props): JSX.Element {
  const tableRef = useTableResize("table-widths-transfer-sheet-v2");
  const [rows, setRows] = useState<TransferRowDraft[]>([]);
  const [selected, setSelected] = useState(0);
  const [message, setMessage] = useState("");
  const [callOpen, setCallOpen] = useState(false);
  const [source, setSource] = useState<CallSource>("basic");
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [details, setDetails] = useState<Detail[]>([]);
  const [numberOptions, setNumberOptions] = useState<{
    for: number | null;
    items: Detail[];
  }>({ for: null, items: [] });
  const [partsOpen, setPartsOpen] = useState(false);
  const [estimateRows, setEstimateRows] = useState<EstimateRow[]>([]);
  /** 行コピー（複数行可。Shift+クリックで広げる） */
  const [selectedEnd, setSelectedEnd] = useState(0);
  const [rowClip, setRowClip] = useState<TransferRowDraft[]>([]);
  /** カーソルのマスと、Shift+クリックで広げた範囲 */
  const [cell, setCell] = useState<TransferCellPos>({
    row: 0,
    line: 0,
    col: 0,
  });
  const [cellEnd, setCellEnd] = useState<TransferCellPos>({
    row: 0,
    line: 0,
    col: 0,
  });

  const history = useRowsHistory(rows, setRows);

  const inherited = useMemo(() => resolveTransferInherited(rows), [rows]);

  /** 部位Ⅰ・部位Ⅱの欄で呼び出せる、部位別入力表の入力分（重複を消した一覧） */
  const part1Entries = useMemo<PickEntry[]>(
    () =>
      Array.from(
        new Set(
          estimateRows
            .map((row) => row.part1.trim())
            .filter((text) => text !== ""),
        ),
      ).map((text) => ({ value: text, label: text })),
    [estimateRows],
  );
  const part2Entries = useMemo<PickEntry[]>(
    () =>
      Array.from(
        new Set(
          estimateRows
            .map((row) => row.part2.trim())
            .filter((text) => text !== ""),
        ),
      ).map((text) => ({ value: text, label: text })),
    [estimateRows],
  );
  const pickupPartEntries: PickEntry[] = useMemo(
    () =>
      options.pickupParts.map((part) => ({
        value: String(part.id),
        label: `${part.name}${part.note ? `　${part.note}` : ""}`,
      })),
    [options.pickupParts],
  );
  const numberEntries: PickEntry[] = useMemo(
    () =>
      numberOptions.items.map((item) => ({
        value: item.detailNumber?.toFixed(2) ?? "",
        label: `${item.partName} ${item.name} ${item.descriptionLower}`.trim(),
        cells: [
          {
            upper:
              item.partNumber === null || item.partNumber === undefined
                ? ""
                : String(item.partNumber),
          },
          { upper: item.detailNumber?.toFixed(2) ?? "" },
          { upper: item.partName, lower: item.name },
          {
            upper: item.descriptionUpper,
            lower: item.descriptionLower,
          },
          { upper: item.unit },
          {
            upper: item.remarksUpper,
            lower: item.remarksLower,
          },
        ],
      })),
    [numberOptions.items],
  );

  const { markSaved } = useSaveOnLeave(rows, () => save(true));

  const reload = useCallback(async () => {
    const next = withInitialTransferRows(
      toTransferDrafts(await window.sekisan.listTransferRows(project.id)),
    );
    setRows(next);
    markSaved(next);
  }, [markSaved, project.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 部位Ⅰ・部位Ⅱの欄の呼び出し用に、部位別入力表の行を読んでおく
  useEffect(() => {
    void (async () =>
      setEstimateRows(
        (await window.sekisan.listEstimateRows(project.id)).filter(
          (row) => row.rowType !== "subtotal",
        ),
      ))();
  }, [project.id]);

  useEffect(() => {
    if (!callOpen || subjectId === null) {
      setDetails([]);
      return;
    }
    void (async () =>
      setDetails(
        source === "project"
          ? await window.sekisan.listProjectDetailsInUse(subjectId, project.id)
          : await window.sekisan.listDetails(subjectId, project.id),
      ))();
  }, [callOpen, project.id, source, subjectId]);

  const loadNumberOptions = useCallback(
    async (detailSubjectId: number | null): Promise<void> => {
      setNumberOptions({ for: detailSubjectId, items: [] });
      if (detailSubjectId === null) return;
      const projectDetails = await window.sekisan.listDetails(
        detailSubjectId,
        project.id,
      );
      const basicDetails = await window.sekisan.listDetails(
        detailSubjectId,
        null,
      );
      const projectNumbers = new Set(
        projectDetails.map((detail) => detail.detailNumber),
      );
      setNumberOptions((current) =>
        current.for === detailSubjectId
          ? {
              for: detailSubjectId,
              items: [
                ...projectDetails,
                ...basicDetails.filter(
                  (detail) => !projectNumbers.has(detail.detailNumber),
                ),
              ],
            }
          : current,
      );
    },
    [project.id],
  );

  const save = useCallback(
    async (quiet = false) => {
      const saved = await window.sekisan.saveTransferRows({
        projectId: project.id,
        rows,
      });
      const next = toTransferDrafts(saved);
      setRows(next);
      markSaved(next);
      if (quiet) return;
      setMessage("保存しました（集計書兼工事マスターに計上します）");
    },
    [markSaved, project.id, rows],
  );

  /** 部位別入力表に入力した部位（A〜G）を呼び出して転記する */
  const openParts = useCallback(async () => {
    setEstimateRows(
      (await window.sekisan.listEstimateRows(project.id)).filter(
        (row) => row.rowType !== "subtotal",
      ),
    );
    setPartsOpen(true);
  }, [project.id]);

  const update = useCallback(
    (index: number, patch: Partial<TransferRowDraft>): void =>
      history.edit((current) => updateTransferRow(current, index, patch)),
    [history],
  );

  const callDetail = useCallback(
    (detail: Detail) => {
      history.edit((current) => {
        if (current.length === 0) {
          return [applyDetail(emptyTransferRow(), detail)];
        }
        const at = Math.min(selected, current.length - 1);
        return current.map((row, index) =>
          index === at ? applyDetail(row, detail) : row,
        );
      });
      setMessage(`${detail.name} を転記しました`);
    },
    [history, selected],
  );

  const applyDetailNumber = useCallback(
    async (index: number, text: string): Promise<void> => {
      const row = rows[index];
      if (!row) return;
      const value = text.trim();
      if (value === "") {
        update(index, { detailNumber: null });
        return;
      }
      const number = Number.parseFloat(value);
      if (Number.isNaN(number)) {
        setMessage("明細IDは数字で入れてください");
        return;
      }
      history.edit((current) =>
        updateTransferRow(current, index, { detailNumber: number }),
      );

      const effectiveSubjectId = row.subjectId ?? inherited[index]?.subjectId;
      const subjectIds =
        effectiveSubjectId === null || effectiveSubjectId === undefined
          ? options.subjects.map((subject) => subject.id)
          : [effectiveSubjectId];
      const effectivePartId = row.partId ?? inherited[index]?.partId ?? null;
      const preferredPartName =
        row.partName.trim() ||
        options.pickupParts
          .find((part) => part.id === effectivePartId)
          ?.name.trim() ||
        "";
      let found: Detail | undefined;
      for (const subjectKey of subjectIds) {
        for (const scope of [project.id, null]) {
          const list = await window.sekisan.listDetails(subjectKey, scope);
          const hits = list.filter(
            (detail) =>
              detail.detailNumber !== null &&
              Math.abs(detail.detailNumber - number) < 0.005,
          );
          if (hits.length === 0) continue;
          found =
            (preferredPartName === ""
              ? undefined
              : hits.find(
                  (detail) => detail.partName.trim() === preferredPartName,
                )) ?? hits[0];
          break;
        }
        if (found) break;
      }
      if (!found) {
        setMessage(`明細ID ${value} の明細が見つかりません`);
        return;
      }
      const detail = found;
      history.edit((current) => {
        const currentRow = current[index];
        return currentRow
          ? updateTransferRow(
              current,
              index,
              applyDetailKeepingPart(currentRow, detail),
            )
          : current;
      });
      setMessage(`${detail.name} を呼び出しました`);
    },
    [
      history,
      inherited,
      options.pickupParts,
      options.subjects,
      project.id,
      rows,
      update,
    ],
  );

  const materialEntries = useMemo(
    () =>
      options.materialCategories.map((item) => ({
        id: item.id,
        name: item.name,
      })),
    [options.materialCategories],
  );
  const unitEntries = useMemo(
    () => options.units.map((unit) => ({ id: unit.id, name: unit.name })),
    [options.units],
  );
  const subjectEntries: PickEntry[] = useMemo(
    () =>
      options.subjects.map((subject) => ({
        value: String(subject.id),
        label: subject.name,
      })),
    [options.subjects],
  );

  const masters = useMemo(
    () => ({ units: unitEntries, parts: options.pickupParts }),
    [options.pickupParts, unitEntries],
  );

  /** 選んでいるマスを左上にして、エクセルの表を取り込む */
  const pasteCells = useCallback(
    (text: string) => {
      if (text.trim() === "") return;
      const matrix = normalizePastedMatrix(parseTsv(text));
      const result = pasteTransferCells(rows, cell, matrix, masters);
      history.edit(result.rows);
      const notes = [
        result.addedRows > 0 ? `${result.addedRows} 行追加` : "",
        result.errorCount > 0
          ? `取り込めない値 ${result.errorCount} 件（${result.firstError}）`
          : "",
      ].filter((note) => note !== "");
      setMessage(
        notes.length === 0
          ? "貼り付けました"
          : `貼り付けました（${notes.join("／")}）`,
      );
    },
    [cell, history, masters, rows],
  );

  /** エクセルの表をそのまま貼り付ける（選んでいるマスから取り込む） */
  const pasteFromExcel = useCallback(async () => {
    pasteCells(await navigator.clipboard.readText());
  }, [pasteCells]);

  /** 選んだマスをエクセルへコピーする */
  const copyCells = useCallback((): string => {
    return copyTransferCells(rows, { start: cell, end: cellEnd });
  }, [cell, cellEnd, rows]);

  const selectionStart = Math.min(selected, selectedEnd);
  const selectionEnd = Math.max(selected, selectedEnd);

  /** 行コピー（複数行可） */
  const copyRows = useCallback(() => {
    const copied = rows.slice(selectionStart, selectionEnd + 1);
    if (copied.length === 0) return;
    setRowClip(copied);
    setMessage(
      `⧉ ${copied.length} 行をコピーしました（貼り付けたい行にカーソルを置いて「上書貼付」「挿入貼付」「追加貼付」）`,
    );
  }, [rows, selectionEnd, selectionStart]);

  const pasteRows = useCallback(
    (mode: "over" | "insert" | "append") => {
      if (rowClip.length === 0) return;
      const next =
        mode === "over"
          ? overwriteTransferRows(rows, selectionStart, rowClip)
          : mode === "insert"
            ? insertTransferRows(rows, selectionStart, rowClip)
            : appendTransferRows(rows, rowClip);
      history.edit(next);
      const where =
        mode === "over" ? "上書き" : mode === "insert" ? "挿入" : "追加";
      setMessage(`${rowClip.length} 行を${where}しました`);
    },
    [history, rowClip, rows, selectionStart],
  );

  /** マスを選んだときの共通の割り当て（Shift+クリックで範囲を広げる） */
  const cellProps = useCallback(
    (row: number, line: number, col: number) => ({
      onFocus: () => {
        const pos = { row, line, col };
        setCell(pos);
        setCellEnd(pos);
        setSelected(row);
        setSelectedEnd(row);
      },
      onMouseDown: (event: React.MouseEvent<HTMLInputElement>) => {
        if (!event.shiftKey) return;
        event.preventDefault();
        setCellEnd({ row, line, col });
        setSelectedEnd(row);
      },
    }),
    [],
  );
  const cellCaptureProps = useCallback(
    (row: number, line: number, col: number) => ({
      onMouseDownCapture: (
        event: React.MouseEvent<HTMLTableCellElement>,
      ): void => {
        if (!event.shiftKey) return;
        event.preventDefault();
        setCellEnd({ row, line, col });
        setSelectedEnd(row);
      },
    }),
    [],
  );

  const cellClass = (row: number, line: number, col: number): string =>
    isCellInRange({ start: cell, end: cellEnd }, { row, line, col })
      ? "picked"
      : "";

  return (
    <div className="estimate-page transfer-page">
      <div className="toolbar">
        <button type="button" onClick={onBack}>
          ← 工事管理画面へ
        </button>
        <h2>転記入力表</h2>
        <span className="project">
          {project.managementNo} {project.name}
        </span>
        <button
          type="button"
          disabled={!history.canUndo}
          title="1つ前の内容に戻します"
          onClick={() => {
            setMessage(
              history.undo()
                ? "1つ前に戻しました（保存すると確定します）"
                : "戻せる操作がありません",
            );
          }}
        >
          ↶ 戻る
        </button>
        <button
          type="button"
          disabled={!history.canRedo}
          title="戻した内容を1つ先へ進めます"
          onClick={() => {
            setMessage(
              history.redo()
                ? "1つ先へ進めました（保存すると確定します）"
                : "進める操作がありません",
            );
          }}
        >
          ↷ 進む
        </button>
        <button
          type="button"
          onClick={() => history.edit(insertTransferRow(rows, selected))}
        >
          ⤒ 行挿入
        </button>
        <button
          type="button"
          onClick={() => history.edit(insertTransferRow(rows, rows.length))}
        >
          ⤓ 最終行に追加
        </button>
        <button
          type="button"
          onClick={() => history.edit(removeTransferRow(rows, selected))}
        >
          🗑 行削除
        </button>
        <button type="button" onClick={() => void openParts()}>
          📄 部位別入力表から
        </button>
        <button
          type="button"
          className={callOpen ? "on" : ""}
          onClick={() => setCallOpen(!callOpen)}
        >
          📂 マスター呼出
        </button>
        <button
          type="button"
          title="カーソルのマスを左上にして、エクセルでコピーした表を取り込みます（表の中で Ctrl+V でも同じです）"
          onClick={() => void pasteFromExcel()}
        >
          📋 エクセルから貼付
        </button>
        <button
          type="button"
          title="カーソルの行（Shift+クリックで広げた行）を控えます"
          onClick={copyRows}
        >
          ⧉ 行コピー
        </button>
        <button
          type="button"
          title="カーソルの行から、コピーした行で上書きします"
          disabled={rowClip.length === 0}
          onClick={() => pasteRows("over")}
        >
          📋 上書貼付
        </button>
        <button
          type="button"
          title="カーソルの行の上へ、コピーした行を挿入します"
          disabled={rowClip.length === 0}
          onClick={() => pasteRows("insert")}
        >
          📋 挿入貼付
        </button>
        <button
          type="button"
          title="最終行の下へ、コピーした行を足します（カーソル位置に関係なし）"
          disabled={rowClip.length === 0}
          onClick={() => pasteRows("append")}
        >
          📋 追加貼付
        </button>
        <button type="button" onClick={() => void save()}>
          💾 保存
        </button>
        <span className="status">{message}</span>
      </div>

      <MasterCodeOptions
        entries={options.formworkCategories}
        listId="transfer-formwork"
      />
      <MasterCodeOptions
        entries={materialEntries}
        listId="transfer-materials"
      />
      <MasterCodeOptions entries={unitEntries} listId="transfer-units" />
      <MasterCodeOptions
        entries={options.pickupParts}
        listId="transfer-parts"
      />

      {partsOpen && (
        <div className="call-window">
          <div className="section-bar">
            <span>部位別入力表から呼び出す部位（A〜G）</span>
            <button type="button" onClick={() => setPartsOpen(false)}>
              ✕ 閉じる
            </button>
          </div>
          <ul className="call-list">
            {estimateRows.map((row) => (
              <li
                key={row.id}
                tabIndex={0}
                onDoubleClick={() => {
                  setRows((current) =>
                    current.map((item, index) =>
                      index === selected ? applyEstimateParts(item, row) : item,
                    ),
                  );
                  setMessage(`${row.part2} ${row.part3} の部位を転記しました`);
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  setRows((current) =>
                    current.map((item, index) =>
                      index === selected ? applyEstimateParts(item, row) : item,
                    ),
                  );
                }}
              >
                <span className="scope">{row.part1}</span>
                <span className="part">{row.part2}</span>
                <span className="name">{row.part3}</span>
                <span className="count">{row.formwork}</span>
              </li>
            ))}
          </ul>
          <p className="note">
            ダブルクリック（またはEnter）で選んでいる行に部位Ⅰ〜Ⅲ・型枠・部位Ⅱ別仕訳を転記します。
          </p>
        </div>
      )}

      {callOpen && (
        <div className="call-window">
          <div className="section-bar">
            <span>マスター呼出（1明細ずつ。セット明細は呼び出しません）</span>
            {(Object.keys(SOURCE_LABEL) as CallSource[]).map((key) => (
              <button
                key={key}
                type="button"
                className={source === key ? "on" : ""}
                onClick={() => setSource(key)}
              >
                {SOURCE_LABEL[key]}
              </button>
            ))}
            <button type="button" onClick={() => setCallOpen(false)}>
              ✕ 閉じる
            </button>
          </div>
          <div className="call-subject">
            <span>工種科目（番号で入力）</span>
            <input
              list="transfer-subjects"
              onChange={(e) => {
                const text = e.target.value.trim();
                const found =
                  options.subjects.find(
                    (subject) => String(subject.id) === text,
                  ) ??
                  options.subjects.find((subject) => subject.name === text);
                setSubjectId(found?.id ?? null);
              }}
            />
            <datalist id="transfer-subjects">
              {options.subjects.map((subject) => (
                <option key={subject.id} value={subject.name}>
                  {subject.id}
                </option>
              ))}
            </datalist>
          </div>
          <ul className="call-list">
            {details.map((detail, detailIndex) => (
              <li
                key={`${detail.id}-${detailIndex}`}
                tabIndex={0}
                onDoubleClick={() => callDetail(detail)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") callDetail(detail);
                }}
              >
                <span className="scope">
                  {detail.detailNumber?.toFixed(2) ?? ""}
                </span>
                <span className="part">{detail.partName}</span>
                <span className="name">{detail.name}</span>
                <span className="count">{detail.unit}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <table
        className="grid transfer"
        data-nav-shared
        ref={tableRef}
        onCopy={(event) => {
          const text = copyCells();
          // 1マスだけのときは今までどおりの文字のコピー
          if (!text.includes("\t") && !text.includes("\n")) return;
          event.preventDefault();
          event.clipboardData.setData("text/plain", text);
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text");
          // 1マス分の文字は今までどおりその欄へ貼る
          if (!text.includes("\t") && !text.includes("\n")) return;
          event.preventDefault();
          pasteCells(text);
        }}
      >
        <thead>
          <tr>
            <th className="no">No</th>
            <th className="part">部位Ⅰ</th>
            <th className="part">部位Ⅱ</th>
            <th className="flag">部位Ⅱ別仕訳</th>
            <th className="formwork">型枠</th>
            <th className="room">部位Ⅲ</th>
            <th className="subject">科目ID</th>
            <th className="material">仕上区分</th>
            <th className="no" title="部位マスターの番号">
              部位ID
            </th>
            <th
              className="no"
              title="明細番号。打つと名称・摘要・単位・区分を呼び出します（この工事のマスター→無ければ基本マスター）"
            >
              明細ID
            </th>
            <th className="name">部位名／名称</th>
            <th>摘要</th>
            <th className="num">数量</th>
            <th className="unit">単位</th>
            <th className="num future" title="将来用（単価）">
              単価
            </th>
            <th className="num future" title="将来用（金額）">
              金額
            </th>
            <th>備考</th>
            <th className="memo" title="どこにも連動しないメモ">
              メモ
            </th>
          </tr>
        </thead>
        {rows.map((row, index) => {
          const shown = inherited[index];
          const effectiveSubjectId = row.subjectId ?? shown.subjectId;
          const isSelected = index >= selectionStart && index <= selectionEnd;
          return (
            <tbody
              key={row.id ?? `new-${index}`}
              className={isSelected ? "row selected" : "row"}
              onClick={(event) => {
                if (event.shiftKey) {
                  setSelectedEnd(index);
                  return;
                }
                setSelected(index);
                setSelectedEnd(index);
              }}
            >
              <tr className="detail-upper">
                <td className="no" rowSpan={2}>
                  <span className="no-cell">
                    <span className="row-no">{index + 1}</span>
                    <span className="row-move">
                      <button
                        type="button"
                        title="この行の上へ空行を挿入"
                        onClick={(event) => {
                          event.stopPropagation();
                          history.edit((current) =>
                            insertTransferRow(current, index),
                          );
                          setSelected(index);
                          setSelectedEnd(index);
                          const pos = { row: index, line: 0, col: 0 };
                          setCell(pos);
                          setCellEnd(pos);
                        }}
                      >
                        ＋
                      </button>
                      <button
                        type="button"
                        title="この行を1つ上へ"
                        disabled={index === 0}
                        onClick={(event) => {
                          event.stopPropagation();
                          const to = index - 1;
                          history.edit((current) =>
                            moveTransferRow(current, index, -1),
                          );
                          setSelected(to);
                          setSelectedEnd(to);
                          const pos = { row: to, line: 0, col: 0 };
                          setCell(pos);
                          setCellEnd(pos);
                        }}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        title="この行を1つ下へ"
                        disabled={index === rows.length - 1}
                        onClick={(event) => {
                          event.stopPropagation();
                          const to = index + 1;
                          history.edit((current) =>
                            moveTransferRow(current, index, 1),
                          );
                          setSelected(to);
                          setSelectedEnd(to);
                          const pos = { row: to, line: 0, col: 0 };
                          setCell(pos);
                          setCellEnd(pos);
                        }}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="row-delete"
                        title="この行を削除"
                        onClick={(event) => {
                          event.stopPropagation();
                          history.edit((current) =>
                            removeTransferRow(current, index),
                          );
                          const nextSelected =
                            index === selected
                              ? Math.max(0, Math.min(index, rows.length - 2))
                              : index < selected
                                ? selected - 1
                                : selected;
                          setSelected(nextSelected);
                          setSelectedEnd(nextSelected);
                          const pos = {
                            row: nextSelected,
                            line: 0,
                            col: 0,
                          };
                          setCell(pos);
                          setCellEnd(pos);
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  </span>
                </td>
                <td rowSpan={2}>
                  <PickInput
                    entries={part1Entries}
                    japanese
                    commitOnBlur
                    value={row.part1}
                    placeholder={shown.part1}
                    title="文字を入れるか、部位別入力表の部位Ⅰから選びます。空欄のときは入力のある上の行を引き継ぎます"
                    onCommit={(text) => update(index, { part1: text })}
                  />
                </td>
                <td rowSpan={2}>
                  <PickInput
                    entries={part2Entries}
                    japanese
                    commitOnBlur
                    value={row.part2}
                    placeholder={shown.part2}
                    title="文字を入れるか、部位別入力表の部位Ⅱから選びます。空欄のときは入力のある上の行を引き継ぎます"
                    onCommit={(text) => update(index, { part2: text })}
                  />
                </td>
                <td className="flag" rowSpan={2}>
                  <input
                    type="checkbox"
                    checked={row.part2Split === 1}
                    title="集計時に部位Ⅱ別で仕分ける"
                    onChange={(e) =>
                      update(index, { part2Split: e.target.checked ? 1 : 0 })
                    }
                  />
                </td>
                <td rowSpan={2}>
                  <MasterCodeInput
                    entries={options.formworkCategories}
                    listId="transfer-formwork"
                    value={row.formwork}
                    title="型枠分類のIDを入力すると種類名に変換されます"
                    onChange={(value) => update(index, { formwork: value })}
                  />
                </td>
                <td rowSpan={2}>
                  <input
                    lang="ja"
                    value={row.part3}
                    placeholder={shown.part3}
                    onChange={(e) => update(index, { part3: e.target.value })}
                  />
                </td>
                <td className="subject" rowSpan={2}>
                  <PickInput
                    entries={subjectEntries}
                    value={row.subjectId === null ? "" : String(row.subjectId)}
                    placeholder={
                      shown.subjectId === null
                        ? "番号"
                        : String(shown.subjectId)
                    }
                    title={
                      options.subjects.find(
                        (subject) => subject.id === row.subjectId,
                      )?.name ?? "工種科目のID（一覧から選べます）"
                    }
                    onCommit={(value) => {
                      const parsed = Number.parseInt(value.trim(), 10);
                      update(index, {
                        subjectId: Number.isNaN(parsed) ? null : parsed,
                      });
                    }}
                  />
                </td>
                <td className="material" rowSpan={2}>
                  <input
                    lang="ja"
                    list="transfer-materials"
                    value={row.materialCategory}
                    placeholder={shown.materialCategory}
                    onChange={(e) =>
                      update(index, {
                        materialCategory: resolveMasterName(
                          materialEntries,
                          e.target.value,
                        ),
                      })
                    }
                  />
                </td>
                <td
                  className={`no ${cellClass(index, 0, 0)}`}
                  rowSpan={2}
                  {...cellCaptureProps(index, 0, 0)}
                >
                  <PickInput
                    entries={pickupPartEntries}
                    className="num"
                    halfWidth
                    commitOnBlur
                    value={row.partId === null ? "" : String(row.partId)}
                    placeholder={
                      shown.partId === null ? "" : String(shown.partId)
                    }
                    title="部位マスターから選べます。番号を打つと部位名がマスターの文字になります（空欄のときは上の行と同じ部位ID）"
                    onFocus={cellProps(index, 0, 0).onFocus}
                    onCommit={(text) => {
                      const resolved = resolvePartNumberInput(
                        options.pickupParts,
                        text,
                        row.partName,
                      );
                      update(index, {
                        partId: resolved.partNumber,
                        partName: resolved.partName,
                      });
                    }}
                  />
                </td>
                <td
                  className={`no ${cellClass(index, 1, 1)}`}
                  rowSpan={2}
                  {...cellCaptureProps(index, 1, 1)}
                >
                  <PickInput
                    entries={
                      numberOptions.for === effectiveSubjectId
                        ? numberEntries
                        : []
                    }
                    className="num"
                    popupColumns={DETAIL_PICK_COLUMNS}
                    halfWidth
                    commitOnBlur
                    value={row.detailNumber?.toFixed(2) ?? ""}
                    placeholder={shown.detailNumber?.toFixed(2) ?? ""}
                    title="明細IDを打つ・選ぶと、名称・摘要・単位・区分をこの工事のマスター→無ければ基本マスターから呼び出します（空欄のときは上の行＋0.01）"
                    onFocus={() => {
                      cellProps(index, 1, 1).onFocus();
                      void loadNumberOptions(effectiveSubjectId);
                    }}
                    onCommit={(text, picked) => {
                      if (
                        picked !== true &&
                        text.trim() === (row.detailNumber?.toFixed(2) ?? "")
                      )
                        return;
                      void applyDetailNumber(index, text);
                    }}
                  />
                </td>
                <td className={cellClass(index, 0, 2)}>
                  <input
                    lang="ja"
                    list="transfer-parts"
                    value={row.partName}
                    {...cellProps(index, 0, 2)}
                    onChange={(e) =>
                      update(index, { partName: e.target.value })
                    }
                  />
                </td>
                <td className={cellClass(index, 0, 3)}>
                  <input
                    lang="ja"
                    value={row.descriptionUpper}
                    {...cellProps(index, 0, 3)}
                    onChange={(e) =>
                      update(index, { descriptionUpper: e.target.value })
                    }
                  />
                </td>
                <td className="num" />
                <td className="unit" />
                <td className="num future" />
                <td className="num future" />
                <td className={cellClass(index, 0, 6)}>
                  <input
                    lang="ja"
                    value={row.remarks}
                    title="備考の上段"
                    {...cellProps(index, 0, 6)}
                    onChange={(e) => update(index, { remarks: e.target.value })}
                  />
                </td>
                <td className="memo" rowSpan={2}>
                  <input
                    lang="ja"
                    value={row.memo}
                    title="ここに書くだけで、どこにも連動しません"
                    onChange={(e) => update(index, { memo: e.target.value })}
                  />
                </td>
              </tr>
              <tr className="detail-lower">
                <td className={cellClass(index, 1, 2)}>
                  <input
                    lang="ja"
                    value={row.name}
                    {...cellProps(index, 1, 2)}
                    onChange={(e) => update(index, { name: e.target.value })}
                  />
                </td>
                <td className={cellClass(index, 1, 3)}>
                  <input
                    lang="ja"
                    value={row.descriptionLower}
                    {...cellProps(index, 1, 3)}
                    onChange={(e) =>
                      update(index, { descriptionLower: e.target.value })
                    }
                  />
                </td>
                <td className={`num ${cellClass(index, 1, 4)}`} data-nav-both>
                  <input
                    className="num"
                    key={`q-${index}-${formatQuantity(row.quantity)}`}
                    defaultValue={formatQuantity(row.quantity)}
                    {...cellProps(index, 1, 4)}
                    onBlur={(e) => {
                      const parsed = parseQuantity(e.target.value);
                      if (parsed.error) {
                        setMessage(parsed.error);
                        return;
                      }
                      update(index, { quantity: parsed.value });
                    }}
                  />
                </td>
                <td className={`unit ${cellClass(index, 1, 5)}`} data-nav-both>
                  <input
                    list="transfer-units"
                    value={row.unit}
                    {...cellProps(index, 1, 5)}
                    onChange={(e) =>
                      update(index, {
                        unit: resolveMasterName(unitEntries, e.target.value),
                      })
                    }
                  />
                </td>
                <td className="num future" title="将来用（単価）" />
                <td className="num future" title="将来用（金額）" />
                <td className={cellClass(index, 1, 6)}>
                  <input
                    lang="ja"
                    value={row.remarksLower}
                    title="備考の下段"
                    {...cellProps(index, 1, 6)}
                    onChange={(e) =>
                      update(index, { remarksLower: e.target.value })
                    }
                  />
                </td>
              </tr>
            </tbody>
          );
        })}
      </table>

      <p className="hint">
        Ａ〜Ｉ（部位Ⅰ〜部位Ⅲ・型枠・科目ID・仕上区分）と部位IDは入力が無ければ入力のある上の行と同じ扱い、明細IDは入力が無ければ上の行＋0.01です（薄い文字が引き継ぐ内容）。
        部位IDと明細IDは別の列です（部位IDは上段、明細IDは下段の行としてエクセルの1セル）。部位IDを打つと部位名、明細IDを打つと名称・摘要・単位・区分をマスターから呼び出します（貼り付けでは呼び出しません）。
        エクセルとのコピー・貼り付けは、部位ID・明細IDから備考までの1マスをエクセルの1セルとして扱います（上段・下段がそれぞれエクセルの1行）。カーソルのマスが左上になり、Shift+クリックで範囲を広げられます。
        明細は全て1明細入力で、セット明細は呼び出しません。単価・金額は将来用の空欄です。メモはどこにも連動しません。
        ここで入力したものは集計書兼工事マスターにのみ計上し、根拠集計には出しません。
      </p>
    </div>
  );
}
