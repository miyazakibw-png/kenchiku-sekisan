import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AssemblyMasterOptions,
  Detail,
  FinishAssembly,
  Subject,
} from "@shared/types";
import { formatDetailNumber } from "@shared/detailNumber";
import {
  findGroupForReturn,
  groupAssembliesByHead,
} from "../../../../core/masters/assemblyGroup";
import { UnitOptions } from "../../components/UnitInput";
import PickInput, { type PickEntry } from "../../components/PickInput";
import { resolveMasterName } from "@shared/masters";
import MasterCodeInput, {
  MasterCodeOptions,
} from "../../components/MasterCodeInput";
import {
  addItem,
  createEmptyItem,
  filterBySubject,
  headItem,
  moveItem,
  removeItem,
  sortAssemblies,
  toAssemblyItems,
  toDraftItems,
  updateCoefficientInput,
  updateItem,
  updateNumberInput,
  type DraftItem,
} from "./assemblyEditor";
import "./AssemblyMasterPage.css";
import { useTableResize } from "../../hooks/useTableResize";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";
import { assemblyBandColor } from "../estimate/bannerColors";
import { pickMaster } from "../estimate/partNumberInput";

interface Props {
  options: AssemblyMasterOptions;
  /** 物件専用のセット明細を扱うときの工事ID（null は基準マスター） */
  projectId?: number | null;
  /** 工事管理画面から開いたときの戻り先 */
  onBack?: () => void;
}

/** 明細を呼び出すマスター */
type PickerScope = "basic" | "project";

const SCOPE_LABEL: Record<PickerScope, string> = {
  basic: "基本マスター（明細）",
  project: "工事マスター（明細）",
};

const EDITOR_ONLY_COLUMN_WIDTHS = new Map([
  ["工種科目", 132],
  ["積算用表示", 120],
]);

interface EditorState {
  /** 既存セットのID。新規は null */
  id: number | null;
  setPartNumber: number | null;
  setPartName: string;
  setPartInput: string;
  note: string;
  items: DraftItem[];
}

/** 一覧のいまの列幅を読む（見出しの文字→幅 と 位置→幅） */
function listColumnWidths(): {
  byLabel: Map<string, number>;
  byIndex: number[];
} | null {
  const list = document.querySelector<HTMLTableElement>(
    ".assembly-page .assembly-list",
  );
  const header = list?.tHead?.rows.item(list.tHead.rows.length - 1);
  if (!header || header.cells.length === 0) return null;
  const byLabel = new Map<string, number>();
  const byIndex: number[] = [];
  [...header.cells].forEach((cell) => {
    const width = cell.getBoundingClientRect().width;
    byIndex.push(width);
    byLabel.set(cell.textContent?.trim() ?? "", width);
  });
  return { byLabel, byIndex };
}

/**
 * 表の列幅を一覧に合わせる。
 * 見出しが同じ列はその幅、見出しが一覧に無い列は同じ位置の幅を使う。
 * lastFloor はいちばん右の列（操作列など）の最小幅。
 */
function alignTableToList(table: HTMLTableElement | null, lastFloor = 0): void {
  if (!table) return;
  const header = table.tHead?.rows.item(table.tHead.rows.length - 1);
  const widths = listColumnWidths();
  if (!header || header.cells.length === 0 || !widths) return;
  let group = table.querySelector("colgroup");
  if (!(group instanceof HTMLElement)) {
    group = document.createElement("colgroup");
    table.insertBefore(group, table.firstChild);
  }
  while (group.children.length < header.cells.length)
    group.appendChild(document.createElement("col"));
  let total = 0;
  [...header.cells].forEach((cell, index) => {
    const col = group.children[index];
    if (!(col instanceof HTMLTableColElement)) return;
    const label = cell.textContent?.trim() ?? "";
    const isLast = index === header.cells.length - 1;
    const width = Math.max(
      isLast ? Math.max(28, lastFloor) : 28,
      widths.byLabel.get(label) ??
        EDITOR_ONLY_COLUMN_WIDTHS.get(label) ??
        widths.byIndex[index] ??
        28,
    );
    col.style.width = `${width}px`;
    total += width;
  });
  table.style.tableLayout = "fixed";
  table.style.width = `${total}px`;
}

interface DeleteState {
  id: number;
  name: string;
}

export default function AssemblyMasterPage({
  options,
  projectId = null,
  onBack,
}: Props): JSX.Element {
  const tableRef = useTableResize("table-widths-assembly-list-v1");
  /** セット明細の表は、開いたときに一覧のいまの列幅をそのまま写して出す（右端は操作列なので64px以上） */
  const editorTableRef = useCallback(
    (table: HTMLTableElement | null) => alignTableToList(table, 64),
    [],
  );
  /** 「セット明細を選ぶ」の表も同じく一覧の列幅で出す */
  const chooserTableRef = useCallback(
    (table: HTMLTableElement | null) => alignTableToList(table),
    [],
  );
  const [assemblies, setAssemblies] = useState<FinishAssembly[]>([]);
  const [subject, setSubject] = useState<Subject | null>(
    options.subjects[0] ?? null,
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  /** 明細を選ぶ画面（開いているか・出している明細・どの科目／どのマスターか） */
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDetails, setPickerDetails] = useState<Detail[]>([]);
  const [pickerSubjectId, setPickerSubjectId] = useState<number | null>(null);
  const [pickerScope, setPickerScope] = useState<PickerScope>(
    projectId === null ? "basic" : "project",
  );
  /** 先頭の通常明細が同じセットが複数あるときに、どれを開くか選ぶ一覧 */
  const [chooser, setChooser] = useState<FinishAssembly[]>([]);
  const [chooserReturnIds, setChooserReturnIds] = useState<number[] | null>(
    null,
  );
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const { markSaved, isDirty } = useSaveOnLeave(editor, () => save(true));

  const reload = useCallback(async () => {
    const list = await window.sekisan.listAssemblies(projectId);
    setAssemblies(list);
    return list;
  }, [projectId]);

  useEffect(() => {
    void reload();
    markSaved(null);
  }, [markSaved, reload]);

  const subjectOrderById = useMemo(
    () => new Map(options.subjects.map((s) => [s.id, s.displayOrder])),
    [options.subjects],
  );

  /** 単位マスターの呼び出し一覧（計算書の単位欄と同じ並び） */
  const unitEntries: PickEntry[] = useMemo(
    () =>
      options.units.map((unit) => ({
        value: unit.name,
        label: `${unit.id}　${unit.name}`,
      })),
    [options.units],
  );
  const aggregationPartEntries: PickEntry[] = useMemo(
    () =>
      options.aggregationParts.map((part) => ({
        value: part.name,
        label: `${part.id}　${part.name}`,
      })),
    [options.aggregationParts],
  );

  /** 科目で絞り込んだうえで、共通ソートキーによる昇順（切替なし） */
  const visible = useMemo(
    () =>
      sortAssemblies(
        filterBySubject(assemblies, subject?.id ?? null),
        subjectOrderById,
        options.units,
        options.materialCategories,
      ),
    [
      assemblies,
      subject,
      subjectOrderById,
      options.units,
      options.materialCategories,
    ],
  );

  /** 先頭の通常明細が同じセットは1行にまとめて見せる */
  const groups = useMemo(() => groupAssembliesByHead(visible), [visible]);

  // 科目を変えたら、セットを選ぶ画面は閉じる
  useEffect(() => {
    setChooser([]);
    setChooserReturnIds(null);
  }, [subject]);

  const openPicker = useCallback(() => {
    setPickerSubjectId(subject?.id ?? null);
    setPickerOpen(true);
  }, [subject]);

  // 選んだ科目・マスターの明細を出す（何回でも選び直せます）
  useEffect(() => {
    if (!pickerOpen || pickerSubjectId === null) {
      if (!pickerOpen) setPickerDetails([]);
      return;
    }
    void (
      pickerScope === "project" && projectId !== null
        ? window.sekisan.listProjectDetailsInUse(pickerSubjectId, projectId)
        : window.sekisan.listDetails(pickerSubjectId, null)
    ).then(setPickerDetails);
  }, [pickerOpen, pickerScope, pickerSubjectId, projectId]);

  /** 明細マスターから内容を写し取る（参照ではなく複製なので以後は連動しない） */
  const pickDetail = useCallback(
    (detail: Detail) => {
      const [draft] = toDraftItems([
        {
          id: null,
          sourceDetailId: detail.id,
          subjectId: detail.subjectId,
          partNumber: detail.partNumber ?? null,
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
        },
      ]);
      if (editor === null) setChooserReturnIds(null);
      setEditor((prev) =>
        prev === null
          ? {
              id: null,
              setPartNumber: null,
              setPartName: "",
              setPartInput: "",
              note: "",
              items: [draft],
            }
          : { ...prev, items: addItem(prev.items, draft) },
      );
      setToast(`「${detail.partName} / ${detail.name}」を足しました`);
    },
    [editor],
  );

  const save = useCallback(
    async (quiet = false) => {
      if (!editor) return;
      const items = toAssemblyItems(editor.items);
      const before = assemblies.find((a) => a.id === editor.id);
      // 中身が変わっていない自動保存では計算書への連動を走らせない
      if (
        quiet &&
        before &&
        before.setPartNumber === editor.setPartNumber &&
        before.setPartName === editor.setPartName &&
        before.note === editor.note &&
        JSON.stringify(before.items) === JSON.stringify(items)
      ) {
        setEditor(null);
        markSaved(null);
        return;
      }
      // 直しはこのセットだけに効かせる（別のセットに同じ内容の行があっても触らない）
      const result = await window.sekisan.saveAssembly({
        id: editor.id,
        scope: projectId === null ? "basic" : "project",
        projectId,
        setPartNumber: editor.setPartNumber,
        setPartName: editor.setPartName,
        note: editor.note,
        items,
        propagate: true,
        applyToAllSets: false,
      });
      const list = await reload();
      setEditor(null);
      markSaved(null);
      const { duplicateOf } = result;
      if (duplicateOf) {
        const savedStillExists = list.some(
          (assembly) => assembly.id === result.assembly.id,
        );
        const duplicateStillExists = list.some(
          (assembly) => assembly.id === duplicateOf.id,
        );
        if (savedStillExists && duplicateStillExists) {
          setSelectedId(result.assembly.id);
          try {
            await window.sekisan.mergeAssemblies(
              duplicateOf.id,
              result.assembly.id,
            );
            await reload();
            setSelectedId(duplicateOf.id);
            setToast("同じ内容のセットへ統合しました");
          } catch (error) {
            await reload().catch(() => undefined);
            setToast(
              error instanceof Error && error.message
                ? error.message
                : "統合できませんでした",
            );
          }
          return;
        }
        setSelectedId(
          savedStillExists
            ? result.assembly.id
            : duplicateStillExists
              ? duplicateOf.id
              : result.assembly.id,
        );
        setToast("同じ内容のセットへ統合しました");
        return;
      }
      setSelectedId(result.assembly.id);
      if (quiet) return;
      setToast(
        result.syncedSets === 0
          ? "保存しました"
          : `保存しました（計算書の${result.syncedSets}セットも直しました）`,
      );
    },
    [assemblies, editor, markSaved, projectId, reload],
  );

  const openEditor = useCallback(
    async (assembly: FinishAssembly) => {
      // 直したまま別のセットへ移るときは先に保存する
      if (isDirty()) await save(true);
      const next: EditorState = {
        id: assembly.id,
        setPartNumber: assembly.setPartNumber,
        setPartName: assembly.setPartName,
        setPartInput:
          assembly.setPartName ||
          (assembly.setPartNumber === null
            ? ""
            : String(assembly.setPartNumber)),
        note: assembly.note,
        items: toDraftItems(assembly.items),
      };
      setSelectedId(assembly.id);
      setEditor(next);
      markSaved(next);
    },
    [isDirty, markSaved, save],
  );

  const returnToChooser = useCallback(async () => {
    if (editor === null || chooserReturnIds === null) return;
    const editedId = editor.id;
    const ids = chooserReturnIds;
    if (isDirty()) await save(true);
    const list = await reload();
    const nextGroups = groupAssembliesByHead(
      sortAssemblies(
        filterBySubject(list, subject?.id ?? null),
        subjectOrderById,
        options.units,
        options.materialCategories,
      ),
    );
    const group = findGroupForReturn(nextGroups, editedId, ids);
    setEditor(null);
    markSaved(null);
    if (group) {
      setChooser(group);
    } else {
      setChooser([]);
      setChooserReturnIds(null);
    }
  }, [
    chooserReturnIds,
    editor,
    isDirty,
    markSaved,
    options.materialCategories,
    options.units,
    reload,
    save,
    subject,
    subjectOrderById,
  ]);

  /** 工事専用のセットを共通の仕上明細セットマスターへ写す（元のセットは残る） */
  const promote = useCallback(async () => {
    if (editor === null || editor.id === null) return;
    if (isDirty()) await save(true);
    const result = await window.sekisan.promoteAssembly(editor.id);
    setToast(
      `共通の仕上明細セットマスターに写しました（${headItem(result)?.name ?? ""}）`,
    );
  }, [editor, isDirty, save]);

  const requestDelete = useCallback(() => {
    if (projectId !== null || editor === null || editor.id === null) return;
    setDeleteConfirm({
      id: editor.id,
      name:
        editor.items.find((item) => item.note !== true)?.name ??
        editor.items[0]?.name ??
        "",
    });
  }, [editor, projectId]);

  const applyDelete = useCallback(async () => {
    if (deleteConfirm === null) return;
    try {
      await window.sekisan.deleteAssembly(deleteConfirm.id);
      setDeleteConfirm(null);
      setEditor(null);
      markSaved(null);
      setSelectedId(null);
      await reload();
      setToast("セットを削除しました");
    } catch (error) {
      setToast(
        error instanceof Error ? error.message : "セットを削除できませんでした",
      );
    }
  }, [deleteConfirm, markSaved, reload]);

  const editItems = useCallback(
    (next: DraftItem[]) =>
      setEditor((prev) => (prev === null ? prev : { ...prev, items: next })),
    [],
  );
  const resolveSetPart = useCallback(
    (text: string): void => {
      const picked = pickMaster(options.aggregationParts, text);
      setEditor((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              setPartNumber: picked.id,
              setPartName: picked.name,
              setPartInput: picked.name,
            },
      );
    },
    [options.aggregationParts],
  );

  return (
    <div className="assembly-page">
      <aside className="assembly-tree">
        <div className="tree-title">工種科目</div>
        {options.subjects.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`tree-item ${subject?.id === s.id ? "active" : ""}`}
            onClick={() => setSubject(s)}
          >
            {s.code} {s.name}
          </button>
        ))}
      </aside>

      <section className="assembly-main">
        <div className="toolbar">
          <h2>
            仕上明細セットマスター
            {projectId === null ? "" : "（この工事専用）"}
          </h2>
          {onBack && (
            <button type="button" onClick={onBack}>
              ← 工事管理画面へ
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setChooserReturnIds(null);
              void openPicker();
            }}
            disabled={!subject}
          >
            ➕ 新規セット（明細マスターから）
          </button>
          <span className="hint">
            先頭の通常明細が同じセットは1行にまとめています。ダブルクリック／Enterで中のセットを出します
          </span>
          <span className="status">{toast ?? ""}</span>
        </div>

        <div className="assembly-body">
          <table className="grid assembly-list" ref={tableRef}>
            <thead>
              <tr>
                <th>No.</th>
                <th>材種区分</th>
                <th>部位番号／明細番号</th>
                <th>部位名／名称</th>
                <th>摘要</th>
                <th>単位</th>
                <th>掛け率</th>
                <th>備考</th>
                <th>セット</th>
              </tr>
            </thead>
            {groups.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={9} className="empty">
                    この科目のセットはまだありません
                  </td>
                </tr>
              </tbody>
            ) : (
              groups.map((group, index) => {
                const assembly = group.list[0];
                const head = headItem(assembly);
                if (!head) return null;
                const band = assemblyBandColor(head.partNumber);
                // 同じ行のセットが複数あるときだけ、中身を見て選ぶ
                const open = (): void => {
                  if (group.list.length === 1) {
                    setChooserReturnIds(null);
                    void openEditor(assembly);
                  } else {
                    setChooserReturnIds(null);
                    setChooser(group.list);
                  }
                };
                return (
                  <tbody
                    key={group.key}
                    className={`detail-group ${band ? "banded" : ""} ${group.list.some((a) => a.id === selectedId) ? "selected" : ""}`}
                    style={band ? { backgroundColor: band } : undefined}
                    tabIndex={0}
                    onClick={() => setSelectedId(assembly.id)}
                    onDoubleClick={open}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") open();
                    }}
                  >
                    <tr className="upper-row">
                      <td rowSpan={2}>{index + 1}</td>
                      <td rowSpan={2}>{head.materialCategory}</td>
                      <td className="num no-calc-scale">
                        {formatDetailNumber(head.partNumber)}
                      </td>
                      <td>{head.partName}</td>
                      <td>{head.descriptionUpper}</td>
                      <td rowSpan={2}>{head.unit}</td>
                      <td rowSpan={2} className="num no-calc-scale">
                        {head.coefficient}
                      </td>
                      <td>{head.remarksUpper}</td>
                      <td rowSpan={2} className="num no-calc-scale">
                        {group.list.length === 1 ? (
                          <>
                            <span className="calc-value">
                              {
                                assembly.items.filter(
                                  (item) => item.note !== true,
                                ).length
                              }
                            </span>
                            明細
                          </>
                        ) : (
                          <>
                            <span className="calc-value">
                              {group.list.length}
                            </span>
                            種類
                          </>
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td className="num no-calc-scale">
                        {formatDetailNumber(head.detailNumber)}
                      </td>
                      <td>
                        {head.note === true && (
                          <span className="note-mark">説</span>
                        )}
                        {head.name}
                      </td>
                      <td>{head.descriptionLower}</td>
                      <td>{head.remarksLower}</td>
                    </tr>
                  </tbody>
                );
              })
            )}
          </table>
        </div>
      </section>

      {editor && (
        <div className="modal-backdrop" role="dialog">
          <div className="modal assembly-editor">
            <header>
              <h3>セット明細{editor.id === null ? "（新規）" : ""}</h3>
              <label className="set-part">
                セット用部位
                <PickInput
                  entries={aggregationPartEntries}
                  className="set-part-input"
                  halfWidth
                  commitOnBlur
                  value={editor.setPartInput}
                  title="管理用部位。一覧から選べます。番号を打つと名称に変わります"
                  onCommit={(text) => resolveSetPart(text)}
                />
                <span className="set-part-number">
                  {editor.setPartNumber ?? ""}
                </span>
              </label>
              <label className="note">
                備考
                <input
                  lang="ja"
                  value={editor.note}
                  onChange={(e) =>
                    setEditor((prev) =>
                      prev === null ? prev : { ...prev, note: e.target.value },
                    )
                  }
                />
              </label>
            </header>

            <div className="modal-body">
              <table className="grid" data-nav-shared ref={editorTableRef}>
                <thead>
                  <tr>
                    <th>行</th>
                    <th className="subject">工種科目</th>
                    <th>材種区分</th>
                    <th>部位番号／明細番号</th>
                    <th>部位名／名称</th>
                    <th>摘要</th>
                    <th>単位</th>
                    <th>掛け率</th>
                    <th>備考</th>
                    <th>積算用表示</th>
                    <th>操作</th>
                  </tr>
                </thead>
                {editor.items.map((item, index) => (
                  <tbody
                    key={item.key}
                    className={`detail-group ${item.note === true ? "note-row" : ""}`}
                  >
                    <tr className="upper-row">
                      <td rowSpan={2}>
                        {item.note === true && (
                          <span className="note-mark">説</span>
                        )}
                        {index + 1}
                      </td>
                      <td rowSpan={2} className="subject">
                        {item.note !== true && (
                          <select
                            value={item.subjectId}
                            title="この明細の工種科目（集計でこの科目に入ります）"
                            onChange={(e) =>
                              editItems(
                                updateItem(editor.items, index, {
                                  subjectId: Number.parseInt(
                                    e.target.value,
                                    10,
                                  ),
                                }),
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === "ArrowUp" || e.key === "ArrowDown")
                                e.stopPropagation();
                            }}
                          >
                            {options.subjects.map((row) => (
                              <option key={row.id} value={row.id}>
                                {row.id}：{row.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td rowSpan={2}>
                        <MasterCodeInput
                          entries={options.materialCategories}
                          listId="material-category-options"
                          value={item.materialCategory}
                          onChange={(value) =>
                            editItems(
                              updateItem(editor.items, index, {
                                materialCategory: value,
                              }),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="num"
                          value={item.partNumberInput}
                          onChange={(e) =>
                            editItems(
                              updateNumberInput(
                                editor.items,
                                index,
                                "partNumber",
                                e.target.value,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={item.partName}
                          onChange={(e) =>
                            editItems(
                              updateItem(editor.items, index, {
                                partName: e.target.value,
                              }),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={item.descriptionUpper}
                          onChange={(e) =>
                            editItems(
                              updateItem(editor.items, index, {
                                descriptionUpper: e.target.value,
                              }),
                            )
                          }
                        />
                      </td>
                      <td rowSpan={2}>
                        <PickInput
                          entries={unitEntries}
                          halfWidth
                          value={item.unit}
                          title="単位。一覧から選べます。番号を打つと単位の文字に変わります"
                          onCommit={(text) =>
                            editItems(
                              updateItem(editor.items, index, {
                                unit: resolveMasterName(options.units, text),
                              }),
                            )
                          }
                        />
                      </td>
                      <td rowSpan={2}>
                        <input
                          className="num"
                          value={item.coefficientInput}
                          onChange={(e) =>
                            editItems(
                              updateCoefficientInput(
                                editor.items,
                                index,
                                e.target.value,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={item.remarksUpper}
                          onChange={(e) =>
                            editItems(
                              updateItem(editor.items, index, {
                                remarksUpper: e.target.value,
                              }),
                            )
                          }
                        />
                      </td>
                      <td rowSpan={2}>
                        <input
                          lang="ja"
                          value={item.estimateDisplay}
                          onChange={(e) =>
                            editItems(
                              updateItem(editor.items, index, {
                                estimateDisplay: e.target.value,
                              }),
                            )
                          }
                        />
                      </td>
                      <td rowSpan={2} className="ops">
                        <button
                          type="button"
                          title="上へ"
                          onClick={() =>
                            editItems(moveItem(editor.items, index, index - 1))
                          }
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          title="下へ"
                          onClick={() =>
                            editItems(moveItem(editor.items, index, index + 1))
                          }
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          title="この明細を削除（最低1明細は残ります）"
                          disabled={editor.items.length <= 1}
                          onClick={() =>
                            editItems(removeItem(editor.items, index))
                          }
                        >
                          🗑
                        </button>
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <input
                          className="num"
                          value={item.detailNumberInput}
                          onChange={(e) =>
                            editItems(
                              updateNumberInput(
                                editor.items,
                                index,
                                "detailNumber",
                                e.target.value,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={item.name}
                          onChange={(e) =>
                            editItems(
                              updateItem(editor.items, index, {
                                name: e.target.value,
                              }),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={item.descriptionLower}
                          onChange={(e) =>
                            editItems(
                              updateItem(editor.items, index, {
                                descriptionLower: e.target.value,
                              }),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={item.remarksLower}
                          onChange={(e) =>
                            editItems(
                              updateItem(editor.items, index, {
                                remarksLower: e.target.value,
                              }),
                            )
                          }
                        />
                      </td>
                    </tr>
                  </tbody>
                ))}
              </table>
              <p className="hint">
                セット内の明細は明細マスターから写し取った控えです。ここでの修正は明細マスターには反映されません。計算式はセットには持たせず、呼び出した計算書で入力します。
              </p>
            </div>

            <footer>
              <button type="button" onClick={openPicker}>
                ➕ 明細マスターから追加
              </button>
              <button
                type="button"
                onClick={() =>
                  subject &&
                  editItems(addItem(editor.items, createEmptyItem(subject.id)))
                }
              >
                ➕ 空行を追加
              </button>
              {chooserReturnIds !== null && chooserReturnIds.length > 0 && (
                <button
                  type="button"
                  title="セット明細を選ぶ画面に戻ります（直した内容は保存します）"
                  onClick={() => void returnToChooser()}
                >
                  ← 選ぶ画面に戻る
                </button>
              )}
              {projectId === null && editor.id !== null && (
                <button type="button" onClick={requestDelete}>
                  🗑 このセットを削除
                </button>
              )}
              <span className="spacer" />
              {projectId !== null && editor.id !== null && (
                <button
                  type="button"
                  title="このセットを共通の仕上明細セットマスターへ写します（元のセットは残ります）"
                  onClick={() => void promote()}
                >
                  共通に写す
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setChooserReturnIds(null);
                  setEditor(null);
                }}
              >
                閉じる
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setChooserReturnIds(null);
                  void save();
                }}
              >
                💾 保存
              </button>
            </footer>
          </div>
        </div>
      )}

      {chooser.length > 0 && (
        <div className="modal-backdrop" role="dialog">
          <div className="modal picker">
            <header>
              <h3>
                セット明細を選ぶ（先頭の通常明細が同じセットが{chooser.length}
                件）
              </h3>
            </header>
            <div className="modal-body">
              {chooser.map((assembly, groupIndex) => (
                <table className="grid" key={assembly.id} ref={chooserTableRef}>
                  <thead>
                    <tr>
                      <th colSpan={6}>
                        {groupIndex + 1}．
                        {
                          assembly.items.filter((item) => item.note !== true)
                            .length
                        }
                        明細のセット
                        {assembly.note ? `（${assembly.note}）` : ""}
                      </th>
                    </tr>
                    <tr>
                      <th>部位番号／明細番号</th>
                      <th>部位名／名称</th>
                      <th>摘要</th>
                      <th>備考</th>
                      <th>単位</th>
                      <th>掛け率</th>
                    </tr>
                  </thead>
                  {assembly.items.map((item, itemIndex) => {
                    const band =
                      item.note === true
                        ? null
                        : assemblyBandColor(headItem(assembly)?.partNumber);
                    const open = (): void => {
                      setChooserReturnIds(
                        chooser.map((chooserAssembly) => chooserAssembly.id),
                      );
                      setChooser([]);
                      void openEditor(assembly);
                    };
                    return (
                      // 一覧と同じ1明細2行の見た目にする（セットが2種類以上でも崩さない）
                      <tbody
                        key={`${assembly.id}-${itemIndex}`}
                        className={`detail-group ${item.note === true ? "note-row " : ""}${band ? "banded" : ""}`}
                        style={band ? { backgroundColor: band } : undefined}
                        tabIndex={0}
                        onDoubleClick={open}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") open();
                        }}
                      >
                        <tr className="upper-row">
                          <td className="num no-calc-scale">
                            {formatDetailNumber(item.partNumber)}
                          </td>
                          <td>{item.partName}</td>
                          <td>{item.descriptionUpper}</td>
                          <td>{item.remarksUpper}</td>
                          <td rowSpan={2}>{item.unit}</td>
                          <td rowSpan={2} className="num no-calc-scale">
                            {item.coefficient}
                          </td>
                        </tr>
                        <tr>
                          <td className="num no-calc-scale">
                            {formatDetailNumber(item.detailNumber)}
                          </td>
                          <td>
                            {item.note === true && (
                              <span className="note-mark">説</span>
                            )}
                            {item.name}
                          </td>
                          <td>{item.descriptionLower}</td>
                          <td>{item.remarksLower}</td>
                        </tr>
                      </tbody>
                    );
                  })}
                </table>
              ))}
            </div>
            <footer>
              <span className="hint">
                どの行をダブルクリック／Enterでもそのセットを開きます
              </span>
              <span className="spacer" />
              <button type="button" onClick={() => setChooser([])}>
                閉じる
              </button>
            </footer>
          </div>
        </div>
      )}

      {pickerOpen && (
        <div className="modal-backdrop" role="dialog">
          <div className="modal picker">
            <header>
              <h3>明細マスターから選ぶ</h3>
              {projectId !== null &&
                (Object.keys(SCOPE_LABEL) as PickerScope[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={pickerScope === key ? "on" : ""}
                    onClick={() => setPickerScope(key)}
                  >
                    {SCOPE_LABEL[key]}
                  </button>
                ))}
              <select
                value={pickerSubjectId === null ? "" : String(pickerSubjectId)}
                title="どの工種科目からでも選べます"
                onChange={(e) => {
                  const id = Number.parseInt(e.target.value, 10);
                  setPickerSubjectId(Number.isNaN(id) ? null : id);
                }}
              >
                <option value="">（工種科目を選ぶ）</option>
                {options.subjects.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.id}：{row.name}
                  </option>
                ))}
              </select>
              <span className="count">
                <span className="calc-value">{pickerDetails.length}</span>件
              </span>
            </header>
            <div className="modal-body">
              <table className="grid detail-picker-grid">
                <thead>
                  <tr>
                    <th>明細番号</th>
                    <th>名称</th>
                    <th>摘要</th>
                    <th>単位</th>
                  </tr>
                </thead>
                <tbody>
                  {pickerDetails.map((detail, detailIndex) => (
                    <tr
                      key={`${detail.id}-${detailIndex}`}
                      tabIndex={0}
                      onDoubleClick={() => pickDetail(detail)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") pickDetail(detail);
                      }}
                    >
                      <td className="num no-calc-scale">
                        {formatDetailNumber(detail.detailNumber)}
                      </td>
                      <td>
                        {detail.partName} / {detail.name}
                      </td>
                      <td>
                        {detail.descriptionUpper} {detail.descriptionLower}
                      </td>
                      <td>{detail.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer>
              <span className="hint">
                行をダブルクリック／Enterで取り込みます（何件でも続けて足せます）
              </span>
              <span className="spacer" />
              <button type="button" onClick={() => setPickerOpen(false)}>
                閉じる
              </button>
            </footer>
          </div>
        </div>
      )}

      {deleteConfirm && (
        <div className="modal-backdrop" role="dialog">
          <div className="modal confirm">
            <p>
              このセット（{deleteConfirm.name}
              ）を削除しますか。もう計算書に呼び出してある明細はそのまま残ります。
            </p>
            <footer>
              <button type="button" onClick={() => setDeleteConfirm(null)}>
                やめる
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => void applyDelete()}
              >
                削除する
              </button>
            </footer>
          </div>
        </div>
      )}

      <UnitOptions units={options.units} />
      <MasterCodeOptions
        entries={options.materialCategories}
        listId="material-category-options"
      />
    </div>
  );
}
