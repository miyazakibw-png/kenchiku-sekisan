import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  MasterOptions,
  ProjectField,
  ProjectSummary,
} from "@shared/types";
import {
  copyName,
  filterProjectsBySearch,
  moveProject,
  normalizeDate,
  pinnedOnTop,
  sortProjects,
  type LedgerSortKey,
} from "./projectLedger";
import ProjectWorkspacePage from "./ProjectWorkspacePage";
import {
  allLedgerColumns,
  applyColumnSettings,
  COLUMN_SETTINGS_STORAGE_KEY,
  loadColumnSettings,
  loadColumnWidths,
  moveSetting,
  optionalColumnSettings,
  saveColumnSettings,
  saveColumnWidths,
  type LedgerColumn,
  type LedgerColumnSetting,
} from "./ledgerColumns";
import {
  MARK_NUMBERS,
  filterProjectsByMarks,
  loadMarkNames,
  saveMarkNames,
  toggleMark,
} from "./projectMarks";
import "./ProjectLedgerPage.css";

const DEFAULT_WIDTH = 140;
const MIN_WIDTH = 40;

const SORT_KEYS: LedgerSortKey[] = [
  "projectDate",
  "managementNo",
  "name",
  "builderName",
  "designerName",
  "note",
];

function isSortKey(key: string): key is LedgerSortKey {
  return SORT_KEYS.some((sortKey) => sortKey === key);
}

/** 台帳の標準列（工事名称・建設会社・設計事務所・備考）の値 */
function textValue(project: ProjectSummary, key: string): string {
  if (key === "name") return project.name;
  if (key === "builderName") return project.builderName;
  if (key === "designerName") return project.designerName;
  if (key === "note") return project.note;
  return "";
}

function textPatch(key: string, value: string): Partial<ProjectSummary> {
  if (key === "name") return { name: value };
  if (key === "builderName") return { builderName: value };
  if (key === "designerName") return { designerName: value };
  if (key === "note") return { note: value };
  return {};
}

interface LedgerProps {
  options: MasterOptions;
  /** 物件専用ウィンドウのときは、その工事を最初から開く */
  initialProjectId?: number | null;
  /** 最初から開く画面（#project=N&menu=… で別窓を特定の画面で開くとき） */
  initialMenu?: string | null;
}

export default function ProjectLedgerPage({
  options,
  initialProjectId = null,
  initialMenu = null,
}: LedgerProps): JSX.Element {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [fields, setFields] = useState<ProjectField[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** 開いている工事（積算操作画面） */
  const [openedId, setOpenedId] = useState<number | null>(initialProjectId);
  const projectWindow = initialProjectId !== null;
  const [fieldEditor, setFieldEditor] = useState<ProjectField[] | null>(null);
  const [sortDescending, setSortDescending] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const dragIndex = useRef<number | null>(null);
  const [columnSettings, setColumnSettings] = useState<LedgerColumnSetting[]>(
    () => loadColumnSettings(),
  );
  const [columnEditor, setColumnEditor] = useState<
    LedgerColumnSetting[] | null
  >(null);
  const [columnWidths, setColumnWidths] =
    useState<Record<string, number>>(loadColumnWidths);
  const widthRef = useRef(columnWidths);
  widthRef.current = columnWidths;
  const [markNames, setMarkNames] = useState<string[]>(() => loadMarkNames());
  const [markNameEditor, setMarkNameEditor] = useState<string[] | null>(null);
  /** 表示するチェック。空なら全表示 */
  const [markFilter, setMarkFilter] = useState<number[]>([]);
  const [searchText, setSearchText] = useState("");

  const columns = useMemo(
    () => allLedgerColumns(fields, markNames),
    [fields, markNames],
  );
  const shownColumns = useMemo(
    () => applyColumnSettings(columns, columnSettings),
    [columns, columnSettings],
  );
  /** 「工事を開く」の列は備考欄の手前に出す（備考が隠れているときはいちばん右） */
  const openAt = useMemo(() => {
    const at = shownColumns.findIndex((column) => column.key === "note");
    return at < 0 ? shownColumns.length : at;
  }, [shownColumns]);
  const shownProjects = useMemo(
    () =>
      filterProjectsBySearch(
        filterProjectsByMarks(projects, markFilter),
        searchText,
      ),
    [projects, markFilter, searchText],
  );
  const searchActive = searchText.trim() !== "";

  const startResize = useCallback(
    (key: string, event: React.MouseEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const startX = event.clientX;
      const startWidth = widthRef.current[key] ?? DEFAULT_WIDTH;
      const move = (e: MouseEvent): void => {
        const next = {
          ...widthRef.current,
          [key]: Math.max(MIN_WIDTH, startWidth + e.clientX - startX),
        };
        setColumnWidths(next);
      };
      const up = (): void => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        saveColumnWidths(widthRef.current);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [],
  );

  const saveColumns = useCallback(() => {
    if (!columnEditor) return;
    saveColumnSettings(columnEditor);
    setColumnSettings(columnEditor);
    setColumnEditor(null);
    setToast("列の表示・並びを保存しました");
  }, [columnEditor]);

  const reload = useCallback(async (): Promise<ProjectSummary[]> => {
    const ledger = await window.sekisan.getProjectLedger();
    const nextProjects = pinnedOnTop(ledger.projects);
    setProjects(nextProjects);
    setFields(ledger.fields);
    return nextProjects;
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const selected = useMemo(
    () => projects.find((project) => project.id === selectedId) ?? null,
    [projects, selectedId],
  );

  const exportOne = useCallback(async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await window.sekisan.exportProjectFile(selected.id);
      setToast(result.message);
    } catch (error) {
      setToast(`書き出せませんでした：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }, [selected]);

  const importOne = useCallback(async () => {
    setBusy(true);
    try {
      const result = await window.sekisan.importProjectFile();
      setToast(result.message);
      await reload();
    } catch (error) {
      setToast(`読み込めませんでした：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }, [reload]);

  const deleteOne = useCallback(async () => {
    if (!selected) return;
    const projectId = selected.id;
    setBusy(true);
    try {
      const result = await window.sekisan.deleteProject(projectId);
      setToast(result.message);
      const nextProjects = await reload();
      if (!nextProjects.some((project) => project.id === projectId))
        setSelectedId(null);
    } catch (error) {
      setToast(`消せませんでした：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }, [reload, selected]);

  const persistOrder = useCallback(async (ordered: ProjectSummary[]) => {
    setProjects(ordered);
    setProjects(
      await window.sekisan.reorderProjects(
        ordered.map((project) => project.id),
      ),
    );
  }, []);

  const saveProject = useCallback(async (project: ProjectSummary) => {
    const saved = await window.sekisan.saveProject({
      id: project.id,
      projectDate: project.projectDate,
      name: project.name,
      builderName: project.builderName,
      designerName: project.designerName,
      note: project.note,
      pinned: project.pinned,
      fieldValues: project.fieldValues,
      marks: project.marks,
    });
    setProjects((prev) =>
      prev.map((row) => (row.id === saved.id ? saved : row)),
    );
    setToast("保存しました");
  }, []);

  // 積算操作画面（別ウィンドウ）で表示項目を変えたとき台帳の列にも反映する
  useEffect(() => {
    const sync = (event: StorageEvent): void => {
      if (event.key === null || event.key === COLUMN_SETTINGS_STORAGE_KEY)
        setColumnSettings(loadColumnSettings());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  // 別のウィンドウ（工事概要など）で直された内容を台帳にも反映する
  useEffect(
    () =>
      window.sekisan.onProjectChanged((saved) =>
        setProjects((prev) =>
          prev.map((row) => (row.id === saved.id ? saved : row)),
        ),
      ),
    [],
  );

  /** 画面上の編集は行だけを差し替え、確定（フォーカスアウト）で保存する */
  const editRow = useCallback((id: number, patch: Partial<ProjectSummary>) => {
    setProjects((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }, []);

  /** チェックは押した時点で保存する（表示切替にすぐ効かせる） */
  const setMark = useCallback(
    (project: ProjectSummary, mark: number, on: boolean) => {
      const next = { ...project, marks: toggleMark(project.marks, mark, on) };
      editRow(project.id, { marks: next.marks });
      void saveProject(next);
    },
    [editRow, saveProject],
  );

  const editFieldValue = useCallback(
    (project: ProjectSummary, fieldId: number, value: string) =>
      editRow(project.id, {
        fieldValues: { ...project.fieldValues, [fieldId]: value },
      }),
    [editRow],
  );

  const create = useCallback(async () => {
    const created = await window.sekisan.createProject("新規工事");
    await reload();
    setSelectedId(created.id);
    setToast(`管理番号 ${created.managementNo} を作成しました`);
  }, [reload]);

  const copy = useCallback(async () => {
    if (!selected) return;
    const created = await window.sekisan.copyProject(
      selected.id,
      copyName(selected.name),
    );
    await reload();
    setSelectedId(created.id);
    setToast(`${selected.name} をコピーしました（${created.managementNo}）`);
  }, [reload, selected]);

  const sortBy = useCallback(
    (key: LedgerSortKey) => {
      const descending = !sortDescending;
      setSortDescending(descending);
      void persistOrder(sortProjects(projects, key, descending));
    },
    [persistOrder, projects, sortDescending],
  );

  const sortColumn = useCallback(
    (column: LedgerColumn) => {
      if (isSortKey(column.key)) sortBy(column.key);
    },
    [sortBy],
  );

  const move = useCallback(
    (from: number, to: number) => {
      const moved = moveProject(projects, from, to);
      if (moved !== projects) void persistOrder(moved);
    },
    [persistOrder, projects],
  );

  /** 「上に固定」を切り替える（固定した工事は台帳の先頭の段にまとまる） */
  const togglePin = useCallback(
    async (project: ProjectSummary) => {
      const next = { ...project, pinned: !project.pinned };
      await saveProject(next);
      await persistOrder(
        pinnedOnTop(
          projects.map((row) => (row.id === project.id ? next : row)),
        ),
      );
      setToast(
        next.pinned
          ? `${project.name} を上の段に固定しました`
          : `${project.name} の固定を外しました`,
      );
    },
    [persistOrder, projects, saveProject],
  );

  const commitDate = useCallback(
    (project: ProjectSummary, input: string) => {
      const normalized = normalizeDate(input);
      if (!normalized) {
        setToast("日付は 2026-08-17 の形式で入力してください");
        return;
      }
      void saveProject({ ...project, projectDate: normalized });
    },
    [saveProject],
  );

  const saveFields = useCallback(async () => {
    if (!fieldEditor) return;
    setFields(await window.sekisan.saveProjectFields(fieldEditor));
    setFieldEditor(null);
    await reload();
    setToast("表示項目を保存しました");
  }, [fieldEditor, reload]);

  const selectedIndex = projects.findIndex(
    (project) => project.id === selectedId,
  );
  const opened = projects.find((project) => project.id === openedId) ?? null;

  if (opened) {
    return (
      <ProjectWorkspacePage
        project={opened}
        fields={fields}
        options={options}
        initialMenu={initialMenu}
        onSave={(project) => void saveProject(project)}
        onBack={() => {
          if (projectWindow) void window.sekisan.closeWindow();
          else setOpenedId(null);
        }}
        backLabel={projectWindow ? "✕ この工事を閉じる" : undefined}
      />
    );
  }

  return (
    <div className="project-page">
      <div className="toolbar">
        <h2>物件管理台帳</h2>
        <button type="button" onClick={() => void create()}>
          ➕ 新規作成
        </button>
        <button type="button" disabled={!selected} onClick={() => void copy()}>
          ⧉ 既存物件をコピー
        </button>
        <button
          type="button"
          disabled={selectedIndex <= 0}
          onClick={() => move(selectedIndex, selectedIndex - 1)}
        >
          ↑ 上へ
        </button>
        <button
          type="button"
          disabled={selectedIndex < 0 || selectedIndex >= projects.length - 1}
          onClick={() => move(selectedIndex, selectedIndex + 1)}
        >
          ↓ 下へ
        </button>
        <button
          type="button"
          onClick={() => setFieldEditor(fields.map((field) => ({ ...field })))}
        >
          ⚙ 表示項目
        </button>
        <button
          type="button"
          onClick={() =>
            setColumnEditor(optionalColumnSettings(columns, columnSettings))
          }
        >
          🧩 列の表示・並び
        </button>
        <button
          type="button"
          disabled={!selected}
          onClick={() =>
            selected && void window.sekisan.openProjectWindow(selected.id)
          }
        >
          🗔 工事を開く
        </button>
        <button
          type="button"
          title="選んだ工事を1つのファイルに掃き出します（パソコン間のデータ移動）"
          disabled={!selected || busy}
          onClick={() => void exportOne()}
        >
          📤 この工事を掃き出す
        </button>
        <button
          type="button"
          title="掃き出したファイルを読み込み、新しい工事として足します（同じ管理番号があれば置き換えるか選べます）"
          disabled={busy}
          onClick={() => void importOne()}
        >
          📥 物件を読み込む
        </button>
        <button
          type="button"
          title="選んだ工事を消します（確認画面が出ます。消した工事は元に戻せません）"
          disabled={!selected || busy}
          onClick={() => void deleteOne()}
        >
          🗑 この工事を消す
        </button>
        <button type="button" onClick={() => setMarkNameEditor([...markNames])}>
          🏷 チェックの名前
        </button>
        <span className="hint">
          ダブルクリックで別ウィンドウ（複数物件を同時に作業できます）／ドラッグ・列見出しで並べ替え
        </span>
        <span className="status">{toast}</span>
      </div>

      <div className="mark-filter">
        <span className="label">表示切替</span>
        <label className={markFilter.length === 0 ? "on" : ""}>
          <input
            type="radio"
            checked={markFilter.length === 0}
            onChange={() => setMarkFilter([])}
          />
          全表示
        </label>
        {MARK_NUMBERS.map((mark) => (
          <label
            key={mark}
            className={markFilter.includes(mark) ? "on" : ""}
            title="複数選べます（選んだチェックのどれかが付いた工事を出します）"
          >
            <input
              type="checkbox"
              checked={markFilter.includes(mark)}
              onChange={(e) =>
                setMarkFilter(toggleMark(markFilter, mark, e.target.checked))
              }
            />
            {markNames[mark - 1]}
          </label>
        ))}
        <input
          type="search"
          className="ledger-search"
          placeholder="検索（例 2026-07・工事名称）"
          title="年月（2026-07）で日付を、ほかの文字で管理番号・工事名称・備考などを探します"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
        <span className="hint">
          {markFilter.length === 0 && !searchActive
            ? `全${projects.length}件`
            : `${shownProjects.length} / ${projects.length}件`}
        </span>
      </div>

      <div className="project-list-area">
        <table className="grid project-list">
          <colgroup>
            <col style={{ width: "20px" }} />
            {shownColumns.map((column, index) => (
              <Fragment key={column.key}>
                {index === openAt && (
                  <col className="open" style={{ width: "110px" }} />
                )}
                <col
                  style={{
                    width: `${columnWidths[column.key] ?? DEFAULT_WIDTH}px`,
                  }}
                />
              </Fragment>
            ))}
            {openAt === shownColumns.length && (
              <col className="open" style={{ width: "110px" }} />
            )}
          </colgroup>
          <thead>
            <tr>
              <th className="handle" />
              {shownColumns.map((column, index) => (
                <Fragment key={column.key}>
                  {index === openAt && (
                    <th className="open" title="この行の工事を開きます">
                      開く
                    </th>
                  )}
                  <th
                    onClick={() => sortColumn(column)}
                    title="クリックで並べ替え／右端のドラッグで列幅"
                  >
                    {column.title}
                    <span
                      className="col-resize"
                      onMouseDown={(e) => startResize(column.key, e)}
                    />
                  </th>
                </Fragment>
              ))}
              {openAt === shownColumns.length && (
                <th className="open" title="この行の工事を開きます">
                  開く
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {projects.length === 0 && (
              <tr>
                <td colSpan={2 + shownColumns.length} className="empty">
                  物件がまだありません。「新規作成」から追加してください。
                </td>
              </tr>
            )}
            {projects.length > 0 && shownProjects.length === 0 && (
              <tr>
                <td colSpan={2 + shownColumns.length} className="empty">
                  {searchActive
                    ? "検索に合う工事はありません。検索を空にするか「全表示」に戻せます。"
                    : "選んだチェックの工事はありません。「全表示」に戻せます。"}
                </td>
              </tr>
            )}
            {shownProjects.map((project) => {
              const index = projects.findIndex((row) => row.id === project.id);
              return (
                <tr
                  key={project.id}
                  draggable
                  className={selectedId === project.id ? "selected" : ""}
                  onClick={() => setSelectedId(project.id)}
                  onDoubleClick={() =>
                    void window.sekisan.openProjectWindow(project.id)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      void window.sekisan.openProjectWindow(project.id);
                  }}
                  onDragStart={() => {
                    dragIndex.current = index;
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex.current !== null)
                      move(dragIndex.current, index);
                    dragIndex.current = null;
                  }}
                >
                  <td className="handle" title="ドラッグで並べ替え">
                    <button
                      type="button"
                      className={project.pinned ? "pin on" : "pin"}
                      title={
                        project.pinned
                          ? "上の段の固定を外します"
                          : "この工事を上の段に固定します（並べ替え・ドラッグでは動きません）"
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        void togglePin(project);
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      📌
                    </button>
                    ⋮⋮
                  </td>
                  {shownColumns.map((column, index) => (
                    <Fragment key={column.key}>
                      {index === openAt && (
                        <td className="open">
                          <button
                            type="button"
                            title="この工事を別ウインドウで開きます"
                            onClick={(e) => {
                              e.stopPropagation();
                              void window.sekisan.openProjectWindow(project.id);
                            }}
                            onDoubleClick={(e) => e.stopPropagation()}
                          >
                            🗔 工事を開く
                          </button>
                        </td>
                      )}
                      <td
                        className={
                          column.key === "managementNo"
                            ? "management-no"
                            : undefined
                        }
                        title={
                          column.key === "managementNo"
                            ? "管理用の自動採番のため変更できません"
                            : undefined
                        }
                      >
                        {column.key === "managementNo" ? (
                          project.managementNo
                        ) : column.mark !== undefined ? (
                          <input
                            type="checkbox"
                            checked={project.marks.includes(column.mark)}
                            onChange={(e) =>
                              column.mark !== undefined &&
                              setMark(project, column.mark, e.target.checked)
                            }
                          />
                        ) : column.key === "projectDate" ? (
                          <input
                            className="date"
                            value={project.projectDate}
                            onChange={(e) =>
                              editRow(project.id, {
                                projectDate: e.target.value,
                              })
                            }
                            onBlur={(e) => commitDate(project, e.target.value)}
                          />
                        ) : column.fieldId !== undefined ? (
                          <input
                            lang="ja"
                            value={project.fieldValues[column.fieldId] ?? ""}
                            onChange={(e) =>
                              column.fieldId !== undefined &&
                              editFieldValue(
                                project,
                                column.fieldId,
                                e.target.value,
                              )
                            }
                            onBlur={() => void saveProject(project)}
                          />
                        ) : (
                          <input
                            lang="ja"
                            value={textValue(project, column.key)}
                            onChange={(e) =>
                              editRow(
                                project.id,
                                textPatch(column.key, e.target.value),
                              )
                            }
                            onBlur={() => void saveProject(project)}
                          />
                        )}
                      </td>
                    </Fragment>
                  ))}
                  {openAt === shownColumns.length && (
                    <td className="open">
                      <button
                        type="button"
                        title="この工事を別ウインドウで開きます"
                        onClick={(e) => {
                          e.stopPropagation();
                          void window.sekisan.openProjectWindow(project.id);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        🗔 工事を開く
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {columnEditor && (
        <div className="modal-backdrop" role="dialog">
          <div className="modal columns">
            <header>
              <h3>列の表示・並び</h3>
              <span className="hint">
                日付・管理番号・工事名称はいつも先頭に表示します／
                積算操作画面の項目もこの並びで出ます
              </span>
            </header>
            <div className="modal-body">
              <table className="grid">
                <thead>
                  <tr>
                    <th>表示</th>
                    <th>列</th>
                    <th>並べ替え</th>
                  </tr>
                </thead>
                <tbody>
                  {columnEditor.map((setting, index) => (
                    <tr key={setting.key}>
                      <td className="col-active">
                        <input
                          type="checkbox"
                          checked={setting.visible}
                          onChange={(e) =>
                            setColumnEditor(
                              columnEditor.map((row, i) =>
                                i === index
                                  ? { ...row, visible: e.target.checked }
                                  : row,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        {columns.find((column) => column.key === setting.key)
                          ?.title ?? setting.key}
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() =>
                            setColumnEditor(
                              moveSetting(columnEditor, index, index - 1),
                            )
                          }
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={index === columnEditor.length - 1}
                          onClick={() =>
                            setColumnEditor(
                              moveSetting(columnEditor, index, index + 1),
                            )
                          }
                        >
                          ↓
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer>
              <span className="spacer" />
              <button type="button" onClick={() => setColumnEditor(null)}>
                閉じる
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => saveColumns()}
              >
                💾 保存
              </button>
            </footer>
          </div>
        </div>
      )}

      {fieldEditor && (
        <div className="modal-backdrop" role="dialog">
          <div className="modal fields">
            <header>
              <h3>表示項目（ユーザー定義列）</h3>
              <span className="hint">
                表示文字数は画面に見える範囲の指定です。入力自体は制限しません
              </span>
            </header>
            <div className="modal-body">
              <table className="grid">
                <thead>
                  <tr>
                    <th>タイトル</th>
                    <th>表示文字数（半角）</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {fieldEditor.map((field, index) => (
                    <tr key={field.id > 0 ? field.id : `new-${index}`}>
                      <td>
                        <input
                          lang="ja"
                          value={field.title}
                          onChange={(e) =>
                            setFieldEditor(
                              fieldEditor.map((row, i) =>
                                i === index
                                  ? { ...row, title: e.target.value }
                                  : row,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="num"
                          value={field.displayWidth}
                          onChange={(e) =>
                            setFieldEditor(
                              fieldEditor.map((row, i) =>
                                i === index
                                  ? {
                                      ...row,
                                      displayWidth: Number(e.target.value) || 0,
                                    }
                                  : row,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            setFieldEditor(
                              fieldEditor.filter((_row, i) => i !== index),
                            )
                          }
                        >
                          🗑
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer>
              <button
                type="button"
                onClick={() =>
                  setFieldEditor([
                    ...fieldEditor,
                    {
                      id: 0,
                      title: "追加項目",
                      displayWidth: 30,
                      displayOrder: fieldEditor.length + 1,
                    },
                  ])
                }
              >
                ➕ 表項目を追加
              </button>
              <span className="spacer" />
              <button type="button" onClick={() => setFieldEditor(null)}>
                閉じる
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => void saveFields()}
              >
                💾 保存
              </button>
            </footer>
          </div>
        </div>
      )}

      {markNameEditor && (
        <div className="modal-backdrop" role="dialog">
          <div className="modal fields">
            <header>
              <h3>チェックの名前</h3>
              <span className="hint">
                取引先名などに変えられます（この端末に記憶します）
              </span>
            </header>
            <div className="modal-body">
              <table className="grid">
                <tbody>
                  {markNameEditor.map((name, index) => (
                    <tr key={MARK_NUMBERS[index]}>
                      <td>{`チェック${MARK_NUMBERS[index]}`}</td>
                      <td>
                        <input
                          lang="ja"
                          value={name}
                          onChange={(e) =>
                            setMarkNameEditor(
                              markNameEditor.map((row, i) =>
                                i === index ? e.target.value : row,
                              ),
                            )
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer>
              <span className="spacer" />
              <button type="button" onClick={() => setMarkNameEditor(null)}>
                閉じる
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const names = markNameEditor.map((name, index) =>
                    name.trim() === ""
                      ? `チェック${MARK_NUMBERS[index]}`
                      : name,
                  );
                  saveMarkNames(names);
                  setMarkNames(names);
                  setMarkNameEditor(null);
                  setToast("チェックの名前を保存しました");
                }}
              >
                💾 保存
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
