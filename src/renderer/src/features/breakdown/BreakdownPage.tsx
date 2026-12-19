import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  BreakdownExportKind,
  BreakdownRowRecord,
  BreakdownSettingsRecord,
  BreakdownVersion,
  BreakdownView,
  ProjectSummary,
  Subject,
} from "@shared/types";
import {
  amountOf,
  applyTextSettingsToRows,
  BREAKDOWN_LAYOUT,
  NAME_PATTERN,
  relayoutBreakdownRows,
  reorderBySubjectOrder,
} from "../../../../core/breakdown/breakdown";
import type { BreakdownHalfField } from "../../../../core/breakdown/compare";
import { moveRow } from "../../../../core/breakdown/compare";
import {
  compareBlocksBySubject,
  headingTextOf,
  toCompareBlocks,
  type CompareBlock,
} from "../../../../core/breakdown/compareBlocks";
import "../estimate/EstimatePartsPage.css";
import "../aggregate/AggregatePage.css";
import "./BreakdownPage.css";
import { useTableResize } from "../../hooks/useTableResize";
import { useUndoRedo } from "../../hooks/useUndoRedo";
import { ask, pick } from "../common/askDialog";

interface Props {
  project: ProjectSummary;
  onBack: () => void;
}

const EMPTY_SETTINGS: BreakdownSettingsRecord = {
  projectId: 0,
  layout: BREAKDOWN_LAYOUT.twoLine,
  namePattern: NAME_PATTERN.asIs,
  nameWidth: "raw",
  descriptionCharWidth: "raw",
  descriptionWidth: 0,
  roundThreshold1: 100,
  roundDecimals1: 0,
  roundThreshold2: 0,
  roundDecimals2: 1,
  roundDecimals3: 2,
  subjectOrder: [],
  replacements: [],
  unitOrder: [],
  unitReplacements: [],
  partTitlesOn: false,
  continuousPages: false,
  partTitles: [],
  detailsPerPage: 17,
  detailsPerPageLater: 16,
  workCategory: "建築主体工事",
};

/**
 * 打ち終わり（欄を出る・Enter）で確定する入力欄。
 * 1文字ごとに書き換えると漢字変換が切れるため。
 */
function TextInput({
  value,
  onCommit,
  className,
}: {
  value: string;
  onCommit: (value: string) => void;
  className?: string;
}): JSX.Element {
  return (
    <input
      lang="ja"
      key={value}
      className={className}
      defaultValue={value}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={(e) => {
        if (e.target.value !== value) onCommit(e.target.value);
      }}
    />
  );
}

/** 数値の入力欄（空欄は null、数字でなければ null） */
function NumberInput({
  value,
  onCommit,
  className,
}: {
  value: number | null;
  onCommit: (value: number | null) => void;
  className?: string;
}): JSX.Element {
  return (
    <TextInput
      value={value === null ? "" : String(value)}
      className={className}
      onCommit={(text) => {
        const parsed = Number.parseFloat(text);
        onCommit(
          text.trim() === "" || !Number.isFinite(parsed) ? null : parsed,
        );
      }}
    />
  );
}

/**
 * 表の中の上下・Enterの移動。
 * 同じ欄の上段→下段→次の明細の上段へ進み、上へも同じ順で戻る。
 */
function navKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (event.nativeEvent.isComposing) return;
  const dir =
    event.key === "ArrowDown" || event.key === "Enter"
      ? 1
      : event.key === "ArrowUp"
        ? -1
        : 0;
  if (dir === 0) return;
  const td = target.closest("td");
  const tr = target.closest("tr");
  if (!td || !tr) return;
  event.preventDefault();
  const inputs = Array.from(td.querySelectorAll("input"));
  const within = inputs[inputs.indexOf(target) + dir];
  if (within) {
    within.focus();
    return;
  }
  let row: Element | null = tr;
  for (;;) {
    row = dir > 0 ? row.nextElementSibling : row.previousElementSibling;
    if (!row) return;
    const cell = row.children[td.cellIndex];
    const found = cell?.querySelectorAll("input");
    const pick = dir > 0 ? found?.[0] : found?.[(found?.length ?? 0) - 1];
    if (pick instanceof HTMLInputElement) {
      pick.focus();
      return;
    }
  }
}

/** 1ページの明細数。空欄や数字でないときは既定の数に戻す */
function pageCount(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
}

/**
 * 設定に出す単位の一覧。
 * 転記のときに集計書から抜き出した並びを使い、そこに無い単位は今の内訳書の行から拾う
 * （変更後の単位はもう置き換わっているので出さない）。
 */
function unitsOf(
  settings: BreakdownSettingsRecord,
  rows: readonly BreakdownRowRecord[],
): string[] {
  const units = [...settings.unitOrder];
  const replaced = settings.unitReplacements.map((rule) => rule.to);
  rows.forEach((row) => {
    if (row.unit === "" || units.includes(row.unit)) return;
    if (replaced.includes(row.unit)) return;
    units.push(row.unit);
  });
  return units;
}

function subjectListKey(subjectId: number | string, name: string): string {
  return JSON.stringify([typeof subjectId, subjectId, name]);
}

function blankRow(): BreakdownRowRecord {
  return {
    id: null,
    displayOrder: 0,
    rowKind: "blank",
    subjectId: null,
    subjectName: "",
    masterKey: "",
    aggregateItemId: null,
    partName: "",
    nameUpper: "",
    nameLower: "",
    descriptionUpper: "",
    descriptionLower: "",
    quantity: null,
    unit: "",
    unitPrice: null,
    amount: null,
    remarksUpper: "",
    remarksLower: "",
    struck: 0,
  };
}

/** 内訳書の版のまとめ方（科目別は何も付けない） */
function groupingLabel(grouping: BreakdownVersion["grouping"]): string {
  if (grouping === "room") return "（部屋別）";
  if (grouping === "part") return "（部位別）";
  return "";
}

/**
 * 内訳書。集計書兼工事マスターから変換転記して作る。
 * 3層目＝工種科目の見出し、4層目＝その科目の明細（基準は2段1行）。
 * 提出の回ごとに版を残し、前回との比較ができる。
 */
export default function BreakdownPage({ project, onBack }: Props): JSX.Element {
  const tableRef = useTableResize("table-widths-breakdown-compare-v4");
  const tableRef1 = useTableResize("table-widths-breakdown-v1");
  const [view, setView] = useState<BreakdownView>({
    version: null,
    rows: [],
    settings: { ...EMPTY_SETTINGS, projectId: project.id },
  });
  const [versions, setVersions] = useState<BreakdownVersion[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<
    number | string | null
  >(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const compareScrollRef = useRef<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<"none" | "settings" | "compare">("none");
  const [message, setMessage] = useState("");
  const [descriptionWidthDraft, setDescriptionWidthDraft] = useState("0");
  const [savingDescriptionWidth, setSavingDescriptionWidth] = useState(false);
  const [leftRows, setLeftRows] = useState<BreakdownRowRecord[]>([]);
  const [rightRows, setRightRows] = useState<BreakdownRowRecord[]>([]);
  const [compareTarget, setCompareTarget] = useState<number | null>(null);
  /** 比較画面でコピーした明細（左右どちらへでも貼れる） */
  const [copied, setCopied] = useState<BreakdownRowRecord[] | null>(null);
  /** 比較画面で行を直したら少し待って自動で保存する（開けた空行も残す） */
  const [compareDirty, setCompareDirty] = useState(0);
  /** 比較画面の行操作を戻る／進むできるようにする */
  const history = useUndoRedo<{
    left: BreakdownRowRecord[];
    right: BreakdownRowRecord[];
  }>();

  /** 行を動かす前に今の状態を履歴へ積む */
  const editCompare = (
    side: "left" | "right",
    change: (rows: BreakdownRowRecord[]) => BreakdownRowRecord[],
  ): void => {
    history.push({ left: leftRows, right: rightRows });
    if (side === "left") setLeftRows(change(leftRows));
    else setRightRows(change(rightRows));
    setCompareDirty((count) => count + 1);
  };

  const undoCompare = (): void => {
    const previous = history.undo({ left: leftRows, right: rightRows });
    if (!previous) return;
    setLeftRows(previous.left);
    setRightRows(previous.right);
    setCompareDirty((count) => count + 1);
  };

  const redoCompare = (): void => {
    const next = history.redo({ left: leftRows, right: rightRows });
    if (!next) return;
    setLeftRows(next.left);
    setRightRows(next.right);
    setCompareDirty((count) => count + 1);
  };

  const reload = useCallback(
    async (versionId?: number) => {
      const next = await window.sekisan.getBreakdown(project.id, versionId);
      const relayouted = {
        ...next,
        rows: relayoutBreakdownRows(next.rows, next.settings),
      };
      setView(relayouted);
      setLeftRows(relayouted.rows);
      setVersions(await window.sekisan.listBreakdownVersions(project.id));
    },
    [project.id],
  );

  useEffect(() => {
    void (async () => {
      setSubjects(await window.sekisan.listSubjects());
      await reload();
    })();
  }, [reload]);

  const settings = view.settings;
  const parsedDescriptionWidth = Number(descriptionWidthDraft);
  const normalizedDescriptionWidth =
    Number.isFinite(parsedDescriptionWidth) && parsedDescriptionWidth >= 0
      ? parsedDescriptionWidth
      : 0;
  useEffect(() => {
    setDescriptionWidthDraft(String(settings.descriptionWidth));
  }, [settings.descriptionWidth, view.version?.id]);
  const unitList = useMemo(
    () => unitsOf(settings, view.rows),
    [settings, view.rows],
  );

  const transfer = async (): Promise<void> => {
    // 確定していない回があるまま転記するときは、作り直しか新しい回か選ぶ
    // （確定を押し忘れて転記すると、今の回が上書きされるため）
    const open = versions.find((version) => version.confirmed === 0);
    let newRound = false;
    if (open !== undefined) {
      const choice = await pick(`${open.round}回目はまだ確定していません。`, [
        `${open.round}回目を作り直す`,
        "次の回として新しく作る",
      ]);
      if (choice === -1) return;
      newRound = choice === 1;
    }
    const next = await window.sekisan.transferBreakdown(project.id, newRound);
    const relayouted = {
      ...next,
      rows: relayoutBreakdownRows(next.rows, next.settings),
    };
    setView(relayouted);
    setLeftRows(relayouted.rows);
    setVersions(await window.sekisan.listBreakdownVersions(project.id));
    setMessage(
      relayouted.version === null
        ? "集計処理を先に実行してください。"
        : `${relayouted.version.round}回目として転記しました（${relayouted.rows.length}行）`,
    );
  };

  /**
   * 設定を保存して、いま見ている回（未確定）を作り直す。
   * 書式・名称の文字幅・摘要の置き換えは、保存した時点で画面に出る（転記のやり直しは不要）。
   */
  const saveSettings = async (
    patch: Partial<BreakdownSettingsRecord>,
  ): Promise<void> => {
    const saved = await window.sekisan.saveBreakdownSettings({
      ...settings,
      ...patch,
      projectId: project.id,
    });
    if (view.version && view.version.confirmed === 0) {
      const next = await window.sekisan.transferBreakdown(
        project.id,
        false,
        view.version?.grouping ?? "subject",
      );
      const relayouted = {
        ...next,
        rows: relayoutBreakdownRows(next.rows, next.settings),
      };
      setView(relayouted);
      setLeftRows(relayouted.rows);
      setMessage("設定を変えたので、この回を作り直しました。");
      return;
    }
    if (view.version) {
      if (
        saved.layout !== settings.layout ||
        saved.namePattern !== settings.namePattern ||
        saved.descriptionWidth !== settings.descriptionWidth
      ) {
        setView((current) => ({
          ...current,
          settings: saved,
          rows: relayoutBreakdownRows(current.rows, saved),
        }));
        setLeftRows((current) => relayoutBreakdownRows(current, saved));
        setRightRows((current) => relayoutBreakdownRows(current, saved));
        history.clear();
        setMessage(
          "確定した回は行の中身はそのままで、書式や摘要幅だけ変えて出します。",
        );
      } else {
        setView((current) => ({ ...current, settings: saved }));
        setMessage(
          "確定した回は作り直しません（新しく転記すると設定が効きます）。",
        );
      }
    } else {
      setView((current) => ({ ...current, settings: saved }));
    }
  };

  const applyDescriptionWidth = async (): Promise<void> => {
    const descriptionWidth = normalizedDescriptionWidth;
    if (
      descriptionWidth === settings.descriptionWidth ||
      savingDescriptionWidth
    )
      return;
    setSavingDescriptionWidth(true);
    try {
      await saveSettings({ descriptionWidth });
    } finally {
      setSavingDescriptionWidth(false);
    }
  };

  const confirmVersion = async (): Promise<void> => {
    if (!view.version) return;
    await window.sekisan.confirmBreakdownVersion(view.version.id);
    await reload(view.version.id);
    setMessage("この回を確定しました。次の転記は新しい回になります。");
  };

  /** この回（内訳書）を消す。集計書兼工事マスターと計算書はそのまま */
  const deleteVersion = async (): Promise<void> => {
    const target = view.version;
    if (!target) return;
    const ok = await ask(
      `${target.round}回目の内訳書を消します。よろしいですか。`,
    );
    if (!ok) return;
    await window.sekisan.deleteBreakdownVersion(target.id);
    setPanel("none");
    setCompareTarget(null);
    setRightRows([]);
    await reload();
    setMessage(`${target.round}回目の内訳書を消しました。`);
  };

  const saveSettingsAsDefault = async (): Promise<void> => {
    const ok = await ask(
      "今の内訳書の設定を基本設定にします。新しい物件で内訳書を初めて開いたときに、この設定を写します。今までの物件の設定は変わりません。よろしいですか？",
    );
    if (!ok) return;
    await window.sekisan.saveBreakdownSettingsAsDefault(project.id);
    setMessage(
      "この設定を基本にしました。新しい物件の内訳書は、この設定で始まります。",
    );
  };

  const exportFile = async (kind: BreakdownExportKind): Promise<void> => {
    if (!view.version) return;
    // 比較の掃き出しは画面のとおりに出すので、先に今の行位置を保存する
    if (kind === "excelCompare") await saveCompare(true);
    const result = await window.sekisan.exportBreakdown({
      projectId: project.id,
      versionId: view.version.id,
      kind,
      compareVersionId:
        kind === "excelCompare" && compareTarget !== null
          ? compareTarget
          : undefined,
    });
    setMessage(
      result.filePath === null
        ? "掃き出しを取り消しました。"
        : `掃き出しました：${result.filePath}`,
    );
  };

  const openCompare = async (versionId: number): Promise<void> => {
    const other = await window.sekisan.getBreakdown(project.id, versionId);
    setRightRows(relayoutBreakdownRows(other.rows, settings));
    setCompareTarget(versionId);
    setPanel("compare");
    history.clear();
    setMessage(
      `${other.version?.round ?? "-"}回目（${other.rows.length}行）と比べています`,
    );
  };

  /** 前の回（1つ前の提出）と見比べる */
  const comparePrevious = async (): Promise<void> => {
    const previous = versions.find(
      (version) => version.round === (view.version?.round ?? 0) - 1,
    );
    if (!previous) {
      setMessage("比べる前の回がありません（確定してから次の回を作ります）。");
      return;
    }
    await openCompare(previous.id);
  };

  const saveCompare = async (silent = false): Promise<void> => {
    if (view.version) {
      await window.sekisan.saveBreakdownRows({
        versionId: view.version.id,
        rows: leftRows,
      });
    }
    if (compareTarget !== null) {
      await window.sekisan.saveBreakdownRows({
        versionId: compareTarget,
        rows: rightRows,
      });
    }
    if (!silent) setMessage("比較の行位置を保存しました。");
  };

  const usedSubjects = useMemo(() => {
    const namesById = new Map<number | null, Set<string>>();
    const entries: [number | string, string][] = [];
    view.rows.forEach((row) => {
      if (row.rowKind !== "subject") return;
      // 部屋別・部位別のまとめの見出しは科目IDが無いので名前を目印にする
      const names = namesById.get(row.subjectId) ?? new Set<string>();
      if (names.has(row.subjectName)) return;
      names.add(row.subjectName);
      namesById.set(row.subjectId, names);
      entries.push([row.subjectId ?? row.subjectName, row.subjectName]);
    });
    const order = settings.subjectOrder;
    const orderIndex = (key: number | string): number =>
      typeof key === "number" ? order.indexOf(key) : Number.MAX_SAFE_INTEGER;
    return entries
      .map(([id, name], sequence) => ({ id, name, sequence }))
      .sort(
        (a, b) =>
          orderIndex(a.id) - orderIndex(b.id) || a.sequence - b.sequence,
      )
      .map(({ id, name }) => [id, name] as [number | string, string]);
  }, [settings.subjectOrder, view.rows]);

  // 全部の科目を出したまま、選んだ科目の見出しへ移動する
  // 入力は leftRows を直し、少し待つと自動で保存する（比較画面と同じ）
  const shownRows = leftRows;

  const showSubject = (subjectId: number | string | null): void => {
    setSelectedSubject(subjectId);
    const container =
      panel === "compare" ? compareScrollRef.current : bodyRef.current;
    if (subjectId === null) {
      container?.scrollTo({ top: 0 });
      return;
    }
    const heading = container?.querySelector(
      `tr.subject[data-subject="${subjectId}"]`,
    );
    if (heading instanceof HTMLElement && container)
      container.scrollTop +=
        heading.getBoundingClientRect().top -
        container.getBoundingClientRect().top;
  };

  const moveSubject = async (
    subjectId: number,
    step: number,
  ): Promise<void> => {
    const order = [...settings.subjectOrder];
    const index = order.indexOf(subjectId);
    if (index < 0) return;
    const nextOrder = moveRow(order, index, step);
    if (nextOrder[index] === subjectId) return;
    await saveSettings({ subjectOrder: nextOrder });
    // 確定した回は作り直さないので、科目のかたまりごと行を並べ替えて保存する
    if (view.version && view.version.confirmed !== 0) {
      const nextRows = reorderBySubjectOrder(
        relayoutBreakdownRows(view.rows, settings),
        nextOrder,
      );
      setView((current) => ({ ...current, rows: nextRows }));
      setLeftRows(nextRows);
      await window.sekisan.saveBreakdownRows({
        versionId: view.version.id,
        rows: nextRows,
      });
    }
  };

  // 選んだ科目を続けて動かす（↑↓ボタンの場所は動かない）
  const moveSelectedSubject = (step: number): void => {
    if (selectedSubject === null || typeof selectedSubject !== "number") return;
    void moveSubject(selectedSubject, step).then(() => {
      listRef.current
        ?.querySelector(`[data-subject-btn="${selectedSubject}"]`)
        ?.scrollIntoView({ block: "nearest" });
    });
  };

  const selectedSubjectName =
    usedSubjects.find(([id]) => id === selectedSubject)?.[1] ?? "";
  const selectedSubjectIndex =
    typeof selectedSubject !== "number"
      ? -1
      : settings.subjectOrder.indexOf(selectedSubject);

  // 比較画面では Ctrl+Z で戻る、Ctrl+Y（Ctrl+Shift+Z）で進む
  useEffect(() => {
    if (panel !== "compare") return;
    const onKey = (event: KeyboardEvent): void => {
      if (!event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        undoCompare();
      } else if (key === "y" || (key === "z" && event.shiftKey)) {
        event.preventDefault();
        redoCompare();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 直したら少し待って自動で保存する（開けた空行もそのまま残す）
  useEffect(() => {
    if (compareDirty === 0) return;
    const timer = window.setTimeout(() => {
      void saveCompare(true);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [compareDirty]);

  /** 前回と比べている最中か（このときエクセルは比較の形で掃き出す） */
  const comparing = panel === "compare" && compareTarget !== null;

  // 1明細＝1かたまり（書式④は上下2行で1つ）にしてから左右を突き合わせる
  const leftBlocks = useMemo(
    () => toCompareBlocks(leftRows, settings.layout),
    [leftRows, settings.layout],
  );
  const rightDisplayRows = useMemo(
    () => applyTextSettingsToRows(rightRows, settings),
    [rightRows, settings],
  );
  const rightBlocks = useMemo(
    () => toCompareBlocks(rightDisplayRows, settings.layout),
    [rightDisplayRows, settings.layout],
  );
  // 工種科目どうしで並びを合わせてから、明細どうしを突き合わせる
  const diffs = useMemo(
    () => compareBlocksBySubject(leftBlocks, rightBlocks),
    [leftBlocks, rightBlocks],
  );

  /** 科目の終わりに出す小計（行の直後の位置 → 合計金額）。金額が入った科目だけ */
  const subtotalAfter = useMemo(() => {
    const map = new Map<number, number>();
    let total = 0;
    let has = false;
    let inSubject = false;
    shownRows.forEach((row, index) => {
      if (row.rowKind === "subject") {
        if (inSubject && has) map.set(index - 1, total);
        total = 0;
        has = false;
        inSubject = true;
        return;
      }
      if (inSubject && amountOf(row) !== null) {
        total += amountOf(row) ?? 0;
        has = true;
      }
    });
    if (inSubject && has) map.set(shownRows.length - 1, total);
    return map;
  }, [shownRows]);

  /** 比較していない通常の内訳書で行の中身を書き換える */
  const updateMain = (
    index: number,
    patch: Partial<BreakdownRowRecord>,
  ): void => {
    const next = leftRows.map((row, at) =>
      at === index ? { ...row, ...patch } : row,
    );
    setLeftRows(next);
    setView((current) => ({ ...current, rows: next }));
    setCompareDirty((count) => count + 1);
  };

  /** 空行を1行入れる（押した行の上） */
  const insertBlank = (side: "left" | "right", index: number) =>
    editCompare(side, (rows) => {
      const next = [...rows];
      next.splice(index, 0, blankRow());
      return next;
    });

  /** その明細を消す（上下2行1明細のときは2行。もう片方の側はそのまま） */
  const removeRow = (side: "left" | "right", index: number, span: number) =>
    editCompare(side, (rows) =>
      rows.filter((_row, at) => at < index || at >= index + span),
    );

  /** 取り消し線を付けた明細か（1明細＝1かたまりのどれか1行に付いていれば付けた扱い） */
  const isStruck = (block: CompareBlock<BreakdownRowRecord>): boolean =>
    block.lower.struck === 1 || block.upper?.struck === 1;

  /** その明細に取り消し線を付ける／消す（付けた明細は無いものとして比較の色づけに出る） */
  const toggleStruck = (
    side: "left" | "right",
    block: CompareBlock<BreakdownRowRecord>,
  ) =>
    editCompare(side, (rows) => {
      const struck = isStruck(block) ? 0 : 1;
      return rows.map((row, at) =>
        at >= block.start && at < block.start + block.span
          ? { ...row, struck }
          : row,
      );
    });

  /** 明細を1つ動かす（上下2行1明細のときは2行1組で、隣の明細をまたいで動かす） */
  const moveRows = (
    side: "left" | "right",
    step: number,
    block: CompareBlock<BreakdownRowRecord>,
  ) => {
    const blocks = side === "left" ? leftBlocks : rightBlocks;
    const at = blocks.findIndex((one) => one.start === block.start);
    const neighbor = blocks[at + step];
    if (at < 0 || neighbor === undefined) return;
    editCompare(side, (rows) => {
      const next = [...rows];
      const moved = next.splice(block.start, block.span);
      // 上へ＝隣の明細の頭、下へ＝隣の明細の後ろ（自分の分だけ前へ詰まっている）
      const to =
        step < 0 ? neighbor.start : neighbor.start + neighbor.span - block.span;
      next.splice(to, 0, ...moved);
      return next;
    });
  };

  /** その行の中身を書き換える（文字入力・貼り付け） */
  const updateRow = (
    side: "left" | "right",
    index: number,
    patch: Partial<BreakdownRowRecord>,
  ) =>
    editCompare(side, (rows) =>
      rows.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    );

  /** コピーした明細をここへ貼り付ける（この明細と入れ替える） */
  const pasteRow = (side: "left" | "right", index: number, span: number) => {
    if (copied === null) return;
    const source = copied;
    editCompare(side, (rows) => {
      const next = [...rows];
      next.splice(index, span, ...source.map((row) => ({ ...row, id: null })));
      return next;
    });
  };

  /** 行の操作ボタン（1明細＝1かたまりに1組だけ） */
  const opsCell = (
    side: "left" | "right",
    block: CompareBlock<BreakdownRowRecord> | null,
  ): JSX.Element => {
    if (block === null) return <td className="ops" />;
    const index = block.start;
    const span = block.span;
    return (
      <td className="ops">
        <div className="ops-grid">
          <button
            type="button"
            title="ここに空きを1行入れる"
            onClick={() => insertBlank(side, index)}
          >
            ＋
          </button>
          <button
            type="button"
            title="この明細を消す"
            onClick={() => removeRow(side, index, span)}
          >
            －
          </button>
          <button
            type="button"
            title="この明細をコピーする"
            onClick={() => {
              const rows = side === "left" ? leftRows : rightRows;
              const picked = rows.slice(index, index + span);
              if (picked.length > 0)
                setCopied(picked.map((row) => ({ ...row })));
            }}
          >
            ⧉
          </button>
          <button
            type="button"
            title="1つ上へ"
            onClick={() => moveRows(side, -1, block)}
          >
            ↑
          </button>
          <button
            type="button"
            title="1つ下へ"
            onClick={() => moveRows(side, 1, block)}
          >
            ↓
          </button>
          <button
            type="button"
            title="コピーした明細をここへ貼り付ける"
            disabled={copied === null}
            onClick={() => pasteRow(side, index, span)}
          >
            📋
          </button>
          <button
            type="button"
            title="この明細に取り消し線を付けます（無いものとして色づけに出ます。もう一度押すと戻ります）"
            className={isStruck(block) ? "struck-on" : ""}
            disabled={block.heading || block.lower.rowKind === "blank"}
            onClick={() => toggleStruck(side, block)}
          >
            <s>消</s>
          </button>
        </div>
      </td>
    );
  };

  /**
   * 比較画面の明細セル（1明細＝1かたまり）。左（新しい回）だけ違うところに色を付ける。
   * 書式④（2段2行）では上の行（note）が上段・下の行（detail）が下段になる。
   */
  const compareCells = (
    side: "left" | "right",
    block: CompareBlock<BreakdownRowRecord> | null,
    changedHalves: BreakdownHalfField[],
    onlySide: boolean,
  ): JSX.Element[] => {
    const mark = (field: BreakdownHalfField): string => {
      if (side === "right") return "";
      if (onlySide) return "only";
      return changedHalves.includes(field) ? "changed" : "";
    };
    /** 上段・下段の行につける色（片方にしか無い行はかたまり全体につけるのでここでは付けない） */
    const partMark = (field: BreakdownHalfField): string =>
      side === "right" || onlySide
        ? ""
        : changedHalves.includes(field)
          ? "changed"
          : "";
    /** 片方にしか無い行の色（かたまり全体につける） */
    const tdOnly = side === "right" ? "" : onlySide ? "only" : "";
    if (block === null) {
      return ["n", "d", "q", "u", "p", "a", "r"].map((key) => (
        <td key={key} className={side === "left" ? "only" : ""} />
      ));
    }
    const upperIndex = block.start;
    const lowerIndex = block.start + block.span - 1;
    const pairRow = block.span === 2;
    const twoStageText = twoStage(settings.layout);
    const lower = block.lower;
    /** 取り消し線を付けた明細は行全体に線を引く（色づけでは無いものとして扱う） */
    const struckClass = isStruck(block) ? " struck" : "";
    /** 上段の文字（2段2行では上の行の下段欄に入っている） */
    const upperText = (field: "name" | "description" | "remarks"): string => {
      if (block.upper === null)
        return field === "name"
          ? lower.nameUpper
          : field === "description"
            ? lower.descriptionUpper
            : lower.remarksUpper;
      return field === "name"
        ? block.upper.nameLower
        : field === "description"
          ? block.upper.descriptionLower
          : block.upper.remarksLower;
    };
    const setUpper = (
      field: "name" | "description" | "remarks",
      value: string,
    ): void => {
      if (pairRow) {
        updateRow(
          side,
          upperIndex,
          field === "name"
            ? { nameLower: value }
            : field === "description"
              ? { descriptionLower: value }
              : { remarksLower: value },
        );
        return;
      }
      updateRow(
        side,
        upperIndex,
        field === "name"
          ? { nameUpper: value }
          : field === "description"
            ? { descriptionUpper: value }
            : { remarksUpper: value },
      );
    };
    const setLower = (patch: Partial<BreakdownRowRecord>): void =>
      updateRow(side, lowerIndex, patch);
    /** 上段・下段の文字欄。2段の書式では上下2つ、そうでなければ下段だけ */
    const textCell = (
      key: string,
      part: "name" | "description" | "remarks",
      lowerValue: string,
      onLower: (value: string) => void,
    ): JSX.Element => (
      <td
        key={key}
        className={`${twoStageText ? tdOnly : mark(`${part}Lower`)}${struckClass}`}
      >
        {twoStageText && (
          <div className={`upper ${partMark(`${part}Upper`)}`}>
            <TextInput
              value={upperText(part)}
              onCommit={(value) => setUpper(part, value)}
            />
          </div>
        )}
        <div
          className={
            twoStageText ? `lower ${partMark(`${part}Lower`)}` : undefined
          }
        >
          <TextInput value={lowerValue} onCommit={onLower} />
        </div>
      </td>
    );
    if (block.heading) {
      // 工種科目・タイトルの見出しは文字だけ出す（高さは1明細分そろえる）。
      // 色が付くときは行の全部（数量・単位・単価・金額の欄も）同じ色にする
      // 色が付かない見出し行は薄い灰色の地にする（色が付くときはその色）
      const headClass = `${mark("nameLower") || "head"}${struckClass}`;
      return [
        <td key="n" className={headClass}>
          {twoStageText
            ? subjectLines(headingTextOf(lower))
            : headingTextOf(lower)}
        </td>,
        <td key="d" className={headClass} />,
        <td key="q" className={`qty ${headClass}`} />,
        <td key="u" className={`unit ${headClass}`} />,
        <td key="p" className={`qty ${headClass}`} />,
        <td key="a" className={`qty ${headClass}`} />,
        <td key="r" className={headClass} />,
      ];
    }
    const numberCell = (
      key: string,
      value: number | null,
      onCommit: (value: number | null) => void,
    ): JSX.Element => (
      <td key={key} className={`qty ${tdOnly}${struckClass}`}>
        {twoStageText && <div className="upper" />}
        <div className={twoStageText ? "lower" : ""}>
          <NumberInput value={value} onCommit={onCommit} />
        </div>
      </td>
    );
    return [
      textCell("n", "name", lower.nameLower, (value) =>
        setLower({ nameLower: value }),
      ),
      textCell("d", "description", lower.descriptionLower, (value) =>
        setLower({ descriptionLower: value }),
      ),
      <td key="q" className={`qty ${mark("quantity")}${struckClass}`}>
        {twoStageText && <div className="upper" />}
        <div className={twoStageText ? "lower" : ""}>
          <NumberInput
            value={lower.quantity}
            onCommit={(value) => setLower({ quantity: value })}
          />
        </div>
      </td>,
      <td key="u" className={`unit ${mark("unit")}${struckClass}`}>
        {twoStageText && <div className="upper" />}
        <div className={twoStageText ? "lower" : ""}>
          <TextInput
            value={lower.unit}
            onCommit={(value) => setLower({ unit: value })}
          />
        </div>
      </td>,
      numberCell("p", lower.unitPrice, (value) =>
        setLower({ unitPrice: value }),
      ),
      numberCell("a", amountOf(lower), (value) => setLower({ amount: value })),
      textCell("r", "remarks", lower.remarksLower, (value) =>
        setLower({ remarksLower: value }),
      ),
    ];
  };

  return (
    <div className="estimate-page aggregate-page breakdown-page">
      <div className="toolbar">
        <button type="button" onClick={onBack}>
          ← 工事管理画面へ
        </button>
        <h2>内訳書</h2>
        <span className="project">
          {project.managementNo} {project.name}
        </span>
        <button type="button" onClick={() => void transfer()}>
          ⇩ 集計書から転記
        </button>
        <select
          value={view.version?.id ?? ""}
          onChange={(e) => void reload(Number(e.target.value))}
        >
          {versions.map((version) => (
            <option key={version.id} value={version.id}>
              {version.round}回目{groupingLabel(version.grouping)}
              {version.confirmed === 1 ? "（確定）" : ""} {version.createdAt}
            </option>
          ))}
          {versions.length === 0 && <option value="">未作成</option>}
        </select>
        <button
          type="button"
          onClick={() => void confirmVersion()}
          disabled={!view.version || view.version.confirmed === 1}
        >
          ✓ この回を確定
        </button>
        <button
          type="button"
          onClick={() => void deleteVersion()}
          disabled={!view.version}
          title="この回の内訳書だけを消します（集計書・計算書はそのまま）"
        >
          🗑 この回を削除
        </button>
        <button type="button" onClick={() => void exportFile("bcs")}>
          BCS.CSV
        </button>
        <button
          type="button"
          onClick={() =>
            void exportFile(comparing ? "excelCompare" : "excelAll")
          }
          title={
            comparing
              ? "比べた形のまま（左：新しい回／右：比べる元）で掃き出します"
              : undefined
          }
        >
          {comparing ? "Excel（比較）" : "Excel（1シート）"}
        </button>
        <button type="button" onClick={() => void exportFile("excelBySubject")}>
          Excel（科目別）
        </button>
        <label className="description-width-control">
          摘要の文字数
          <input
            type="number"
            min={0}
            value={descriptionWidthDraft}
            onChange={(e) => setDescriptionWidthDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void applyDescriptionWidth();
              }
            }}
          />
          <span title="全角2・半角1。0で分けない">
            （全角2・半角1。0で分けない）
          </span>
          <button
            type="button"
            onClick={() => void applyDescriptionWidth()}
            disabled={
              savingDescriptionWidth ||
              normalizedDescriptionWidth === settings.descriptionWidth
            }
          >
            変換
          </button>
        </label>
        <button
          type="button"
          onClick={() => setPanel(panel === "settings" ? "none" : "settings")}
        >
          ⚙ 設定
        </button>
        <button
          type="button"
          onClick={() => void comparePrevious()}
          disabled={(view.version?.round ?? 0) < 2}
        >
          ⇔ 前回と比較
        </button>
        <select
          value={panel === "compare" ? (compareTarget ?? "") : ""}
          onChange={(e) => {
            if (e.target.value === "") {
              setCompareTarget(null);
              setPanel("none");
              return;
            }
            void openCompare(Number(e.target.value));
          }}
        >
          <option value="">比較しない</option>
          {versions
            .filter((version) => version.id !== view.version?.id)
            .map((version) => (
              <option key={version.id} value={version.id}>
                {version.round}回目{groupingLabel(version.grouping)}と比較
              </option>
            ))}
        </select>
        <span className="message">{message}</span>
      </div>

      {panel === "settings" && (
        <div className="breakdown-settings">
          <button
            type="button"
            title="今の設定を基本設定にします。新しい物件で内訳書を初めて開いたときにこの設定で始まります"
            onClick={() => void saveSettingsAsDefault()}
          >
            この設定を基本にする
          </button>
          <label>
            書式
            <select
              value={settings.layout}
              onChange={(e) =>
                void saveSettings({ layout: Number(e.target.value) })
              }
            >
              <option value={BREAKDOWN_LAYOUT.twoLine}>①2段1行</option>
              <option value={BREAKDOWN_LAYOUT.oneLine}>②1段</option>
              <option value={BREAKDOWN_LAYOUT.excel}>
                ③エクセル1行転記（2段2行）
              </option>
              <option value={BREAKDOWN_LAYOUT.twoRow}>
                ④2段2行（集計書のまま）
              </option>
            </select>
          </label>
          <label>
            名称欄
            <select
              value={settings.namePattern}
              onChange={(e) =>
                void saveSettings({ namePattern: Number(e.target.value) })
              }
            >
              <option value={NAME_PATTERN.asIs}>そのまま</option>
              <option value={NAME_PATTERN.withPart}>部位＋名称</option>
              <option value={NAME_PATTERN.withPartColon}>部位:名称</option>
              <option value={NAME_PATTERN.withPartFullColon}>部位：名称</option>
            </select>
          </label>
          <label>
            名称
            <select
              value={settings.nameWidth}
              onChange={(e) => void saveSettings({ nameWidth: e.target.value })}
            >
              <option value="raw">そのまま</option>
              <option value="half">半角</option>
              <option value="full">全角</option>
            </select>
          </label>
          <label>
            摘要
            <select
              value={settings.descriptionCharWidth}
              onChange={(e) =>
                void saveSettings({ descriptionCharWidth: e.target.value })
              }
            >
              <option value="raw">そのまま</option>
              <option value="half">半角</option>
              <option value="full">全角</option>
            </select>
          </label>
          <label>
            数量
            <input
              type="number"
              value={settings.roundThreshold1}
              onChange={(e) =>
                void saveSettings({ roundThreshold1: Number(e.target.value) })
              }
            />
            以上は
            <input
              type="number"
              value={settings.roundDecimals1}
              onChange={(e) =>
                void saveSettings({ roundDecimals1: Number(e.target.value) })
              }
            />
            桁、未満は
            <input
              type="number"
              value={settings.roundDecimals2}
              onChange={(e) =>
                void saveSettings({ roundDecimals2: Number(e.target.value) })
              }
            />
            桁（0になる場合は数字が出る桁まで）
          </label>
          <label>
            工事区分（BCS 2層目）
            <TextInput
              value={settings.workCategory}
              onCommit={(value) => void saveSettings({ workCategory: value })}
            />
          </label>
          <div className="replacements">
            <span>摘要の文字置き換え</span>
            {settings.replacements.map((rule, index) => (
              <span key={`${rule.from}-${index}`} className="rule">
                <TextInput
                  value={rule.from}
                  onCommit={(value) => {
                    const next = [...settings.replacements];
                    next[index] = { ...rule, from: value };
                    void saveSettings({ replacements: next });
                  }}
                />
                →
                <TextInput
                  value={rule.to}
                  onCommit={(value) => {
                    const next = [...settings.replacements];
                    next[index] = { ...rule, to: value };
                    void saveSettings({ replacements: next });
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    void saveSettings({
                      replacements: settings.replacements.filter(
                        (_, i) => i !== index,
                      ),
                    })
                  }
                >
                  ✕
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() =>
                void saveSettings({
                  replacements: [
                    ...settings.replacements,
                    { from: "", to: "" },
                  ],
                })
              }
            >
              ＋追加
            </button>
          </div>
          <div className="replacements">
            <label>
              <input
                type="checkbox"
                checked={settings.partTitlesOn}
                onChange={(e) =>
                  void saveSettings({ partTitlesOn: e.target.checked })
                }
              />
              基本部位のタイトル行を出す
            </label>
            <span>（部位番号が始まり以上・次の始まり未満の前に出す）</span>
            {settings.partTitles.map((rule, index) => (
              <span key={`${rule.from}-${index}`} className="rule">
                <input
                  type="number"
                  value={rule.from}
                  onChange={(e) => {
                    const next = [...settings.partTitles];
                    next[index] = { ...rule, from: Number(e.target.value) };
                    void saveSettings({ partTitles: next });
                  }}
                />
                〜 →
                <TextInput
                  value={rule.title}
                  onCommit={(value) => {
                    const next = [...settings.partTitles];
                    next[index] = { ...rule, title: value };
                    void saveSettings({ partTitles: next });
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    void saveSettings({
                      partTitles: settings.partTitles.filter(
                        (_, i) => i !== index,
                      ),
                    })
                  }
                >
                  ✕
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() =>
                void saveSettings({
                  partTitles: [...settings.partTitles, { from: 0, title: "" }],
                })
              }
            >
              ＋追加
            </button>
          </div>
          <label>
            エクセルの行数
            <input
              type="number"
              value={settings.detailsPerPage}
              disabled={settings.continuousPages}
              onChange={(e) =>
                void saveSettings({
                  detailsPerPage: pageCount(e.target.value, 17),
                })
              }
            />
            明細（1ページ目・タイトル行を含む）、2ページ目以降は
            <input
              type="number"
              value={settings.detailsPerPageLater}
              disabled={settings.continuousPages}
              onChange={(e) =>
                void saveSettings({
                  detailsPerPageLater: pageCount(e.target.value, 16),
                })
              }
            />
            明細
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.continuousPages}
              onChange={(e) =>
                void saveSettings({ continuousPages: e.target.checked })
              }
            />
            続けて出す（ページで区切らない）
          </label>
          <div className="units">
            <span>単位の変更（入れなければそのまま）</span>
            {unitList.length === 0 && <span>（転記すると自動で並びます）</span>}
            {unitList.map((unit) => (
              <span key={unit} className="rule">
                {unit} →
                <TextInput
                  value={
                    settings.unitReplacements.find((rule) => rule.from === unit)
                      ?.to ?? ""
                  }
                  onCommit={(value) => {
                    const rest = settings.unitReplacements.filter(
                      (rule) => rule.from !== unit,
                    );
                    void saveSettings({
                      unitReplacements:
                        value.trim() === ""
                          ? rest
                          : [...rest, { from: unit, to: value }],
                    });
                  }}
                />
              </span>
            ))}
          </div>
        </div>
      )}

      {panel === "compare" ? (
        <div className="breakdown-compare" ref={compareScrollRef}>
          <div className="compare-toolbar">
            <span>
              左：{view.version?.round ?? "-"}回目（新しい方）／右：
              {versions.find((v) => v.id === compareTarget)?.round ?? "-"}回目
            </span>
            <button type="button" onClick={() => void saveCompare()}>
              ⌷ 行位置を保存
            </button>
            <button
              type="button"
              onClick={() => void exportFile("excelCompare")}
              disabled={compareTarget === null}
              title="左（新しい回）と右（比べる元）を並べて掛け出します。違うところは黄色の地に赤字"
            >
              ⬇ Excel（比較）
            </button>
            <button
              type="button"
              onClick={undoCompare}
              disabled={!history.canUndo}
              title="行の挿入・移動を1つ戻す（Ctrl+Z）"
            >
              ↶ 戻る
            </button>
            <button
              type="button"
              onClick={redoCompare}
              disabled={!history.canRedo}
              title="戻した操作をやり直す（Ctrl+Y）"
            >
              ↷ 進む
            </button>
            <button
              type="button"
              onClick={() => void confirmVersion()}
              disabled={!view.version || view.version.confirmed === 1}
              title="見比べた回（左）を確定します"
            >
              ✓ この回を確定
            </button>
            <button
              type="button"
              onClick={() => void deleteVersion()}
              disabled={!view.version}
              title="見比べた回（左）の内訳書を消します"
            >
              🗑 この回を削除
            </button>
            <span className="note">
              左右それぞれ「＋（空き1行）」「－（消す）」「↑」「↓」で行を合わせ、「⧉」でコピーして「📋」で貼り付けます。「消̶」はその明細に取り消し線を付け、無いものとして色づけに出します。欄はそのまま直せ、少し待つと自動で保存します（空行も残ります）。
            </span>
          </div>
          <div className="compare-body">
            <div className="subject-list">
              <button
                type="button"
                className={selectedSubject === null ? "selected" : ""}
                onClick={() => showSubject(null)}
              >
                すべて
              </button>
              {usedSubjects.map(([subjectId, name]) => (
                <div
                  key={subjectListKey(subjectId, name)}
                  className="subject-row"
                >
                  <button
                    type="button"
                    className={selectedSubject === subjectId ? "selected" : ""}
                    title="この科目の見出しへ移動します"
                    onClick={() => showSubject(subjectId)}
                  >
                    {name}
                  </button>
                </div>
              ))}
              <div className="hint">選んだ科目の見出しへ移動します</div>
            </div>
            <table
              className={`parts compare${twoStage(settings.layout) ? " two-stage" : ""}`}
              ref={tableRef}
              onKeyDown={navKeyDown}
            >
              <thead>
                <tr>
                  {["left", "right"].map((side) =>
                    COMPARE_COLUMNS.map((column) => (
                      <th
                        key={`${side}-${column.label}`}
                        className={column.className}
                        style={{ width: `${column.width}px` }}
                      >
                        {column.label}
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {diffs.map((diff) => {
                  // 左右それぞれ1明細（かたまり）ずつ並べる。行の高さは全部そろう
                  const left =
                    diff.leftIndex === null ? null : leftBlocks[diff.leftIndex];
                  const right =
                    diff.rightIndex === null
                      ? null
                      : rightBlocks[diff.rightIndex];
                  // 科目の見出しの行は科目一覧から飛んで来られるよう印を付ける
                  const subjectId =
                    (left?.lower.rowKind === "subject"
                      ? left.lower.subjectId
                      : right?.lower.rowKind === "subject"
                        ? right.lower.subjectId
                        : null) ?? null;
                  return (
                    <tr
                      key={diff.index}
                      className={`${twoStage(settings.layout) ? "two-line" : ""}${subjectId === null ? "" : " subject"}`}
                      data-subject={subjectId === null ? undefined : subjectId}
                    >
                      {opsCell("left", left)}
                      {compareCells(
                        "left",
                        left,
                        diff.changedHalves,
                        diff.onlyLeft,
                      )}
                      {opsCell("right", right)}
                      {compareCells(
                        "right",
                        right,
                        diff.changedHalves,
                        diff.onlyRight,
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="breakdown-body" ref={bodyRef}>
          <div className="subject-list" ref={listRef}>
            <div className="subject-move">
              {selectedSubject === null ? (
                <span className="hint">動かす科目を下から選んでください</span>
              ) : (
                <>
                  <span className="name" title="選んでいる科目">
                    {selectedSubjectName}
                  </span>
                  <button
                    type="button"
                    disabled={selectedSubjectIndex <= 0}
                    title="上へ1つ（続けて押すと続けて動きます）"
                    onClick={() => moveSelectedSubject(-1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={
                      selectedSubjectIndex < 0 ||
                      selectedSubjectIndex >= settings.subjectOrder.length - 1
                    }
                    title="下へ1つ（続けて押すと続けて動きます）"
                    onClick={() => moveSelectedSubject(1)}
                  >
                    ↓
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              className={selectedSubject === null ? "selected" : ""}
              onClick={() => showSubject(null)}
            >
              すべて
            </button>
            {usedSubjects.map(([subjectId, name]) => (
              <div
                key={subjectListKey(subjectId, name)}
                className="subject-row"
                data-subject-btn={subjectId ?? "none"}
              >
                <button
                  type="button"
                  className={[
                    selectedSubject === subjectId ? "selected" : "",
                    typeof subjectId === "number" &&
                    view.version?.newSubjects.includes(subjectId)
                      ? "new"
                      : "",
                  ]
                    .join(" ")
                    .trim()}
                  title={
                    typeof subjectId === "number" &&
                    view.version?.newSubjects.includes(subjectId)
                      ? "この回で初めて出てきた科目"
                      : undefined
                  }
                  onClick={() => showSubject(subjectId)}
                >
                  {name}
                </button>
                {typeof subjectId === "number" && (
                  <span className="order">
                    <button
                      type="button"
                      onClick={() => void moveSubject(subjectId, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => void moveSubject(subjectId, 1)}
                    >
                      ↓
                    </button>
                  </span>
                )}
              </div>
            ))}
            <div className="hint">
              並びは提出先の指定に合わせて↑↓で変更します（{subjects.length}
              科目のうち集計で使った科目だけ並びます）
            </div>
          </div>

          <table
            className={`parts breakdown${twoStage(settings.layout) ? " two-stage" : ""}`}
            ref={tableRef1}
            onKeyDown={navKeyDown}
          >
            <thead>
              <tr>
                <th className="mark" data-noexport>
                  印
                </th>
                <th>名称</th>
                <th>摘要</th>
                <th className="qty">数量</th>
                <th className="unit">単位</th>
                <th className="qty">単価</th>
                <th className="qty">金額</th>
                <th>備考</th>
              </tr>
            </thead>
            <tbody>
              {shownRows.map((row, index) => (
                <Fragment key={`r-${index}`}>
                  {row.rowKind === "subject" || row.rowKind === "title" ? (
                    <tr
                      className="subject"
                      data-subject={
                        row.rowKind === "subject"
                          ? (row.subjectId ?? row.subjectName)
                          : undefined
                      }
                    >
                      <td className="mark" data-noexport>
                        {(() => {
                          const mark =
                            row.rowKind === "subject"
                              ? `${row.subjectId ?? ""}`
                              : "";
                          // 番号も科目名と同じ下段に出す
                          return twoStage(settings.layout)
                            ? subjectLines(mark)
                            : mark;
                        })()}
                      </td>
                      <td>
                        {twoStage(settings.layout)
                          ? subjectLines(headingText(row))
                          : headingText(row)}
                      </td>
                      <td />
                      <td />
                      <td />
                      <td />
                      <td />
                      <td />
                    </tr>
                  ) : settings.layout === BREAKDOWN_LAYOUT.oneLine ||
                    settings.layout === BREAKDOWN_LAYOUT.twoRow ||
                    settings.layout === BREAKDOWN_LAYOUT.excel ? (
                    <tr
                      className={`${pairClass(shownRows, index, settings.layout)}${row.struck === 1 ? " struck" : ""}`}
                    >
                      <td className="mark" data-noexport />
                      <td>
                        <TextInput
                          value={row.nameLower}
                          onCommit={(value) =>
                            updateMain(index, { nameLower: value })
                          }
                        />
                      </td>
                      <td
                        className={
                          row.wrap === "upper" || row.wrap === "lower"
                            ? "wrapped"
                            : undefined
                        }
                      >
                        <TextInput
                          value={row.descriptionLower}
                          onCommit={(value) =>
                            updateMain(index, { descriptionLower: value })
                          }
                        />
                      </td>
                      <td className="qty">
                        <NumberInput
                          value={row.quantity}
                          onCommit={(value) =>
                            updateMain(index, { quantity: value })
                          }
                        />
                      </td>
                      <td className="unit">
                        <TextInput
                          value={row.unit}
                          onCommit={(value) =>
                            updateMain(index, { unit: value })
                          }
                        />
                      </td>
                      <td className="qty">
                        <NumberInput
                          value={row.unitPrice}
                          onCommit={(value) =>
                            updateMain(index, { unitPrice: value })
                          }
                        />
                      </td>
                      <td className="qty">
                        <NumberInput
                          value={amountOf(row)}
                          onCommit={(value) =>
                            updateMain(index, { amount: value })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          value={row.remarksLower}
                          onCommit={(value) =>
                            updateMain(index, { remarksLower: value })
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    <tr
                      className={`two-line${row.struck === 1 ? " struck" : ""}`}
                    >
                      <td className="mark" data-noexport />
                      <td>
                        <div className="upper">
                          <TextInput
                            value={row.nameUpper}
                            onCommit={(value) =>
                              updateMain(index, { nameUpper: value })
                            }
                          />
                        </div>
                        <div className="lower">
                          <TextInput
                            value={row.nameLower}
                            onCommit={(value) =>
                              updateMain(index, { nameLower: value })
                            }
                          />
                        </div>
                      </td>
                      <td>
                        <div
                          className={`upper${row.wrapUpper === "upper" || row.wrapUpper === "lower" ? " wrapped" : ""}`}
                        >
                          <TextInput
                            value={row.descriptionUpper}
                            onCommit={(value) =>
                              updateMain(index, { descriptionUpper: value })
                            }
                          />
                        </div>
                        <div
                          className={`lower${row.wrap === "upper" || row.wrap === "lower" ? " wrapped" : ""}`}
                        >
                          <TextInput
                            value={row.descriptionLower}
                            onCommit={(value) =>
                              updateMain(index, { descriptionLower: value })
                            }
                          />
                        </div>
                      </td>
                      <td className="qty">
                        <div className="upper" />
                        <div className="lower">
                          <NumberInput
                            value={row.quantity}
                            onCommit={(value) =>
                              updateMain(index, { quantity: value })
                            }
                          />
                        </div>
                      </td>
                      <td className="unit">
                        <div className="upper" />
                        <div className="lower">
                          <TextInput
                            value={row.unit}
                            onCommit={(value) =>
                              updateMain(index, { unit: value })
                            }
                          />
                        </div>
                      </td>
                      <td className="qty">
                        <div className="upper" />
                        <div className="lower">
                          <NumberInput
                            value={row.unitPrice}
                            onCommit={(value) =>
                              updateMain(index, { unitPrice: value })
                            }
                          />
                        </div>
                      </td>
                      <td className="qty">
                        <div className="upper" />
                        <div className="lower">
                          <NumberInput
                            value={amountOf(row)}
                            onCommit={(value) =>
                              updateMain(index, { amount: value })
                            }
                          />
                        </div>
                      </td>
                      <td>
                        <div className="upper">
                          <TextInput
                            value={row.remarksUpper}
                            onCommit={(value) =>
                              updateMain(index, { remarksUpper: value })
                            }
                          />
                        </div>
                        <div className="lower">
                          <TextInput
                            value={row.remarksLower}
                            onCommit={(value) =>
                              updateMain(index, { remarksLower: value })
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  )}
                  {subtotalAfter.has(index) &&
                    (twoRowPairs(settings.layout) ? (
                      <>
                        {/* 2段2行の書式：小計も明細と同じく2行で1つの行にする */}
                        <tr className="subtotal detail-upper">
                          <td className="mark" data-noexport />
                          <td />
                          <td />
                          <td className="qty" />
                          <td className="unit" />
                          <td className="qty" />
                          <td className="qty" />
                          <td />
                        </tr>
                        <tr className="subtotal detail-lower">
                          <td className="mark" data-noexport />
                          <td>小計</td>
                          <td />
                          <td className="qty" />
                          <td className="unit" />
                          <td className="qty" />
                          <td className="qty">{subtotalAfter.get(index)}</td>
                          <td />
                        </tr>
                      </>
                    ) : (
                      <tr
                        className={`subtotal${twoStage(settings.layout) ? " two-line" : ""}`}
                      >
                        <td className="mark" data-noexport />
                        <td>
                          {twoStage(settings.layout)
                            ? subjectLines("小計")
                            : "小計"}
                        </td>
                        <td />
                        <td className="qty" />
                        <td className="unit" />
                        <td className="qty" />
                        <td className="qty">
                          {twoStage(settings.layout)
                            ? subjectLines(String(subtotalAfter.get(index)))
                            : subtotalAfter.get(index)}
                        </td>
                        <td />
                      </tr>
                    ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** 比較表の列（左右で同じ並び）。幅はドラッグで変えられる初期値 */
const COMPARE_COLUMNS: {
  label: string;
  className: string;
  width: number;
}[] = [
  { label: "操作", className: "ops", width: 78 },
  { label: "名称", className: "", width: 170 },
  { label: "摘要", className: "", width: 150 },
  { label: "数量", className: "qty", width: 60 },
  { label: "単位", className: "unit", width: 40 },
  { label: "単価", className: "qty", width: 60 },
  { label: "金額", className: "qty", width: 70 },
  { label: "備考", className: "", width: 90 },
];

/**
 * 書式④（2段2行）で、1明細の上段と下段の間に罫線を出さないための印。
 * 集計書兼工事マスターと同じ見た目にする。
 */
function pairClass(
  rows: BreakdownRowRecord[],
  index: number,
  layout: number,
): string {
  if (!twoRowPairs(layout)) return "";
  const row = rows[index];
  if (row.rowKind === "note" && rows[index + 1]?.rowKind === "detail")
    return "detail-upper";
  if (row.rowKind === "detail" && rows[index - 1]?.rowKind === "note")
    return "detail-lower";
  return "";
}

/** 1明細を上下2行1組で出す書式か（④と、画面表示が同じ③） */
function twoRowPairs(layout: number): boolean {
  return (
    layout === BREAKDOWN_LAYOUT.twoRow || layout === BREAKDOWN_LAYOUT.excel
  );
}

/** 2段（1明細を2行分で見せる）の書式か */
function twoStage(layout: number): boolean {
  return layout === BREAKDOWN_LAYOUT.twoLine || twoRowPairs(layout);
}

/** 見出し行（工種科目・部位Ⅰのタイトル）の文字 */
function headingText(row: BreakdownRowRecord): string {
  return row.rowKind === "subject" ? row.subjectName : row.nameLower;
}

/** 2段の書式で、工種科目の見出しを2行分の高さにし、名前は下の行に出す */
function subjectLines(name: string): JSX.Element {
  return (
    <>
      <div className="upper" />
      <div className="lower">{name}</div>
    </>
  );
}
