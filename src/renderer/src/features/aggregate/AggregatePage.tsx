import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { KeyboardEvent } from "react";
import type {
  AggregateDetail,
  AggregateItem,
  AggregateItemEdit,
  AggregateRun,
  AggregateView,
  Detail,
  MasterOptions,
  NewSetDetailInput,
  ProjectSummary,
  Subject,
} from "@shared/types";
import {
  aggregateQuantityText,
  checkQuantityUnit,
} from "../../../../core/aggregate/aggregate";
import { displayQuantity } from "../../../../core/room/calcSheet";
import { toHalfWidthName } from "../../../../core/text/halfWidth";
import {
  isValidDetailNumberInput,
  parseDetailNumber,
} from "@shared/detailNumber";
import { resolveMasterName } from "@shared/masters";
import { ask } from "../common/askDialog";
import PickInput, { type PickEntry } from "../../components/PickInput";
import { DETAIL_PICK_COLUMNS } from "../estimate/detailPickColumns";
import { assemblyBandColor } from "../estimate/bannerColors";
import { useColumnWidths } from "../../hooks/useColumnWidths";
import { focusCell } from "../grid/focusCell";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";
import { useUndoRedo } from "../../hooks/useUndoRedo";
import { sourceLabelOf } from "./aggregateRows";
import { resolvePartNumberInput } from "../estimate/partNumberInput";
import {
  chooseAddDetail,
  findProjectDetailForPick,
  type AddDetailFormState,
  type PickedAddDetail,
} from "./addDetailChoice";
import {
  aggregateRangeTsv,
  buildAggregateGrid,
  initialEdit,
  itemsInGridRange,
  type AggregateGridLine,
  type AggregateGridRange,
} from "./aggregateGrid";
import { toggleBulkCheck } from "./bulkChecks";
import "../estimate/EstimatePartsPage.css";
import "./AggregatePage.css";

interface Props {
  project: ProjectSummary;
  onBack: () => void;
  /** 数量根拠の1件から、その拾いを書いた計算書（出所）を開く */
  onOpenSource?: (detail: AggregateDetail) => void;
}

const COLUMNS = [
  "科目ID",
  "科目名称",
  "材種区分",
  "部位番号",
  "明細番号",
  "部位名／名称",
  "摘要",
  "数量",
  "単位",
  "備考",
  "積算用表示",
] as const;

const COLUMN_WIDTHS = [54, 120, 78, 60, 60, 190, 190, 80, 46, 120, 90];

const EMPTY_ADD_SET_DETAIL_FORM: AddDetailFormState = {
  subjectId: null,
  detailNumber: "",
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
  coefficient: "1",
};

const EDGE_SPACE = /^\s|\s$/;

/** 前後に空白（全角・半角）がある欄は目印を付ける。見た目が同じでも別の明細になるため */
function spaceMark(text: string): { className?: string; title?: string } {
  return EDGE_SPACE.test(text)
    ? { className: "edge-space", title: "前後に空白があります" }
    : {};
}

/**
 * 積算用表示を持たない入力（転記入力表・部位別雑・金物入力表・家具・設備入力表・耐火被覆の管理表）から来た明細か。
 * これらは積算用表示がいつも空なので、集計書からは直せない。
 */
function lacksEstimateDisplay(detail: AggregateDetail): boolean {
  if (detail.sourceKind === "transfer") return true;
  if (detail.sourceKind === "misc") return true;
  if (detail.sourceKind === "furniture") return true;
  return (
    detail.sourceKind === "fireproof" && detail.traceId.split(":").length === 2
  );
}

/** 番号欄の入力（空欄は未入力） */
function toNumber(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

/** 明細の前に入れる見出し（科目・部位Ⅰ・部位Ⅱ） */
function buildLines(
  items: AggregateItem[],
  subjects: Subject[],
): AggregateGridLine[] {
  const lines: AggregateGridLine[] = [];
  let subjectId: number | null | undefined;
  let part1: string | undefined;
  let part2: string | undefined;
  let unused: boolean | undefined;
  items.forEach((item) => {
    if (subjectId !== item.subjectId) {
      subjectId = item.subjectId;
      part1 = undefined;
      part2 = undefined;
      unused = undefined;
      const subject = subjects.find((row) => row.id === item.subjectId);
      lines.push({
        kind: "heading",
        heading: {
          kind: "subject",
          subjectId: item.subjectId,
          text: subject ? subject.name : "",
        },
      });
    }
    // 不要明細は工種科目の最後にまとめる（内訳書へは飛ばさない）
    if (unused !== item.unused && item.unused) {
      unused = item.unused;
      part1 = undefined;
      part2 = undefined;
      lines.push({
        kind: "heading",
        heading: { kind: "part1", subjectId: null, text: "【不要明細】" },
      });
    }
    if (part1 !== item.part1) {
      part1 = item.part1;
      part2 = undefined;
      if (item.part1 !== "")
        lines.push({
          kind: "heading",
          heading: {
            kind: "part1",
            subjectId: null,
            text: `（${item.part1}）`,
          },
        });
    }
    if (part2 !== item.part2) {
      part2 = item.part2;
      if (item.part2 !== "")
        lines.push({
          kind: "heading",
          heading: {
            kind: "part2",
            subjectId: null,
            text: `＜${item.part2}＞`,
          },
        });
    }
    lines.push({ kind: "item", item });
  });
  return lines;
}

function gridCellFromTarget(
  target: EventTarget | null,
): AggregateGridRange["anchor"] | null {
  if (!(target instanceof Element)) return null;
  const cell = target.closest<HTMLElement>("td[data-grow][data-gcol]");
  if (!cell) return null;
  const row = Number(cell.dataset.grow);
  const col = Number(cell.dataset.gcol);
  return Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null;
}

function gridCellIntersectsRange(
  range: AggregateGridRange | null,
  row: number,
  col: number,
  rowSpan = 1,
  colSpan = 1,
): boolean {
  if (!range) return false;
  const firstRow = Math.min(range.anchor.row, range.end.row);
  const lastRow = Math.max(range.anchor.row, range.end.row);
  const firstCol = Math.min(range.anchor.col, range.end.col);
  const lastCol = Math.max(range.anchor.col, range.end.col);
  return (
    row <= lastRow &&
    row + rowSpan - 1 >= firstRow &&
    col <= lastCol &&
    col + colSpan - 1 >= firstCol
  );
}

/**
 * 集計書兼工事マスター。
 * 計算書（部屋別・軸組・汎用）と転記入力表から集計した明細を、科目→部位Ⅰ→部位Ⅱの順に並べる。
 * 行をクリックすると数量根拠（部屋別の内訳）を表示する。
 */
export default function AggregatePage({
  project,
  onBack,
  onOpenSource,
}: Props): JSX.Element {
  const [view, setView] = useState<AggregateView>({
    run: null,
    items: [],
    details: [],
  });
  const [runs, setRuns] = useState<AggregateRun[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [units, setUnits] = useState<MasterOptions["units"]>([]);
  const [materialCategories, setMaterialCategories] = useState<
    MasterOptions["materialCategories"]
  >([]);
  const [pickupParts, setPickupParts] = useState<MasterOptions["pickupParts"]>(
    [],
  );
  const [addDetailPickerOpen, setAddDetailPickerOpen] = useState(false);
  const [addDetailForm, setAddDetailForm] = useState(EMPTY_ADD_SET_DETAIL_FORM);
  const [addDetailMasterOpen, setAddDetailMasterOpen] = useState(false);
  const [addDetailMasterSubjectId, setAddDetailMasterSubjectId] = useState<
    number | null
  >(null);
  const [addDetailMasterSubjectNumber, setAddDetailMasterSubjectNumber] =
    useState("");
  const [addDetailMasterDetails, setAddDetailMasterDetails] = useState<{
    forSubject: number | null;
    items: Detail[];
  }>({ forSubject: null, items: [] });
  const [addDetailMasterSelectedIndex, setAddDetailMasterSelectedIndex] =
    useState<number | null>(null);
  const addDetailFormRef = useRef(addDetailForm);
  const updateAddDetailForm = useCallback(
    (patch: Partial<AddDetailFormState>) => {
      const next = { ...addDetailFormRef.current, ...patch };
      addDetailFormRef.current = next;
      setAddDetailForm(next);
    },
    [],
  );
  const [partNumberInput, setPartNumberInput] = useState("");
  const [numberOptions, setNumberOptions] = useState<{
    for: number | null;
    items: Detail[];
  }>({ for: null, items: [] });
  const pickedAddDetailRef = useRef<PickedAddDetail | null>(null);
  const detailLookupPromiseRef = useRef<Promise<void> | null>(null);
  const addDetailMasterPickRequestRef = useRef(0);
  const [addingDetail, setAddingDetail] = useState(false);
  const [checking, setChecking] = useState(true);
  const [selected, setSelected] = useState<AggregateItem | null>(null);
  const [edits, setEdits] = useState<Record<string, AggregateItemEdit>>({});
  const history = useUndoRedo<Record<string, AggregateItemEdit>>();
  const editsRef = useRef(edits);
  const lastEditKeyRef = useRef<string | null>(null);
  const [cellRange, setCellRange] = useState<AggregateGridRange | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const checkAnchorRef = useRef<string | null>(null);
  const cellDragAnchorRef =
    useRef<AggregateGridRange["anchor"] | null>(null);
  const lastCellRef = useRef<AggregateGridRange["anchor"] | null>(null);
  const [bulkSubjectOpen, setBulkSubjectOpen] = useState(false);
  const [bulkSubjectId, setBulkSubjectId] = useState<number | "">("");
  const [message, setMessage] = useState("");
  /** 手入力行の付け直しモード（次にクリックした明細が新しい付き先） */
  const [moving, setMoving] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const basisRef = useRef<HTMLElement>(null);
  /** 数量根拠を出す高さ（選んだ明細の行に合わせる） */
  const [basisTop, setBasisTop] = useState(0);
  const replaceEdits = useCallback(
    (next: Record<string, AggregateItemEdit>) => {
      editsRef.current = next;
      setEdits(next);
    },
    [],
  );
  useEffect(() => {
    history.clear();
    lastEditKeyRef.current = null;
    setCellRange(null);
    cellDragAnchorRef.current = null;
    lastCellRef.current = null;
  }, [history.clear, view]);
  const { widths, startResize } = useColumnWidths(
    "aggregate-columns-v2",
    COLUMN_WIDTHS,
  );

  const { markSaved } = useSaveOnLeave(edits, () => saveEdits(true));

  const reload = useCallback(
    async (runId?: number) => {
      setCheckedKeys(new Set());
      checkAnchorRef.current = null;
      setView(await window.sekisan.getAggregate(project.id, runId));
      setRuns(await window.sekisan.listAggregateRuns(project.id));
      replaceEdits({});
      setRawNums({});
      markSaved({});
    },
    [markSaved, project.id, replaceEdits],
  );

  useEffect(() => {
    void (async () => {
      setSubjects(await window.sekisan.listSubjects(project.id));
      const options = await window.sekisan.getMasterOptions(project.id);
      setUnits(options.units);
      setMaterialCategories(options.materialCategories);
      setPickupParts(options.pickupParts);
      await reload();
    })();
  }, [project.id, reload]);

  const loadNumberOptions = useCallback(
    async (subjectId: number | null): Promise<void> => {
      setNumberOptions({ for: subjectId, items: [] });
      if (subjectId === null) return;
      const projectDetails = await window.sekisan.listDetails(
        subjectId,
        project.id,
      );
      const basicDetails = await window.sekisan.listDetails(subjectId, null);
      const projectNumbers = new Set(
        projectDetails.map((detail) => detail.detailNumber),
      );
      setNumberOptions((current) =>
        current.for === subjectId
          ? {
              for: subjectId,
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

  useEffect(() => {
    if (!addDetailPickerOpen || !addDetailMasterOpen) return;
    const subjectId = addDetailMasterSubjectId;
    let active = true;
    setAddDetailMasterDetails({ forSubject: subjectId, items: [] });
    setAddDetailMasterSelectedIndex(null);
    if (subjectId !== null) {
      void window.sekisan
        .listProjectDetailsInUse(subjectId, project.id)
        .then((items) => {
          if (active)
            setAddDetailMasterDetails({ forSubject: subjectId, items });
        })
        .catch((error: unknown) => {
          if (!active) return;
          setMessage(
            error instanceof Error
              ? error.message
              : "工事マスターを読み込めませんでした",
          );
        });
    }
    return () => {
      active = false;
    };
  }, [
    addDetailMasterSubjectId,
    addDetailMasterOpen,
    addDetailPickerOpen,
    project.id,
  ]);

  const run = useCallback(async () => {
    const result = await window.sekisan.runAggregation(project.id);
    setView(result);
    setRuns(await window.sekisan.listAggregateRuns(project.id));
    replaceEdits({});
    setRawNums({});
    markSaved({});
    setMessage(`集計しました（明細 ${result.items.length} 件）`);
  }, [markSaved, project.id, replaceEdits]);

  /** 集計書の欄を直す（保存を押すまでは画面の中だけ） */
  const editItem = useCallback(
    (item: AggregateItem, patch: Partial<AggregateItemEdit>) => {
      const key = `${item.masterKey}|${Object.keys(patch).sort().join(",")}`;
      const current = editsRef.current;
      if (lastEditKeyRef.current !== key) history.push({ ...current });
      lastEditKeyRef.current = key;
      replaceEdits({
        ...current,
        [item.masterKey]: {
          ...(current[item.masterKey] ?? initialEdit(item)),
          ...patch,
        },
      });
    },
    [history.push, replaceEdits],
  );

  /**
   * 数字欄の打ち途中の文字。「30.」と打ったとき直ぐに30へ整うと
   * 小数点が消えて続きが打てないので、欄を離れるまで打ったままを見せる
   */
  const [rawNums, setRawNums] = useState<Record<string, string>>({});
  const undoEdits = useCallback(() => {
    const previous = history.undo(editsRef.current);
    lastEditKeyRef.current = null;
    if (previous !== null) {
      replaceEdits(previous);
      setRawNums({});
    }
  }, [history.undo, replaceEdits]);
  const redoEdits = useCallback(() => {
    const next = history.redo(editsRef.current);
    lastEditKeyRef.current = null;
    if (next !== null) {
      replaceEdits(next);
      setRawNums({});
    }
  }, [history.redo, replaceEdits]);
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setCellRange(null);
        cellDragAnchorRef.current = null;
        return;
      }
      if (!event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        undoEdits();
      } else if (key === "y" || (key === "z" && event.shiftKey)) {
        event.preventDefault();
        redoEdits();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [redoEdits, undoEdits]);
  const onCellMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLTableElement>) => {
      if (event.button !== 0) return;
      if (
        event.target instanceof Element &&
        event.target.closest(".bulk-check")
      ) {
        cellDragAnchorRef.current = null;
        window.getSelection()?.removeAllRanges();
        return;
      }
      const cell = gridCellFromTarget(event.target);
      if (!cell) return;
      const anchor =
        event.shiftKey
          ? (cellRange?.anchor ?? lastCellRef.current ?? cell)
          : cell;
      if (!event.shiftKey) lastCellRef.current = cell;
      cellDragAnchorRef.current = anchor;
      setCellRange(
        anchor.row === cell.row && anchor.col === cell.col
          ? null
          : { anchor, end: cell },
      );
    },
    [cellRange],
  );
  const onCellMouseOver = useCallback(
    (event: ReactMouseEvent<HTMLTableElement>) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".bulk-check")
      ) {
        window.getSelection()?.removeAllRanges();
        return;
      }
      const anchor = cellDragAnchorRef.current;
      if (!anchor || event.buttons !== 1) return;
      const cell = gridCellFromTarget(event.target);
      if (!cell || (anchor.row === cell.row && anchor.col === cell.col)) return;
      setCellRange({ anchor, end: cell });
      window.getSelection()?.removeAllRanges();
    },
    [],
  );
  const onCellMouseUp = useCallback(
    (event: ReactMouseEvent<HTMLTableElement>) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".bulk-check")
      )
        window.getSelection()?.removeAllRanges();
      cellDragAnchorRef.current = null;
    },
    [],
  );

  const numKey = (item: AggregateItem, field: string): string =>
    `${item.masterKey}\u0000${field}`;

  const numText = (
    item: AggregateItem,
    field: string,
    parsed: number | null,
  ): string =>
    rawNums[numKey(item, field)] ??
    (parsed === null ? "" : String(parsed));

  const numEvents = (
    item: AggregateItem,
    field: string,
    apply: (text: string) => void,
  ): {
    onChange: (event: ChangeEvent<HTMLInputElement>) => void;
    onBlur: () => void;
  } => ({
    onChange: (event) => {
      const text = event.target.value;
      setRawNums((map) => ({ ...map, [numKey(item, field)]: text }));
      apply(text);
    },
    onBlur: () =>
      setRawNums((map) => {
        const key = numKey(item, field);
        if (!(key in map)) return map;
        const next = { ...map };
        delete next[key];
        return next;
      }),
  });

  /** 直した内容を計算書・工事の明細マスターへ書き戻し、集計をかけ直す */
  const saveEdits = useCallback(
    async (quiet = false) => {
      const list = Object.values(edits);
      if (view.run === null || list.length === 0) return;
      const result = await window.sekisan.saveAggregateEdits({
        projectId: project.id,
        runId: view.run.id,
        edits: list,
      });
      setView(result);
      setRuns(await window.sekisan.listAggregateRuns(project.id));
      replaceEdits({});
      setRawNums({});
      markSaved({});
      setSelected(null);
      setCheckedKeys(new Set());
      checkAnchorRef.current = null;
      if (quiet) return;
      setMessage(
        `${list.length}件を直して計算書・明細マスターへ反映し、集計し直しました`,
      );
    },
    [edits, markSaved, project.id, replaceEdits, view.run],
  );

  /** 選んだ明細の上下に、手入力の明細行を挿入する（集計をかけ直しても残る） */
  const insertManual = useCallback(
    async (before: boolean) => {
      if (selected === null || view.run === null) return;
      const result = await window.sekisan.insertAggregateManualItem({
        projectId: project.id,
        runId: view.run.id,
        afterMasterKey: selected.masterKey,
        before,
      });
      setView(result);
      setRuns(await window.sekisan.listAggregateRuns(project.id));
      setMessage(
        `選んだ明細の${before ? "上" : "下"}に明細行を挿入しました（集計をかけ直しても残ります。摘要・名称・数量などを直接入れられます）`,
      );
    },
    [project.id, selected, view.run],
  );

  const openAddDetailPicker = useCallback(() => {
    if (selected === null) return;
    const subjectId =
      selected.subjectId !== null &&
      subjects.some((subject) => subject.id === selected.subjectId)
        ? selected.subjectId
        : null;
    const form = { ...EMPTY_ADD_SET_DETAIL_FORM, subjectId };
    addDetailFormRef.current = form;
    setAddDetailForm(form);
    setAddDetailMasterOpen(false);
    setAddDetailMasterSubjectId(subjectId);
    setAddDetailMasterSubjectNumber(
      subjectId === null ? "" : String(subjectId),
    );
    setAddDetailMasterDetails({ forSubject: subjectId, items: [] });
    setAddDetailMasterSelectedIndex(null);
    addDetailMasterPickRequestRef.current += 1;
    setPartNumberInput("");
    setNumberOptions({ for: null, items: [] });
    pickedAddDetailRef.current = null;
    setAddDetailPickerOpen(true);
  }, [selected, subjects]);

  const openAddDetailMasterPicker = useCallback(() => {
    const subjectId = addDetailFormRef.current.subjectId;
    addDetailMasterPickRequestRef.current += 1;
    setAddDetailMasterSubjectId(subjectId);
    setAddDetailMasterSubjectNumber(
      subjectId === null ? "" : String(subjectId),
    );
    setAddDetailMasterDetails({ forSubject: subjectId, items: [] });
    setAddDetailMasterSelectedIndex(null);
    setAddDetailMasterOpen(true);
  }, []);

  const applyDetailNumber = useCallback(
    async (text: string) => {
      const value = text.trim();
      if (value === "") {
        updateAddDetailForm({ detailNumber: "" });
        pickedAddDetailRef.current = null;
        return;
      }
      const number = Number.parseFloat(value);
      if (Number.isNaN(number)) {
        setMessage("明細IDは数字で入れてください");
        return;
      }
      const startingForm = addDetailFormRef.current;
      updateAddDetailForm({ detailNumber: value });
      const targetSubjects =
        startingForm.subjectId === null
          ? subjects.map((subject) => subject.id)
          : [startingForm.subjectId];
      let found: Detail | undefined;
      for (const subjectId of targetSubjects) {
        for (const scope of [project.id, null]) {
          const list = await window.sekisan.listDetails(subjectId, scope);
          const hits = list.filter(
            (item) =>
              item.detailNumber !== null &&
              Math.abs(item.detailNumber - number) < 0.005,
          );
          if (hits.length === 0) continue;
          const part = startingForm.partName.trim();
          found =
            (part === ""
              ? undefined
              : hits.find((item) => item.partName.trim() === part)) ?? hits[0];
          break;
        }
        if (found) break;
      }
      const current = addDetailFormRef.current;
      if (
        current.subjectId !== startingForm.subjectId ||
        current.detailNumber.trim() !== value
      )
        return;
      if (!found) {
        pickedAddDetailRef.current = null;
        setMessage(
          `明細ID ${value} の明細が見つかりません（手で打つと新しく登録します）`,
        );
        return;
      }
      const keepPart =
        current.partNumber !== null || current.partName.trim() !== "";
      const partNumber = keepPart
        ? current.partNumber
        : (found.partNumber ?? null);
      const partName = keepPart ? current.partName : found.partName;
      const estimateDisplay =
        found.estimateDisplay.trim() === ""
          ? toHalfWidthName(found.name.trim())
          : found.estimateDisplay;
      const nextForm: AddDetailFormState = {
        ...current,
        subjectId: found.subjectId,
        detailNumber: found.detailNumber?.toFixed(2) ?? "",
        materialCategory: found.materialCategory || current.materialCategory,
        partNumber,
        partName,
        name: found.name,
        descriptionUpper: found.descriptionUpper,
        descriptionLower: found.descriptionLower,
        unit: found.unit || current.unit,
        remarksUpper: found.remarksUpper,
        remarksLower: found.remarksLower,
        estimateDisplay,
      };
      addDetailFormRef.current = nextForm;
      setAddDetailForm(nextForm);
      setPartNumberInput(partNumber === null ? "" : String(partNumber));
      pickedAddDetailRef.current = { detail: found, snapshot: nextForm };
      setMessage(`${found.name} を呼び出しました`);
    },
    [project.id, subjects, updateAddDetailForm],
  );

  const applyMasterPick = useCallback(
    async (picked: Detail) => {
      const requestId = ++addDetailMasterPickRequestRef.current;
      try {
        const projectDetails = await window.sekisan.listDetails(
          picked.subjectId,
          project.id,
        );
        if (requestId !== addDetailMasterPickRequestRef.current) return;
        const current = addDetailFormRef.current;
        const nextForm: AddDetailFormState = {
          ...current,
          subjectId: picked.subjectId,
          detailNumber: picked.detailNumber?.toFixed(2) ?? "",
          materialCategory: picked.materialCategory,
          partNumber: picked.partNumber ?? null,
          partName: picked.partName,
          name: picked.name,
          descriptionUpper: picked.descriptionUpper,
          descriptionLower: picked.descriptionLower,
          unit: picked.unit,
          remarksUpper: picked.remarksUpper,
          remarksLower: picked.remarksLower,
          estimateDisplay:
            picked.estimateDisplay.trim() === ""
              ? toHalfWidthName(picked.name.trim())
              : picked.estimateDisplay,
        };
        addDetailFormRef.current = nextForm;
        setAddDetailForm(nextForm);
        setPartNumberInput(
          nextForm.partNumber === null ? "" : String(nextForm.partNumber),
        );
        const detail = findProjectDetailForPick(
          picked,
          projectDetails,
          project.id,
        );
        pickedAddDetailRef.current =
          detail === null ? null : { detail, snapshot: nextForm };
        setAddDetailMasterOpen(false);
        setMessage(`${picked.name} を呼び出しました`);
      } catch (error) {
        if (requestId !== addDetailMasterPickRequestRef.current) return;
        setMessage(
          error instanceof Error
            ? error.message
            : "工事マスターを読み込めませんでした",
        );
      }
    },
    [project.id],
  );

  const submitAddDetailToSets = useCallback(async () => {
    const pendingLookup = detailLookupPromiseRef.current;
    if (pendingLookup !== null) {
      try {
        await pendingLookup;
      } catch {
        return;
      }
    }
    const form = addDetailFormRef.current;
    if (
      selected === null ||
      selected.manual ||
      selected.note ||
      view.run === null ||
      view.run.id !== runs[0]?.id ||
      Object.keys(edits).length > 0 ||
      addingDetail
    )
      return;
    const choice = chooseAddDetail(
      form,
      pickedAddDetailRef.current,
      project.id,
    );
    const name = form.name;
    let newDetail: NewSetDetailInput | undefined;
    if (choice.kind === "new") {
      if (name.trim() === "") {
        setMessage("名称を入れてください");
        return;
      }
      if (form.subjectId === null) {
        setMessage("工種科目を選んでください");
        return;
      }
      const detailNumberText = form.detailNumber.trim();
      if (!isValidDetailNumberInput(detailNumberText)) {
        setMessage("明細IDは整数部4桁、小数点以下2桁までで入力してください");
        return;
      }
      newDetail = {
        subjectId: form.subjectId,
        detailNumber: parseDetailNumber(detailNumberText),
        materialCategory: form.materialCategory,
        name,
        descriptionUpper: form.descriptionUpper,
        descriptionLower: form.descriptionLower,
        unit: form.unit,
        remarksUpper: form.remarksUpper,
        remarksLower: form.remarksLower,
        estimateDisplay: form.estimateDisplay,
      };
    }
    const coefficient = Number(form.coefficient);
    if (form.coefficient.trim() === "" || !Number.isFinite(coefficient)) {
      setMessage("掛け率を数字で入力してください");
      return;
    }
    setAddingDetail(true);
    try {
      const accepted = await ask(
        choice.kind === "existing"
          ? `「${selected.name}」を使っているセット（計算書と工事のセット明細マスター）の、その明細のすぐ下に「${name}」を足します。よろしいですか？`
          : `『${name}』をこの工事の明細マスターに登録し、『${selected.name}』を使っているセット（計算書と工事のセット明細マスター）の、その明細のすぐ下に足します。よろしいですか？`,
      );
      if (!accepted) return;
      const result = await window.sekisan.addDetailToSets({
        projectId: project.id,
        runId: view.run.id,
        masterKey: selected.masterKey,
        ...(choice.kind === "existing"
          ? { detailId: choice.detailId }
          : { newDetail: newDetail! }),
        partNumber: form.partNumber,
        partName: form.partName,
        coefficient,
      });
      setView(result.view);
      setRuns(await window.sekisan.listAggregateRuns(project.id));
      replaceEdits({});
      setRawNums({});
      markSaved({});
      setSelected(null);
      setCheckedKeys(new Set());
      checkAnchorRef.current = null;
      setAddDetailPickerOpen(false);
      const emptyForm = { ...EMPTY_ADD_SET_DETAIL_FORM };
      addDetailFormRef.current = emptyForm;
      setAddDetailForm(emptyForm);
      setPartNumberInput("");
      setNumberOptions({ for: null, items: [] });
      pickedAddDetailRef.current = null;
      const messagePrefix = result.registered
        ? `この工事の明細マスターに『${name}』を登録し、`
        : "";
      setMessage(
        `${messagePrefix}計算書のセット${result.sheetSets}件・セット明細マスター${result.assemblies}件に「${name}」を足しました（すでに入っていた${result.skipped}件は足していません）`,
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "セットに明細を足せませんでした",
      );
    } finally {
      setAddingDetail(false);
    }
  }, [
    addingDetail,
    detailLookupPromiseRef,
    edits,
    markSaved,
    project.id,
    replaceEdits,
    runs,
    selected,
    view.run,
  ]);

  /** 手で挿入した明細行の付け直し（次にクリックした明細へ付き替える） */
  const moveManual = useCallback(
    async (anchor: AggregateItem) => {
      if (selected === null || !selected.manual) return;
      if (anchor.masterKey === selected.masterKey) {
        setMoving(false);
        setMessage("付け直しをやめました");
        return;
      }
      const result = await window.sekisan.moveAggregateManualItem({
        projectId: project.id,
        masterKey: selected.masterKey,
        anchorMasterKey: anchor.masterKey,
      });
      setView(result);
      setRuns(await window.sekisan.listAggregateRuns(project.id));
      setMoving(false);
      setSelected(
        result.items.find((item) => item.masterKey === selected.masterKey) ??
          null,
      );
      setMessage(
        "明細行を付け直しました（選んだ明細の上付き・下付きはそのままです）",
      );
    },
    [project.id, selected],
  );

  /** 行クリック：付け直しモードなら付き替え、ふだんは選択 */
  const clickRow = useCallback(
    (item: AggregateItem) => {
      if (moving) {
        void moveManual(item);
        return;
      }
      setSelected(item);
    },
    [moveManual, moving],
  );

  /** 手で挿入した明細行を消す（手入力行を選んだときだけ押せる） */
  const deleteManual = useCallback(async () => {
    if (selected === null || !selected.manual) return;
    if (
      !window.confirm(
        "手で挿入した明細行を消します。元に戻せません。よいですか？",
      )
    )
      return;
    const result = await window.sekisan.deleteAggregateManualItem({
      projectId: project.id,
      masterKey: selected.masterKey,
    });
    setView(result);
    setRuns(await window.sekisan.listAggregateRuns(project.id));
    setSelected(null);
    setMessage("手で挿入した明細行を消しました");
  }, [project.id, selected]);

  /** 不要明細の印を付ける／外す（内訳書へ飛ばさなくなる） */
  const toggleUnused = useCallback(async () => {
    if (selected === null) return;
    const result = await window.sekisan.setDetailUnused({
      projectId: project.id,
      masterKey: selected.masterKey,
      unused: !selected.unused,
    });
    setView(result);
    setRuns(await window.sekisan.listAggregateRuns(project.id));
    setSelected(
      result.items.find((item) => item.masterKey === selected.masterKey) ??
        null,
    );
    setMessage(
      selected.unused
        ? "不要の印を外しました（内訳書へ飛びます）"
        : "不要明細にしました（工種科目の最後にまとめ、内訳書へは飛ばしません）",
    );
  }, [project.id, selected]);

  const viewingLatestRun = view.run !== null && view.run.id === runs[0]?.id;
  const hasUnsavedEdits = Object.keys(edits).length > 0;
  const addDetailTitle = hasUnsavedEdits
    ? "先に💾 修正を保存してください。選んだ明細を使っている全部のセット（計算書・工事のセット明細マスター）に、その明細のすぐ下へ別の明細を足します。数量はセットの累計×掛け率です"
    : "選んだ明細を使っている全部のセット（計算書・工事のセット明細マスター）に、その明細のすぐ下へ別の明細を足します。数量はセットの累計×掛け率です";
  const addDetailDisabled =
    selected === null ||
    selected.manual ||
    selected.note ||
    view.run === null ||
    !viewingLatestRun ||
    hasUnsavedEdits ||
    addingDetail;
  const addDetailMasterRows =
    addDetailMasterSubjectId !== null &&
    addDetailMasterDetails.forSubject === addDetailMasterSubjectId
      ? addDetailMasterDetails.items
      : [];

  const lines = useMemo(
    () => buildLines(view.items, subjects),
    [subjects, view.items],
  );
  const itemOrder = useMemo(
    () =>
      lines.flatMap((line) =>
        line.kind === "item" ? [line.item.masterKey] : [],
      ),
    [lines],
  );
  useEffect(() => {
    const present = new Set(itemOrder);
    if (checkAnchorRef.current !== null && !present.has(checkAnchorRef.current))
      checkAnchorRef.current = null;
    setCheckedKeys((current) => {
      const next = new Set([...current].filter((key) => present.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [itemOrder]);
  const bulkSubjectTargets = useMemo(() => {
    if (checkedKeys.size > 0)
      return lines.flatMap((line) =>
        line.kind === "item" && checkedKeys.has(line.item.masterKey)
          ? [line.item]
          : [],
      );
    return cellRange
      ? itemsInGridRange(lines, cellRange)
      : selected
        ? [selected]
        : [];
  }, [cellRange, checkedKeys, lines, selected]);
  const lineGridRows = useMemo(() => {
    let row = 0;
    return lines.map((line) => {
      const position =
        line.kind === "item"
          ? { upper: row, lower: row + 1 }
          : { upper: row, lower: null };
      row += line.kind === "item" ? 2 : 1;
      return position;
    });
  }, [lines]);
  const aggregateGrid = useMemo(
    () => buildAggregateGrid(lines, edits, subjects),
    [edits, lines, subjects],
  );
  const rangeBounds = useMemo(() => {
    if (!cellRange) return null;
    return {
      firstRow: Math.min(cellRange.anchor.row, cellRange.end.row),
      lastRow: Math.max(cellRange.anchor.row, cellRange.end.row),
      firstCol: Math.min(cellRange.anchor.col, cellRange.end.col),
      lastCol: Math.max(cellRange.anchor.col, cellRange.end.col),
    };
  }, [cellRange]);
  const rangeHeight = rangeBounds
    ? rangeBounds.lastRow - rangeBounds.firstRow + 1
    : 0;
  const rangeWidth = rangeBounds
    ? rangeBounds.lastCol - rangeBounds.firstCol + 1
    : 0;
  const canCopyRange = rangeHeight * rangeWidth > 1;
  const rangeCellClass = (
    row: number,
    col: number,
    rowSpan = 1,
    colSpan = 1,
    baseClass?: string,
  ): string | undefined => {
    const className = [
      baseClass,
      gridCellIntersectsRange(cellRange, row, col, rowSpan, colSpan)
        ? "in-range"
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    return className || undefined;
  };
  const copyRangeMessage = `${rangeHeight}行×${rangeWidth}列をコピーしました（エクセルに貼れます）`;
  const onTableCopy = useCallback(
    (event: ReactClipboardEvent<HTMLTableElement>) => {
      if (!cellRange || !canCopyRange) return;
      event.preventDefault();
      event.clipboardData.setData(
        "text/plain",
        aggregateRangeTsv(aggregateGrid, cellRange),
      );
      setMessage(copyRangeMessage);
    },
    [aggregateGrid, canCopyRange, cellRange, copyRangeMessage],
  );
  const copyRange = useCallback(async () => {
    if (!cellRange || !canCopyRange) return;
    try {
      await navigator.clipboard.writeText(
        aggregateRangeTsv(aggregateGrid, cellRange),
      );
      setMessage(copyRangeMessage);
    } catch {
      setMessage("範囲をコピーできませんでした");
    }
  }, [aggregateGrid, canCopyRange, cellRange, copyRangeMessage]);
  const changeBulkSubject = useCallback(() => {
    if (bulkSubjectTargets.length === 0) return;
    const subjectId = bulkSubjectId === "" ? null : bulkSubjectId;
    const current = editsRef.current;
    history.push({ ...current });
    lastEditKeyRef.current = null;
    const next = { ...current };
    for (const item of bulkSubjectTargets) {
      next[item.masterKey] = {
        ...(current[item.masterKey] ?? initialEdit(item)),
        subjectId,
      };
    }
    replaceEdits(next);
    setBulkSubjectOpen(false);
    setCheckedKeys(new Set());
    checkAnchorRef.current = null;
    const subjectName =
      subjects.find((row) => row.id === subjectId)?.name ?? "（科目なし）";
    setMessage(
      `${bulkSubjectTargets.length}件の科目を「${subjectName}」に変えました（💾 修正を保存で確定します）`,
    );
  }, [
    bulkSubjectId,
    bulkSubjectTargets,
    history.push,
    replaceEdits,
    subjects,
  ]);

  /** 単位マスターの呼び出し一覧（計算書の単位欄と同じ並び） */
  const unitEntries: PickEntry[] = useMemo(
    () =>
      units.map((unit) => ({
        value: unit.name,
        label: `${unit.id}　${unit.name}`,
      })),
    [units],
  );
  const subjectEntries: PickEntry[] = useMemo(
    () =>
      subjects.map((subject) => ({
        value: String(subject.id),
        label: subject.name,
      })),
    [subjects],
  );
  const materialEntries: PickEntry[] = useMemo(
    () =>
      materialCategories.map((item) => ({
        value: item.name,
        label: `${item.id}　${item.name}`,
      })),
    [materialCategories],
  );
  const pickupPartEntries: PickEntry[] = useMemo(
    () =>
      pickupParts.map((part) => ({
        value: String(part.id),
        label: `${part.id}　${part.name}`,
      })),
    [pickupParts],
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

  /** 選んだ明細の数量根拠（合算前の1件ずつ） */
  const basis = useMemo(
    () =>
      selected === null
        ? []
        : view.details.filter(
            (detail) => detail.masterKey === selected.masterKey,
          ),
    [selected, view.details],
  );

  /** 積算用表示を直せない明細（集計キー） */
  const fixedEstimateDisplay = useMemo(
    () =>
      new Set(
        view.details
          .filter(lacksEstimateDisplay)
          .map((detail) => detail.masterKey),
      ),
    [view.details],
  );

  /** 備考（下段）と積算用表示の左右移動を補う（上下は共通処理に任せる）。 */
  const onTableKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    const field = event.target;
    if (
      !(field instanceof HTMLInputElement) ||
      field.classList.contains("bulk-check")
    )
      return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const all =
      field.value.length > 0 && start === 0 && end === field.value.length;
    const atStart =
      start === null || end === null ? true : all || (start === 0 && end === 0);
    const atEnd =
      start === null || end === null
        ? true
        : all || (start === field.value.length && start === end);

    if (field.dataset.estimateDisplay !== undefined) {
      if (event.key === "ArrowLeft" && atStart) {
        const target = field
          .closest("tbody")
          ?.querySelector<HTMLInputElement>("input[data-remarks-lower]");
        if (!target) return;
        event.preventDefault();
        focusCell(target);
        target.select();
      }
      return;
    }
    if (
      field.dataset.remarksLower !== undefined &&
      event.key === "ArrowRight" &&
      atEnd
    ) {
      const target = field
        .closest("tbody")
        ?.querySelector<HTMLInputElement>("input[data-estimate-display]");
      if (!target) return;
      event.preventDefault();
      focusCell(target);
      target.select();
    }
  }, []);

  /** 左端の科目ボタン（計上された工種科目だけを出す） */
  const usedSubjects = useMemo(() => {
    const ids: number[] = [];
    view.items.forEach((item) => {
      if (item.subjectId !== null && !ids.includes(item.subjectId))
        ids.push(item.subjectId);
    });
    return ids.map((id) => ({
      id,
      name: subjects.find((row) => row.id === id)?.name ?? "",
    }));
  }, [subjects, view.items]);

  /** 科目ボタンを押すと、その科目の先頭明細まで表を送る */
  const jumpToSubject = useCallback((subjectId: number) => {
    const body = bodyRef.current;
    if (!body) return;
    const target = body.querySelector<HTMLElement>(
      `[data-subject-head="${subjectId}"]`,
    );
    if (!target) return;
    body.scrollTop +=
      target.getBoundingClientRect().top - body.getBoundingClientRect().top;
  }, []);

  const errorCount = useMemo(
    () =>
      view.items.filter(
        (item) => checkQuantityUnit(item.quantity, item.unit) !== "",
      ).length,
    [view.items],
  );

  /**
   * 数量根拠は選んだ明細の右隣に出す。
   * 画面から外れないよう、表を送ったときは見えている範囲に寄せる。
   */
  const placeBasis = useCallback(() => {
    const body = bodyRef.current;
    const panel = basisRef.current;
    if (!body || !panel) return;
    if (selected === null) {
      setBasisTop(0);
      return;
    }
    const row = body.querySelector<HTMLElement>(
      `[data-master-key="${CSS.escape(selected.masterKey)}"]`,
    );
    if (!row) return;
    const rowTop =
      row.getBoundingClientRect().top -
      body.getBoundingClientRect().top +
      body.scrollTop;
    const lowest = Math.max(
      body.scrollTop,
      body.scrollTop + body.clientHeight - panel.offsetHeight - 8,
    );
    setBasisTop(Math.max(body.scrollTop, Math.min(rowTop, lowest)));
  }, [selected]);

  useEffect(() => {
    placeBasis();
    const body = bodyRef.current;
    if (!body) return;
    body.addEventListener("scroll", placeBasis);
    return () => body.removeEventListener("scroll", placeBasis);
  }, [basis, placeBasis]);

  return (
    <div className="estimate-page aggregate-page">
      <div className="toolbar">
        <button type="button" onClick={onBack}>
          ← 工事管理画面へ
        </button>
        <h2>集計書兼工事マスター</h2>
        <span className="project">
          {project.managementNo} {project.name}
        </span>
        <button type="button" onClick={() => void run()}>
          🧮 集計実行
        </button>
        <button
          type="button"
          title="この画面を開いたまま、内訳書を別の窓で開きます（内訳書を見ながらこちらを直すときに使います）"
          onClick={() =>
            void window.sekisan.openProjectWindow(project.id, "statement")
          }
        >
          📑 内訳書を開く
        </button>
        <button
          type="button"
          disabled={Object.keys(edits).length === 0}
          onClick={() => void saveEdits()}
          title="直した内容を元の計算書と工事の明細マスターへ書き戻し、集計をかけ直します"
        >
          💾 修正を保存（{Object.keys(edits).length}件）
        </button>
        <button
          type="button"
          disabled={!history.canUndo}
          title="保存する前の直しを1つ戻します（Ctrl+Z）"
          onClick={undoEdits}
        >
          ↶ 戻る
        </button>
        <button
          type="button"
          disabled={!history.canRedo}
          title="戻した直しをやり直します（Ctrl+Y）"
          onClick={redoEdits}
        >
          ↷ 進む
        </button>
        <button
          type="button"
          disabled={!canCopyRange}
          onClick={() => void copyRange()}
        >
          ⧉ 範囲をコピー
        </button>
        <button
          type="button"
          disabled={bulkSubjectTargets.length === 0}
          title="✔を付けた明細（✔が無いときは範囲で選んだ明細）の科目をまとめて変えます。保存するまでは ↶ 戻る で戻せます"
          onClick={() => {
            setBulkSubjectId(selected?.subjectId ?? "");
            setBulkSubjectOpen(true);
          }}
        >
          🔀 科目をまとめて変える
        </button>
        {bulkSubjectOpen && bulkSubjectTargets.length > 0 && (
          <span className="aggregate-bulk-subject">
            <select
              aria-label="変更後の科目"
              value={bulkSubjectId}
              onChange={(event) =>
                setBulkSubjectId(
                  event.target.value === "" ? "" : Number(event.target.value),
                )
              }
            >
              <option value="">（科目なし）</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.id} {subject.name}
                </option>
              ))}
            </select>
            <button type="button" onClick={changeBulkSubject}>
              変える
            </button>
            <button
              type="button"
              onClick={() => setBulkSubjectOpen(false)}
            >
              やめる
            </button>
          </span>
        )}
        <button
          type="button"
          disabled={addDetailDisabled}
          onClick={openAddDetailPicker}
          title={addDetailTitle}
        >
          ＋ セットに明細を足す
        </button>
        <button
          type="button"
          disabled={selected === null}
          onClick={() => void toggleUnused()}
          title="不要になった明細に印を付けます。印を付けた明細は工種科目の最後にまとめ、内訳書へは飛ばしません（計算書はそのまま残ります）"
        >
          {selected?.unused ? "↩ 不要を外す" : "🚫 不要明細にする"}
        </button>
        <button
          type="button"
          disabled={selected === null || view.run === null}
          onClick={() => void insertManual(false)}
          title="選んだ明細の下に新しい明細行を挿入します。計算書を持たない手入力の行なので、集計をかけ直しても消えずに残ります（摘要・名称・数量などを直接入れ、修正を保存で登録します）"
        >
          ＋ 下に明細行を挿入
        </button>
        <button
          type="button"
          disabled={selected === null || view.run === null}
          onClick={() => void insertManual(true)}
          title="選んだ明細の上に新しい明細行を挿入します。同じ明細が並ぶ場面で、その前に＜共通仕様＞のような説明行を付けたいときに使います"
        >
          ＋ 上に明細行を挿入
        </button>
        <button
          type="button"
          className={moving ? "on" : ""}
          disabled={selected?.manual !== true}
          onClick={() => {
            if (moving) {
              setMoving(false);
              setMessage("付け直しをやめました");
              return;
            }
            setMoving(true);
            setMessage(
              "付け直す先の明細をクリックしてください（同じ行を押すとやめます）",
            );
          }}
          title="選んだ手入力行を別の明細の上下に付け直します。明細の順番が変わったときに、説明行を付け替えるのに使います（上付き・下付きはそのまま）"
        >
          ⇅ 行を付け直す
        </button>
        <button
          type="button"
          disabled={selected?.manual !== true}
          onClick={() => void deleteManual()}
          title="手で挿入した明細行を消します（緑色の「手」印が付いた行を選んだときだけ押せます）"
        >
          🗑 手入力行を消す
        </button>
        <button
          type="button"
          className={checking ? "on" : ""}
          onClick={() => setChecking(!checking)}
        >
          🎨 数量・単位チェック（{errorCount}件）
        </button>
        <select
          value={view.run?.id ?? ""}
          onChange={(e) => void reload(Number(e.target.value))}
        >
          {runs.map((item) => (
            <option key={item.id} value={item.id}>
              {item.createdAt} の集計
            </option>
          ))}
          {runs.length === 0 && <option value="">未集計</option>}
        </select>
        <span className="message">{message}</span>
      </div>

      {addDetailPickerOpen && (
        <div className="aggregate-add-detail-window">
          <div className="section-bar">
            <span>セットに明細を足す</span>
            <button
              type="button"
              onClick={() => {
                addDetailMasterPickRequestRef.current += 1;
                setAddDetailMasterOpen(false);
                setAddDetailPickerOpen(false);
              }}
              disabled={addingDetail}
            >
              ✕ 閉じる
            </button>
          </div>
          <div className="aggregate-add-detail-layout">
            {addDetailMasterOpen && (
              <div className="aggregate-add-detail-master">
                <div className="aggregate-add-detail-master-controls">
                  <div className="aggregate-add-detail-master-subject">
                    <span>工種科目</span>
                    <input
                      className="num"
                      aria-label="工種科目番号"
                      value={addDetailMasterSubjectNumber}
                      title="工種科目の番号を入れると、その科目の明細を出します"
                      onChange={(event) => {
                        addDetailMasterPickRequestRef.current += 1;
                        const text = event.target.value;
                        setAddDetailMasterSubjectNumber(text);
                        const found = subjects.find(
                          (subject) => String(subject.id) === text.trim(),
                        );
                        setAddDetailMasterSubjectId(found?.id ?? null);
                      }}
                    />
                    <select
                      aria-label="工種科目"
                      value={
                        addDetailMasterSubjectId === null
                          ? ""
                          : String(addDetailMasterSubjectId)
                      }
                      title="一覧から選び直せます"
                      onChange={(event) => {
                        addDetailMasterPickRequestRef.current += 1;
                        const id = Number.parseInt(event.target.value, 10);
                        const subjectId = Number.isNaN(id) ? null : id;
                        setAddDetailMasterSubjectId(subjectId);
                        setAddDetailMasterSubjectNumber(
                          subjectId === null ? "" : String(subjectId),
                        );
                      }}
                    >
                      <option value="">（工種科目を選ぶ）</option>
                      {subjects.map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {subject.id}：{subject.name}
                        </option>
                      ))}
                    </select>
                    <span className="count">
                      {addDetailMasterRows.length}件
                    </span>
                  </div>
                  <button
                    type="button"
                    className="aggregate-add-detail-master-close"
                    onClick={() => {
                      addDetailMasterPickRequestRef.current += 1;
                      setAddDetailMasterOpen(false);
                    }}
                  >
                    ✕ 閉じる
                  </button>
                </div>
                <div className="aggregate-add-detail-master-scroll">
                  <table className="aggregate-add-detail-master-table">
                    <thead>
                      <tr>
                        <th>部位ID</th>
                        <th>番号</th>
                        <th>部位名／名称</th>
                        <th>摘要（上／下）</th>
                        <th>単位</th>
                        <th>備考（上／下）</th>
                      </tr>
                    </thead>
                    <tbody>
                      {addDetailMasterRows.map((detail, index) => {
                        const band = assemblyBandColor(detail.partNumber);
                        const isSelected =
                          addDetailMasterSelectedIndex === index;
                        return (
                          <tr
                            key={`${detail.id}-${index}`}
                            className={[
                              band ? "banded" : "",
                              isSelected ? "selected" : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            style={band ? { backgroundColor: band } : undefined}
                            aria-selected={isSelected}
                            tabIndex={0}
                            onFocus={() =>
                              setAddDetailMasterSelectedIndex(index)
                            }
                            onClick={(event) => {
                              setAddDetailMasterSelectedIndex(index);
                              event.currentTarget.focus();
                            }}
                            onDoubleClick={() => void applyMasterPick(detail)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void applyMasterPick(detail);
                              }
                            }}
                          >
                            <td>{detail.partNumber ?? ""}</td>
                            <td>{detail.detailNumber?.toFixed(2) ?? ""}</td>
                            <td>
                              <div className="upper">{detail.partName}</div>
                              <div className="lower">{detail.name}</div>
                            </td>
                            <td>
                              <div className="upper">
                                {detail.descriptionUpper}
                              </div>
                              <div className="lower">
                                {detail.descriptionLower}
                              </div>
                            </td>
                            <td>{detail.unit}</td>
                            <td>
                              <div className="upper">{detail.remarksUpper}</div>
                              <div className="lower">{detail.remarksLower}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="note">
                  選んでダブルクリック（またはEnter）で、上の欄に入れます。直してから［登録して足す］で足します。
                </p>
              </div>
            )}
            <div className="aggregate-add-detail-form">
              <div className="aggregate-add-detail-table-wrap">
                <table className="aggregate-add-detail-table">
                  <thead>
                    <tr>
                      <th>部位ID</th>
                      <th>区分</th>
                      <th>科目</th>
                      <th>明細ID</th>
                      <th>部位名／名称</th>
                      <th>摘要（上／下）</th>
                      <th>単位</th>
                      <th>備考（上／下）</th>
                      <th>仕上・下地摘要</th>
                      <th>掛け率</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="upper">
                      <td rowSpan={2}>
                        <PickInput
                          className="part-number"
                          entries={pickupPartEntries}
                          halfWidth
                          value={partNumberInput}
                          title="部位ID。登録済みの番号を入れると部位名を表示します"
                          onCommit={(text) => {
                            const part = resolvePartNumberInput(
                              pickupParts,
                              text,
                              "",
                            );
                            setPartNumberInput(
                              part.partNumber === null
                                ? ""
                                : String(part.partNumber),
                            );
                            updateAddDetailForm({
                              partNumber: part.partNumber,
                              partName: part.partName,
                            });
                          }}
                        />
                      </td>
                      <td rowSpan={2}>
                        <PickInput
                          entries={materialEntries}
                          halfWidth
                          value={addDetailForm.materialCategory}
                          title="区分。番号を入れると名称に変わります"
                          onCommit={(text) =>
                            updateAddDetailForm({
                              materialCategory: resolveMasterName(
                                materialCategories.map(({ id, name }) => ({
                                  id,
                                  name,
                                })),
                                text,
                              ),
                            })
                          }
                        />
                      </td>
                      <td rowSpan={2}>
                        <PickInput
                          className="subject"
                          entries={subjectEntries}
                          halfWidth
                          value={
                            addDetailForm.subjectId === null
                              ? ""
                              : String(addDetailForm.subjectId)
                          }
                          title={
                            subjects.find(
                              (subject) =>
                                subject.id === addDetailForm.subjectId,
                            )?.name ?? "工種科目のID"
                          }
                          onCommit={(text) => {
                            const parsed = Number.parseInt(text.trim(), 10);
                            const subjectId = Number.isNaN(parsed)
                              ? null
                              : parsed;
                            updateAddDetailForm({ subjectId });
                            void loadNumberOptions(subjectId);
                          }}
                        />
                      </td>
                      <td rowSpan={2}>
                        <PickInput
                          className="detail-number"
                          popupColumns={DETAIL_PICK_COLUMNS}
                          entries={
                            numberOptions.for === addDetailForm.subjectId
                              ? numberEntries
                              : []
                          }
                          halfWidth
                          commitOnBlur
                          value={addDetailForm.detailNumber}
                          title="明細IDを入れるとマスターの明細を呼び出します"
                          onFocus={() =>
                            void loadNumberOptions(addDetailForm.subjectId)
                          }
                          onCommit={(text, picked) => {
                            if (
                              picked !== true &&
                              text.trim() === addDetailForm.detailNumber.trim()
                            )
                              return;
                            const lookup = applyDetailNumber(text);
                            detailLookupPromiseRef.current = lookup;
                            void lookup.then(
                              () => {
                                if (detailLookupPromiseRef.current === lookup)
                                  detailLookupPromiseRef.current = null;
                              },
                              (error: unknown) => {
                                if (detailLookupPromiseRef.current === lookup)
                                  detailLookupPromiseRef.current = null;
                                setMessage(
                                  error instanceof Error
                                    ? error.message
                                    : "明細マスターを読み込めませんでした",
                                );
                              },
                            );
                          }}
                        />
                      </td>
                      <td className="resolved-part">
                        <input
                          lang="ja"
                          placeholder="部位名"
                          value={addDetailForm.partName}
                          onChange={(event) =>
                            updateAddDetailForm({
                              partName: event.target.value,
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={addDetailForm.descriptionUpper}
                          onChange={(event) =>
                            updateAddDetailForm({
                              descriptionUpper: event.target.value,
                            })
                          }
                        />
                      </td>
                      <td rowSpan={2}>
                        <PickInput
                          entries={unitEntries}
                          halfWidth
                          value={addDetailForm.unit}
                          title="単位を入力するか、単位マスターから選びます"
                          onCommit={(text) =>
                            updateAddDetailForm({
                              unit: resolveMasterName(units, text),
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={addDetailForm.remarksUpper}
                          onChange={(event) =>
                            updateAddDetailForm({
                              remarksUpper: event.target.value,
                            })
                          }
                        />
                      </td>
                      <td rowSpan={2}>
                        <input
                          value={addDetailForm.estimateDisplay}
                          onChange={(event) =>
                            updateAddDetailForm({
                              estimateDisplay: event.target.value,
                            })
                          }
                        />
                      </td>
                      <td rowSpan={2}>
                        <input
                          type="number"
                          step="any"
                          value={addDetailForm.coefficient}
                          onChange={(event) =>
                            updateAddDetailForm({
                              coefficient: event.target.value,
                            })
                          }
                        />
                      </td>
                    </tr>
                    <tr className="lower">
                      <td>
                        <input
                          lang="ja"
                          placeholder="名称（必須）"
                          value={addDetailForm.name}
                          onChange={(event) =>
                            updateAddDetailForm({ name: event.target.value })
                          }
                          onBlur={() => {
                            const current = addDetailFormRef.current;
                            if (
                              current.name.trim() !== "" &&
                              current.estimateDisplay.trim() === ""
                            ) {
                              const next = {
                                ...current,
                                estimateDisplay: toHalfWidthName(
                                  current.name.trim(),
                                ),
                              };
                              addDetailFormRef.current = next;
                              setAddDetailForm(next);
                            }
                          }}
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={addDetailForm.descriptionLower}
                          onChange={(event) =>
                            updateAddDetailForm({
                              descriptionLower: event.target.value,
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={addDetailForm.remarksLower}
                          onChange={(event) =>
                            updateAddDetailForm({
                              remarksLower: event.target.value,
                            })
                          }
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="aggregate-add-detail-actions">
                <button
                  type="button"
                  disabled={addingDetail}
                  onClick={openAddDetailMasterPicker}
                >
                  工事マスターから選ぶ
                </button>
                <button
                  type="button"
                  disabled={addDetailDisabled}
                  onClick={() => void submitAddDetailToSets()}
                >
                  登録して足す
                </button>
              </div>
              <p className="note">
                明細IDの欄でマスターの候補が出ます。候補に無いときは手で打つと、この工事の明細マスターに登録してから足します
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="aggregate-body" ref={bodyRef}>
        <nav className="subject-jump">
          {usedSubjects.map((subject) => (
            <button
              key={subject.id}
              type="button"
              title={`${subject.id} ${subject.name} の先頭へ`}
              onClick={() => jumpToSubject(subject.id)}
            >
              {subject.id} {subject.name}
            </button>
          ))}
          {usedSubjects.length === 0 && <span className="note">未集計</span>}
        </nav>
        <table
          className="parts aggregate"
          data-nav-shared
          onKeyDown={onTableKeyDown}
          onMouseDownCapture={onCellMouseDown}
          onMouseOverCapture={onCellMouseOver}
          onMouseUpCapture={onCellMouseUp}
          onCopy={onTableCopy}
        >
          <colgroup>
            {COLUMNS.map((label, index) => (
              <col key={label} style={{ width: `${widths[index]}px` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {COLUMNS.map((label, index) => (
                <th key={label} className={index === 0 ? "no" : undefined}>
                  {label}
                  <span
                    className="col-resize"
                    title="ドラッグで列幅を変えられます"
                    onMouseDown={(e) => startResize(index, e)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          {lines.map((line, index) => {
            const gridRows = lineGridRows[index];
            if (line.kind === "heading") {
              const subject = subjects.find(
                (row) => row.id === line.heading.subjectId,
              );
              return (
                <tbody
                  key={`h${index}`}
                  className={`heading ${line.heading.kind}`}
                >
                  <tr
                    data-subject-head={
                      line.heading.kind === "subject" && subject
                        ? subject.id
                        : undefined
                    }
                  >
                    <td
                      className={rangeCellClass(gridRows.upper, 0, 1, 1, "no")}
                      data-grow={gridRows.upper}
                      data-gcol={0}
                    >
                      {line.heading.kind === "subject"
                        ? (subject?.id ?? "")
                        : ""}
                    </td>
                    <td
                      colSpan={COLUMNS.length - 1}
                      className={rangeCellClass(
                        gridRows.upper,
                        1,
                        1,
                        COLUMNS.length - 1,
                      )}
                      data-grow={gridRows.upper}
                      data-gcol={1}
                    >
                      {line.heading.text}
                    </td>
                  </tr>
                </tbody>
              );
            }
            const item = line.item;
            const check = checking
              ? checkQuantityUnit(item.quantity, item.unit)
              : "";
            const isSelected = selected?.masterKey === item.masterKey;
            const unusedClass = item.unused ? "unused" : "";
            const manualClass = item.manual ? "manual" : "";
            const upperGridRow = gridRows.upper;
            const lowerGridRow = gridRows.lower ?? upperGridRow + 1;
            const draft = edits[item.masterKey] ?? initialEdit(item);
            return (
              <tbody
                key={item.id}
                className={`row ${check} ${unusedClass} ${manualClass} ${isSelected ? "selected" : ""}`}
                data-master-key={item.masterKey}
                onClick={() => clickRow(item)}
              >
                <tr className="detail-upper">
                  <td
                    className={rangeCellClass(upperGridRow, 0, 2, 1, "no")}
                    data-grow={upperGridRow}
                    data-gcol={0}
                    rowSpan={2}
                  >
                    <input
                      type="checkbox"
                      className="bulk-check"
                      tabIndex={-1}
                      checked={checkedKeys.has(item.masterKey)}
                      title="科目をまとめて変える行に✔を付けます（Shiftを押しながら押すと、前に押した行からここまで全部）"
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const shift =
                          (e.nativeEvent as MouseEvent).shiftKey === true;
                        const anchor = checkAnchorRef.current;
                        setCheckedKeys((previous) =>
                          toggleBulkCheck(
                            itemOrder,
                            previous,
                            item.masterKey,
                            anchor,
                            shift,
                          ),
                        );
                        checkAnchorRef.current = item.masterKey;
                      }}
                    />
                    {draft.subjectId ?? ""}
                    {item.manual && (
                      <span
                        className="manual-mark"
                        title="手で挿入した明細行（計算書を持たない手入力の行）"
                      >
                        手
                      </span>
                    )}
                  </td>
                  <td
                    className={rangeCellClass(upperGridRow, 1, 2)}
                    data-grow={upperGridRow}
                    data-gcol={1}
                    rowSpan={2}
                  >
                    <select
                      value={draft.subjectId ?? ""}
                      title="工種科目を選び直せます"
                      onChange={(e) =>
                        editItem(item, { subjectId: toNumber(e.target.value) })
                      }
                    >
                      <option value="">（科目なし）</option>
                      {subjects.map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {subject.id} {subject.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td
                    className={rangeCellClass(upperGridRow, 2, 2)}
                    data-grow={upperGridRow}
                    data-gcol={2}
                    rowSpan={2}
                  >
                    <input
                      lang="ja"
                      data-material-category
                      value={draft.materialCategory}
                      {...spaceMark(draft.materialCategory)}
                      onChange={(e) =>
                        editItem(item, { materialCategory: e.target.value })
                      }
                    />
                  </td>
                  <td
                    className={rangeCellClass(upperGridRow, 3, 2)}
                    data-grow={upperGridRow}
                    data-gcol={3}
                    rowSpan={2}
                  >
                    <input
                      className="number"
                      value={numText(item, "partNumber", draft.partNumber)}
                      {...numEvents(item, "partNumber", (text) =>
                        editItem(item, { partNumber: toNumber(text) }),
                      )}
                    />
                  </td>
                  <td
                    className={rangeCellClass(upperGridRow, 4, 2)}
                    data-grow={upperGridRow}
                    data-gcol={4}
                    rowSpan={2}
                  >
                    <input
                      className="number"
                      value={numText(item, "detailNumber", draft.detailNumber)}
                      {...numEvents(item, "detailNumber", (text) =>
                        editItem(item, { detailNumber: toNumber(text) }),
                      )}
                    />
                  </td>
                  <td
                    className={rangeCellClass(upperGridRow, 5)}
                    data-grow={upperGridRow}
                    data-gcol={5}
                  >
                    <input
                      lang="ja"
                      value={draft.partName}
                      {...spaceMark(draft.partName)}
                      onChange={(e) =>
                        editItem(item, { partName: e.target.value })
                      }
                    />
                  </td>
                  <td
                    className={rangeCellClass(upperGridRow, 6)}
                    data-grow={upperGridRow}
                    data-gcol={6}
                  >
                    <input
                      lang="ja"
                      value={draft.descriptionUpper}
                      {...spaceMark(draft.descriptionUpper)}
                      onChange={(e) =>
                        editItem(item, { descriptionUpper: e.target.value })
                      }
                    />
                  </td>
                  <td
                    className={rangeCellClass(upperGridRow, 7)}
                    data-grow={upperGridRow}
                    data-gcol={7}
                  />
                  <td
                    className={rangeCellClass(upperGridRow, 8)}
                    data-grow={upperGridRow}
                    data-gcol={8}
                  />
                  <td
                    className={rangeCellClass(upperGridRow, 9)}
                    data-grow={upperGridRow}
                    data-gcol={9}
                  >
                    <input
                      lang="ja"
                      value={draft.remarksUpper}
                      {...spaceMark(draft.remarksUpper)}
                      onChange={(e) =>
                        editItem(item, { remarksUpper: e.target.value })
                      }
                    />
                  </td>
                  <td
                    className={rangeCellClass(
                      upperGridRow,
                      10,
                      2,
                      1,
                      "estimate-display",
                    )}
                    data-grow={upperGridRow}
                    data-gcol={10}
                    rowSpan={2}
                    title={
                      fixedEstimateDisplay.has(item.masterKey)
                        ? "積算用表示。転記入力表などから来た明細は積算用表示を持たないので直せません"
                        : "積算用表示。違うと同じ明細でも別の行になります"
                    }
                  >
                    {fixedEstimateDisplay.has(item.masterKey) ? (
                      <span {...spaceMark(item.estimateDisplay)}>
                        {item.estimateDisplay}
                      </span>
                    ) : (
                      <input
                        lang="ja"
                        data-estimate-display
                        value={draft.estimateDisplay ?? ""}
                        {...spaceMark(draft.estimateDisplay ?? "")}
                        onChange={(e) =>
                          editItem(item, { estimateDisplay: e.target.value })
                        }
                      />
                    )}
                  </td>
                </tr>
                <tr className="detail-lower">
                  <td
                    className={rangeCellClass(lowerGridRow, 5)}
                    data-grow={lowerGridRow}
                    data-gcol={5}
                  >
                    <input
                      lang="ja"
                      value={draft.name}
                      {...spaceMark(draft.name)}
                      onChange={(e) => editItem(item, { name: e.target.value })}
                    />
                  </td>
                  <td
                    className={rangeCellClass(lowerGridRow, 6)}
                    data-grow={lowerGridRow}
                    data-gcol={6}
                  >
                    <input
                      lang="ja"
                      value={draft.descriptionLower}
                      {...spaceMark(draft.descriptionLower)}
                      onChange={(e) =>
                        editItem(item, { descriptionLower: e.target.value })
                      }
                    />
                  </td>
                  <td
                    className={`${rangeCellClass(lowerGridRow, 7, 1, 1, "number")} calc-value`}
                    data-grow={lowerGridRow}
                    data-gcol={7}
                  >
                    {item.manual ? (
                      <input
                        className="number"
                        title="数量。手入力行は計算書を持たないので直接入れます"
                        value={numText(
                          item,
                          "quantity",
                          draft.quantity ?? item.quantity,
                        )}
                        {...numEvents(item, "quantity", (text) =>
                          editItem(item, { quantity: toNumber(text) ?? 0 }),
                        )}
                      />
                    ) : (
                      aggregateQuantityText(item.quantity, draft.unit)
                    )}
                  </td>
                  <td
                    className={rangeCellClass(lowerGridRow, 8)}
                    data-grow={lowerGridRow}
                    data-gcol={8}
                    data-nav-both
                  >
                    <PickInput
                      entries={unitEntries}
                      halfWidth
                      popupSide="right"
                      dataAttrs={{ "data-unit": "" }}
                      value={draft.unit}
                      title="単位。一覧から選べます。番号を打つと単位の文字に変わります"
                      onCommit={(text) =>
                        editItem(item, {
                          unit: resolveMasterName(units, text),
                        })
                      }
                    />
                  </td>
                  <td
                    className={rangeCellClass(lowerGridRow, 9)}
                    data-grow={lowerGridRow}
                    data-gcol={9}
                  >
                    <input
                      lang="ja"
                      data-remarks-lower
                      value={draft.remarksLower}
                      {...spaceMark(draft.remarksLower)}
                      onChange={(e) =>
                        editItem(item, { remarksLower: e.target.value })
                      }
                    />
                  </td>
                </tr>
              </tbody>
            );
          })}
        </table>

        <aside
          className="basis"
          ref={basisRef}
          style={{ transform: `translateY(${basisTop}px)` }}
        >
          <div className="section-bar">
            <span>数量根拠（部屋ごとの拾い）</span>
          </div>
          {selected === null && (
            <p className="note">明細をクリックしてください。</p>
          )}
          {selected !== null && (
            <>
              <p className="title">
                {selected.partName} {selected.name}　合計{" "}
                {displayQuantity(selected.quantity)} {selected.unit}
              </p>
              <table className="parts">
                <thead>
                  <tr>
                    <th>部屋（部位Ⅱ：部位Ⅲ）</th>
                    <th>数量</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.rooms.map((room) => (
                    <tr key={room.roomName}>
                      <td>{room.roomName}</td>
                      <td className="number calc-value">
                        {displayQuantity(room.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="section-bar">
                <span>計算書の拾い1件ごと</span>
              </div>
              <table className="parts">
                <thead>
                  <tr>
                    <th>出所</th>
                    <th>部屋</th>
                    <th>累計</th>
                    <th>掛け率</th>
                    <th>倍率</th>
                    <th>計上</th>
                  </tr>
                </thead>
                <tbody>
                  {basis.map((detail) => (
                    <tr key={detail.id}>
                      <td className="source">
                        {onOpenSource ? (
                          <button
                            type="button"
                            className="link"
                            title={`${sourceLabelOf(detail.sourceKind)} を開く`}
                            onClick={() => onOpenSource(detail)}
                          >
                            📐 {sourceLabelOf(detail.sourceKind)}
                          </button>
                        ) : (
                          sourceLabelOf(detail.sourceKind)
                        )}
                      </td>
                      <td>{`${detail.part2Raw} ${detail.part3}`.trim()}</td>
                      <td className="number calc-value">
                        {displayQuantity(detail.setTotal)}
                      </td>
                      <td className="number calc-value">
                        {detail.coefficient}
                      </td>
                      <td className="number calc-value">{detail.multiplier}</td>
                      <td className="number calc-value">
                        {displayQuantity(detail.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="note">
                転記入力表の分は集計書には計上しますが、根拠集計（部屋別）には出しません。
              </p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
