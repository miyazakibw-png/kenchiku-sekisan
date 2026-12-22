import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  EstimateRowDraft,
  Fitting,
  MasterOptions,
  PitSheet,
  ProjectSummary,
} from "@shared/types";
import {
  evaluateCalcSheet,
  partOfSet,
  trimEmptySets,
  withUniqueIds,
  type CalcSet,
} from "../../../../core/room/calcSheet";
import {
  DEFAULT_PIT_GAP,
  nearestPitEdge,
  addPitCorner,
  alignPitCorners,
  alignPits,
  pitEdges,
  setPitColumns,
  setPitPoints,
  placeTracedPit,
  setPitCorner,
  setPitKind,
  beamLines,
  beamSegments,
  keepPitPlaces,
  keepPitPlacesByShift,
  layoutPits,
  movePitCorners,
  rectanglePit,
  removePitCorner,
  normalizeRects,
  pitCornerCount,
  pitPolygon,
  pitQuantities,
  pitTotal,
  pitFormulaSymbol,
  pitLabelPoint,
  pitNotch,
  pitPartVariables,
  pitSymbol,
  pitVariables,
  PIT_LENGTH_STEPS,
  pitWallSpan,
  pitWallSizeLabel,
  pitWallTable,
  refitPitWalls,
  pitWallVariables,
  retracePits,
  syncPitDepths,
  defaultPitSleeveKinds,
  groupLengthMm,
  PIT_WALL_SIZES,
  PIT_MARK_COLORS,
  pitGapLink,
  followUnderlay,
  type PitAlign,
  type PitAlignSide,
  type PitCorner,
  type PitKind,
  type PitSide,
  type PitBeam,
  type PitDirection,
  type PitQuantity,
  type PitShape,
  type PitWall,
  type PitSleeve,
  type PitSleeveKind,
} from "../../../../core/pit/pit";
import {
  EMPTY_TRACE,
  EMPTY_UNDERLAY,
  parseScalePending,
  parseTrace,
  parseTracedShapes,
  parseUnderlayLocked,
  parseUnderlays,
  type RoomTrace,
  type TracedShape,
  type TraceUnderlay,
  traceAfterUnderlay,
  traceFromUnderlay,
  underlayForTrace,
} from "../../../../core/room/trace";
import RoomTracePanel from "./RoomTracePanel";
import {
  UnderlayImage,
  UnderlayScaleMarks,
  UnderlayTools,
  svgPoint,
  unionBox,
  useUnderlay,
  type UnderlayBox,
} from "./useUnderlay";
import DrawingSourcePicker from "./DrawingSourcePicker";
import { computeFitting } from "../../../../core/fittings/fitting";
import RoomCalcSheet, {
  type CalcDetailJump,
  type CalcFocus,
} from "./RoomCalcSheet";
import CalcPrintSheet from "../print/CalcPrintSheet";
import "./RoomSheetPage.css";
import "./PitSheetPage.css";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";
import { useUndoRedo } from "../../hooks/useUndoRedo";
import { useZoomScreen } from "../../hooks/useDisplayZoom";

/** 図（ピット・梁・下敷きの図面）の戻る／やり直しで持つ中身 */
interface PlanSnapshot {
  pits: PitShape[];
  beams: PitBeam[];
  walls: PitWall[];
  sleeves: PitSleeve[];
  underlays: TraceUnderlay[];
  underlayLocked: boolean;
  trace: RoomTrace;
  traced: TracedShape[];
}

interface Props {
  project: ProjectSummary;
  row: EstimateRowDraft;
  roomName: string;
  roomPartName?: string;
  onBack: () => void;
  jumpDetail?: CalcDetailJump | null;
  /** 印刷書式（A3横）で出す。入力はせず、保存もしない */
  printMode?: boolean;
  /** 表の題名（面積計算書など。省略はピット計算書） */
  sheetName?: string;
}

const PIT_UPPER_HEIGHT_KEY = "pit-sheet-upper-height-v1";
const PIT_UPPER_MIN_HEIGHT = 200;
const PIT_SPLITTER_HEIGHT = 6;
const PIT_LOWER_MIN_HEIGHT = 180;

function initialPitUpperHeight(): number {
  const saved = window.localStorage.getItem(PIT_UPPER_HEIGHT_KEY);
  const parsed = saved === null ? Number.NaN : Number(saved);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : window.innerHeight * 0.5;
}

function clampPitUpperHeight(height: number, maximum: number): number {
  return Math.round(
    Math.min(
      Math.max(height, PIT_UPPER_MIN_HEIGHT),
      Math.max(maximum, PIT_UPPER_MIN_HEIGHT),
    ),
  );
}

const ALIGNS_SIDE: { key: PitAlign; label: string }[] = [
  { key: "start", label: "上そろえ" },
  { key: "center", label: "中央" },
  { key: "end", label: "下そろえ" },
];

const ALIGNS_UPDOWN: { key: PitAlign; label: string }[] = [
  { key: "start", label: "左そろえ" },
  { key: "center", label: "中央" },
  { key: "end", label: "右そろえ" },
];

const DIRECTIONS: { key: PitDirection; label: string }[] = [
  { key: "right", label: "→（右）" },
  { key: "left", label: "←（左）" },
  { key: "up", label: "↑（上）" },
  { key: "down", label: "↓（下）" },
  { key: "free", label: "自由（位置指定）" },
];

type PitQuantityField = keyof Pick<
  PitQuantity,
  | "floorArea"
  | "wallLength"
  | "columnLength"
  | "depth"
  | "wallArea"
  | "columnArea"
  | "beamBottomArea"
  | "beamArea"
  | "ceilingArea"
>;

interface PitQuantityColumn {
  field: PitQuantityField;
  label: string;
  symbol: string;
  totalSymbol: string | null;
  showInPitList: boolean;
}

const PIT_QUANTITY_COLUMNS: readonly PitQuantityColumn[] = [
  {
    field: "floorArea",
    label: "床面積",
    symbol: "FA",
    totalSymbol: "FA",
    showInPitList: true,
  },
  {
    field: "wallLength",
    label: "壁面長さ",
    symbol: "WL",
    totalSymbol: "WL",
    showInPitList: true,
  },
  {
    field: "columnLength",
    label: "柱長さ",
    symbol: "CL",
    totalSymbol: "CL",
    showInPitList: true,
  },
  {
    field: "depth",
    label: "深さ",
    symbol: "DP",
    totalSymbol: null,
    showInPitList: false,
  },
  {
    field: "wallArea",
    label: "壁面面積",
    symbol: "WA",
    totalSymbol: "WA",
    showInPitList: true,
  },
  {
    field: "columnArea",
    label: "柱面積",
    symbol: "HA",
    totalSymbol: "HA",
    showInPitList: false,
  },
  {
    field: "beamBottomArea",
    label: "梁底面積",
    symbol: "GB",
    totalSymbol: "GB",
    showInPitList: true,
  },
  {
    field: "beamArea",
    label: "梁面積",
    symbol: "GA",
    totalSymbol: "GA",
    showInPitList: true,
  },
  {
    field: "ceilingArea",
    label: "天井面積",
    symbol: "CA",
    totalSymbol: "CA",
    showInPitList: true,
  },
];

const PIT_LIST_QUANTITY_COLUMNS = PIT_QUANTITY_COLUMNS.filter(
  (column) => column.showInPitList,
);

function parseJson<T>(json: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed === null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatNumber(value: number, digits: number): string {
  return value.toLocaleString("ja-JP", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** 数字欄の入力（空欄は0にせず、そのまま打ち直せるようにする） */
function parseNumber(text: string): number | null {
  const value = Number(
    text.replace(/[０-９．]/g, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0xfee0),
    ),
  );
  return Number.isFinite(value) ? value : null;
}

/** 記号（Ｐ1・Ｐ2…）を並び順で振り直す */
function renumber(pits: PitShape[]): PitShape[] {
  return pits.map((pit, index) => ({ ...pit, symbol: pitSymbol(index) }));
}

/** ピット計算書：Ｐ*ごとに寸法で四角を作り、床・壁・天井付き梁型を拾う計算書 */
export default function PitSheetPage({
  project,
  row,
  roomName,
  roomPartName,
  onBack,
  jumpDetail = null,
  printMode = false,
  sheetName = "ピット計算書",
}: Props): JSX.Element {
  useZoomScreen(
    sheetName === "面積計算書" ? "sheet:area" : "sheet:pit",
    !printMode,
  );
  /** 画面の言葉（面積計算書では「ピット」を「各面積」と読み替える） */
  const pitWord = sheetName === "面積計算書" ? "各面積" : "ピット";
  const [sheet, setSheet] = useState<PitSheet | null>(null);
  const [pits, setPits] = useState<PitShape[]>([]);
  const [beams, setBeams] = useState<PitBeam[]>([]);
  /** ピット間（基礎梁）と、そこに付けた人通口・スリーブ */
  const [walls, setWalls] = useState<PitWall[]>([]);
  const [sleeves, setSleeves] = useState<PitSleeve[]>([]);
  const [sleeveKinds, setSleeveKinds] = useState<PitSleeveKind[]>(
    defaultPitSleeveKinds,
  );
  const [lower, setLower] = useState<CalcSet[]>([]);
  const [note, setNote] = useState("");
  const [fittings, setFittings] = useState<Fitting[]>([]);
  const [options, setOptions] = useState<MasterOptions | null>(null);
  const [calcFocus, setCalcFocus] = useState<CalcFocus | null>(null);
  const [message, setMessage] = useState("");
  /** 既に注意した誤りの内容（同じ誤りのまま2回目を押したら閉じる） */
  const [warnedKey, setWarnedKey] = useState("");
  /** 誤りの欄へカーソルを飛ばす合図 */
  const [errorJump, setErrorJump] = useState(0);
  /** 図をクリックしたときに置く梁の向きと寸法（m） */
  const [beamAxis, setBeamAxis] = useState<"X" | "Y" | "E">("X");
  const [beamWidth, setBeamWidth] = useState(0.3);
  const [beamHeight, setBeamHeight] = useState(0.6);
  /** 図のクリックで何をするか（梁を置く／形の角を直す） */
  const [planMode, setPlanMode] = useState<
    "none" | "beam" | "shape" | "column" | "wall"
  >("none");
  /** ピット間を引くときの幅（m）と色 */
  const [wallWidth, setWallWidth] = useState(PIT_WALL_SIZES[0].width);
  const [wallColor, setWallColor] = useState(PIT_WALL_SIZES[0].color);
  /** ピット間を引く1点目（2回クリックで1本） */
  /** これから付ける人通口・スリーブの種類 */
  /** 人通口・スリーブの種類を直す表を出しているか */
  const [showSleeveKinds, setShowSleeveKinds] = useState(false);
  /** 壁⇄柱 で選んでいる壁（辺） */
  const [pickedEdges, setPickedEdges] = useState<
    { pitId: string; index: number }[]
  >([]);
  /** 選んでいる角（○印） */
  const [corners, setCorners] = useState<{ pitId: string; index: number }[]>(
    [],
  );
  /** 角を動かす寸法（m） */
  const [cornerStep, setCornerStep] = useState(1);
  /** 「□を作る」で元の形との間に空けるすき間（m） */
  const [notchGap, setNotchGap] = useState(DEFAULT_PIT_GAP);
  /** まとめてそろえるために選んでいるピット */
  const [picked, setPicked] = useState<string[]>([]);
  /** 図面画像となぞった点・縮尺（数量根拠として保存する） */
  const [trace, setTrace] = useState<RoomTrace>(EMPTY_TRACE);
  /** この図面でなぞってピットにした形（ピットごと・画素座標）。次をなぞるときの目印と数量根拠 */
  const [traced, setTraced] = useState<TracedShape[]>([]);
  /** 図面をなぞる画面を出しているか */
  const [showTrace, setShowTrace] = useState(false);
  /** 図（平面図）を画面いっぱいに開いているか */
  const [expanded, setExpanded] = useState(false);
  const [upperHeight, setUpperHeight] = useState(initialPitUpperHeight);
  const [upperHeightMax, setUpperHeightMax] = useState(
    () => window.innerHeight,
  );
  const pageRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const splitterRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLParagraphElement>(null);
  const upperDragRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
  } | null>(null);
  const visibleUpperHeight = clampPitUpperHeight(upperHeight, upperHeightMax);
  /** ピット間の表で長さをまとめる単位（mm） */
  const [wallStep, setWallStep] = useState<number>(PIT_LENGTH_STEPS[0]);
  /** マウスを置いているピット間（図と表で同じ本を濃く出す） */
  const [hoverWallId, setHoverWallId] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (printMode) return;
    const page = pageRef.current;
    const toolbar = toolbarRef.current;
    const splitter = splitterRef.current;
    const hint = hintRef.current;
    if (!page || !toolbar || !splitter || !hint) return;

    const updateMaximum = (): void => {
      const hintStyle = window.getComputedStyle(hint);
      const hintMargins =
        (Number.parseFloat(hintStyle.marginTop) || 0) +
        (Number.parseFloat(hintStyle.marginBottom) || 0);
      const hintHeight = hint.getBoundingClientRect().height + hintMargins;
      const available =
        page.clientHeight -
        toolbar.getBoundingClientRect().height -
        (expanded
          ? PIT_SPLITTER_HEIGHT
          : splitter.getBoundingClientRect().height) -
        hintHeight -
        PIT_LOWER_MIN_HEIGHT;
      setUpperHeightMax(Math.max(PIT_UPPER_MIN_HEIGHT, available));
    };

    const observer = new ResizeObserver(updateMaximum);
    observer.observe(page);
    observer.observe(toolbar);
    observer.observe(splitter);
    observer.observe(hint);
    window.addEventListener("resize", updateMaximum);
    updateMaximum();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateMaximum);
    };
  }, [expanded, printMode]);

  const plan = useMemo(() => {
    const rects = layoutPits(pits);
    // 図面をなぞったピットがあれば図面の位置のまま（下敷きと重なる）、無ければ左上を0に
    const placed = normalizeRects(
      rects,
      pits.some((pit) => pit.traceX !== undefined),
    );
    const outlines: Record<string, string> = {};
    placed.rects.forEach((rect) => {
      const pit = pits.find((each) => each.id === rect.id);
      if (!pit) return;
      outlines[rect.id] = pitPolygon(pit)
        .map((point) => `${rect.left + point.x},${rect.top + point.y}`)
        .join(" ");
    });
    return {
      ...placed,
      outlines,
      beams: beamLines(pits, placed.rects, beams),
    };
  }, [beams, pits]);

  /** 図（ピット・梁・下敷き）の戻る／やり直し */
  const planHistory = useUndoRedo<PlanSnapshot>();

  /** 図面を動かし始めたときのピット（動かしている間はこれを元に置き直す） */
  const dragPitsRef = useRef<PitShape[]>([]);
  /** いま置いてある図面と「まとめて動かす」の状態（履歴・ピット追従の判断に使う。下敷きフックの値を毎回ここへ写す） */
  const underlaysRef = useRef<TraceUnderlay[]>([]);
  const moveAllRef = useRef(false);

  /**
   * 下敷きを置き替える（貼る・縮尺合わせ・縮尺を戻す・外す）。
   * 戻る用の履歴に積んでから、なぞったピットを図面と一緒に伸び縮み・移動させ、
   * なぞりに使う図面・縮尺もそろえる（次に開いたときに元へ戻らないように）。
   */
  const commitUnderlay = useCallback(
    (before: TraceUnderlay, after: TraceUnderlay) => {
      planHistory.push({
        pits,
        beams,
        walls,
        sleeves,
        underlays: underlaysRef.current,
        underlayLocked: moveAllRef.current,
        trace,
        traced,
      });
      // なぞったピットは「なぞりに使った図面」が伸び縮みしたときだけ付いていく
      // （別の図面を合わせても、その図面の上でなぞったピットは動かさない）
      if (
        before.image !== "" &&
        before.image === after.image &&
        (underlaysRef.current.length <= 1 || before.image === trace.image)
      )
        setPits(followUnderlay(pits, before, after));
      const nextTrace = traceAfterUnderlay(trace, after);
      if (nextTrace !== trace) {
        setTrace(nextTrace);
        if (nextTrace.image !== trace.image) setTraced([]);
      }
    },
    [beams, pits, planHistory, sleeves, trace, traced, walls],
  );

  const dragUnderlayStart = useCallback(
    (_before: TraceUnderlay) => {
      dragPitsRef.current = pits;
      planHistory.push({
        pits,
        beams,
        walls,
        sleeves,
        underlays: underlaysRef.current,
        underlayLocked: moveAllRef.current,
        trace,
        traced,
      });
    },
    [beams, pits, planHistory, sleeves, trace, traced, walls],
  );

  const dragUnderlay = useCallback(
    (from: TraceUnderlay, to: TraceUnderlay) => {
      const list = underlaysRef.current;
      // なぞったピットは「なぞりに使った図面」を動かしたとき付いていく��
      // まとめて動かす中は全図面が同じだけずれるので、なぞり図面を含んでいれば付いていく
      const follows =
        list.length <= 1 ||
        (moveAllRef.current
          ? trace.image !== "" &&
            list.some((item) => item.image === trace.image)
          : from.image === trace.image);
      if (follows) setPits(followUnderlay(dragPitsRef.current, from, to));
    },
    [trace.image],
  );

  const underlayTool = useUnderlay({
    setMessage,
    planSize: Math.max(plan.width, plan.height),
    multi: true,
    homeSpot: { x: plan.left, y: plan.top },
    commit: commitUnderlay,
    dragStart: dragUnderlayStart,
    drag: dragUnderlay,
  });
  const { underlay, underlays, setUnderlays, setMoveAll } = underlayTool;
  underlaysRef.current = underlays;
  moveAllRef.current = underlayTool.moveAll;

  /** 他の計算書の図面を呼び出す窓を出しているか */
  const [importPicker, setImportPicker] = useState(false);

  /** 他の計算書（部屋・軸組・ピット）で置いた図面を、縮尺・位置・濃さごとこの計算書へ貼る */
  const importDrawings = useCallback(
    (drawings: TraceUnderlay[]) => {
      if (drawings.length === 0) return;
      setUnderlays([...underlays, ...drawings], underlays.length);
      // 縮尺未調整の図面を呼び出したときは「縮尺合わせがまだ」の印を残す
      if (drawings.some((drawing) => drawing.scaled !== true))
        underlayTool.setScalePending(true);
      setMessage(
        `${drawings.length}枚の図面を呼び出しました（縮尺・位置・濃さごと。動かす・濃さはこの画面のボタンで変えられます）`,
      );
    },
    [setMessage, setUnderlays, underlays, underlayTool],
  );

  // なぞる画面で画像を貼り替え・縮尺を変えたら「いま選んでいる図面」に反映する
  // （選んだ図面の1枚として残り、別の図面が増えない）
  useEffect(() => {
    if (!showTrace) return;
    const slotIndex = Math.min(underlayTool.active, underlays.length - 1);
    const current = slotIndex >= 0 ? underlays[slotIndex] : undefined;
    if (current === undefined || trace.image === "") return;
    if (
      current.image !== trace.image ||
      (trace.metersPerPixel > 0 &&
        current.metersPerPixel !== trace.metersPerPixel)
    ) {
      setUnderlays(
        underlays.map((item, index) =>
          index === slotIndex
            ? {
                ...item,
                image: trace.image,
                ...(trace.metersPerPixel > 0
                  ? { metersPerPixel: trace.metersPerPixel, scaled: true }
                  : {}),
              }
            : item,
        ),
        slotIndex,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTrace, trace, underlayTool.active]);

  /** 図のいまの状態（戻る／やり直しの履歴に積む形） */
  const planNow = useMemo<PlanSnapshot>(
    () => ({
      pits,
      beams,
      walls,
      sleeves,
      underlays,
      underlayLocked: underlayTool.moveAll,
      trace,
      traced,
    }),
    [
      beams,
      pits,
      sleeves,
      trace,
      traced,
      underlayTool.moveAll,
      underlays,
      walls,
    ],
  );

  const { markSaved } = useSaveOnLeave(
    {
      pits,
      beams,
      walls,
      sleeves,
      sleeveKinds,
      wallStep,
      lower,
      note,
      trace,
      traced,
      underlays,
      underlayLocked: underlayTool.moveAll,
      scalePending: underlayTool.scalePending,
    },
    () => save(),
  );

  /** ピットを直す（直す前を図の履歴に積む） */
  const changePits = useCallback(
    (update: (current: PitShape[]) => PitShape[]) => {
      planHistory.push(planNow);
      setPits(update(planNow.pits));
    },
    [planHistory, planNow],
  );

  /** 梁を直す（直す前を図の履歴に積む） */
  const changeBeams = useCallback(
    (update: (current: PitBeam[]) => PitBeam[]) => {
      planHistory.push(planNow);
      setBeams(update(planNow.beams));
    },
    [planHistory, planNow],
  );

  /**
   * 選んだピットの形だけを直す。
   * 直したピットを基準に置いた他のピット（□も）は、図の上で動かないようにする。
   */
  const changeShapes = useCallback(
    (ids: readonly string[], update: (pit: PitShape) => PitShape) => {
      planHistory.push(planNow);
      const next = planNow.pits.map((pit) =>
        ids.includes(pit.id) ? update(pit) : pit,
      );
      setPits(keepPitPlacesByShift(planNow.pits, next));
    },
    [planHistory, planNow],
  );

  const restorePlan = useCallback(
    (snapshot: PlanSnapshot) => {
      setPits(snapshot.pits);
      setBeams(snapshot.beams);
      setWalls(snapshot.walls);
      setSleeves(snapshot.sleeves);
      setUnderlays(snapshot.underlays);
      setMoveAll(snapshot.underlayLocked);
      setTrace(snapshot.trace);
      setTraced(snapshot.traced);
      setCorners([]);
    },
    [setMoveAll, setUnderlays],
  );

  const undoPlan = useCallback(() => {
    const previous = planHistory.undo(planNow);
    if (!previous) return;
    restorePlan(previous);
    setMessage("図を1つ前に戻しました");
  }, [planHistory, planNow, restorePlan]);

  const redoPlan = useCallback(() => {
    const next = planHistory.redo(planNow);
    if (!next) return;
    restorePlan(next);
    setMessage("図を1つ進めました");
  }, [planHistory, planNow, restorePlan]);

  useEffect(() => {
    if (row.id === null) return;
    void (async () => {
      const loaded = await window.sekisan.getPitSheet(row.id as number);
      const loadedPits = renumber(parseJson<PitShape[]>(loaded.pitsJson, []));
      const loadedBeams = parseJson<PitBeam[]>(loaded.beamsJson, []);
      const loadedWalls = parseJson<PitWall[]>(loaded.wallsJson, []);
      const loadedSleeves = parseJson<PitSleeve[]>(loaded.sleevesJson, []);
      const savedKinds = parseJson<PitSleeveKind[]>(loaded.sleeveKindsJson, []);
      /** 種類は10色と1対1（色は10色に固定して名前だけ持たせる） */
      const loadedKinds = defaultPitSleeveKinds().map((kind, index) => ({
        ...kind,
        name: savedKinds[index]?.name ?? kind.name,
      }));
      const sets = withUniqueIds(
        trimEmptySets(parseJson<CalcSet[]>(loaded.lowerJson, [])),
      );
      setSheet(loaded);
      setBeams(loadedBeams);
      setWalls(loadedWalls);
      setSleeves(loadedSleeves);
      setSleeveKinds(loadedKinds);
      setWallStep(loaded.wallStep);
      setLower(sets);
      setNote(loaded.note);
      const loadedTrace = parseTrace(loaded.traceJson);
      const loadedUnderlays = parseUnderlays(loaded.traceJson);
      // なぞった図形があるときは、なぞりに使った図面（同じ画像。無ければ1枚目）をなぞりの縮尺にそろえる
      const tracedUnderlay =
        loadedUnderlays.find(
          (item) => item.image !== "" && item.image === loadedTrace.image,
        ) ??
        loadedUnderlays[0] ??
        EMPTY_UNDERLAY;
      const synced = loadedPits.some((pit) => pit.traceX !== undefined)
        ? underlayForTrace(loadedTrace, tracedUnderlay)
        : null;
      const nextUnderlays =
        synced === null
          ? loadedUnderlays
          : (() => {
              const index = loadedUnderlays.findIndex(
                (item) => item.image === tracedUnderlay.image,
              );
              return index >= 0
                ? loadedUnderlays.map((item, at) =>
                    at === index ? synced : item,
                  )
                : [synced];
            })();
      // なぞったピットは、保存されている「なぞった形」と下敷きの位置から置き直す
      // （位置が合っていれば変わらない。保存時の位置がずれていたときも図面に合わせて直る）
      const tracedShapes = parseTracedShapes(loaded.traceJson);
      const repairedPits = syncPitDepths(
        retracePits(loadedPits, {
          traced: tracedShapes,
          underlay:
            synced ??
            nextUnderlays.find(
              (item) => item.image !== "" && item.image === loadedTrace.image,
            ) ??
            tracedUnderlay,
        }),
        row.ceilingHeight,
      );
      const underlayLocked = parseUnderlayLocked(loaded.traceJson);
      const scalePending = parseScalePending(loaded.traceJson);
      setTrace(loadedTrace);
      setTraced(tracedShapes);
      setPits(repairedPits);
      setUnderlays(nextUnderlays);
      setMoveAll(underlayLocked);
      underlayTool.setScalePending(scalePending);
      if (synced)
        setMessage(
          `図形欄の図面をなぞりに使った図面・縮尺にそろえました（描いた${pitWord}が元の図面に重なります。保存すると残ります）`,
        );
      markSaved({
        pits: repairedPits,
        beams: loadedBeams,
        walls: loadedWalls,
        sleeves: loadedSleeves,
        sleeveKinds: loadedKinds,
        wallStep: loaded.wallStep,
        lower: sets,
        note: loaded.note,
        trace: loadedTrace,
        traced: tracedShapes,
        underlays: nextUnderlays,
        underlayLocked,
        scalePending,
      });
      setFittings(await window.sekisan.listFittings(project.id));
      setOptions(await window.sekisan.getMasterOptions(project.id));
    })();
  }, [markSaved, pitWord, project.id, row.id, setMoveAll, setUnderlays]);

  useEffect(
    () =>
      window.sekisan.onFittingsChanged((projectId) => {
        if (projectId === project.id)
          void window.sekisan.listFittings(project.id).then(setFittings);
      }),
    [project.id],
  );

  // 部位別入力表の天井高さが変わったら、手で書き換えていないピットの深さもそろえる
  useEffect(() => {
    setPits((current) => syncPitDepths(current, row.ceilingHeight));
  }, [row.ceilingHeight]);

  const quantities = useMemo(() => pitQuantities(pits, beams), [beams, pits]);

  /** 表の先頭のＰＡ行に出す合計 */
  const total = useMemo(() => pitTotal(quantities), [quantities]);

  /** 図の表示範囲（ピット全体＋下敷きの図面が入る大きさ） */
  const view = useMemo(
    () =>
      underlayTool.boxes.reduce<UnderlayBox>(
        (base, box) => unionBox(base, box),
        {
          x: plan.left - 1,
          y: plan.top - 1,
          width: plan.width + 2,
          height: plan.height + 2,
        },
      ),
    [plan.height, plan.left, plan.top, plan.width, underlayTool.boxes],
  );

  /** ピット間の幅・長さ別の集計（長さは50mmごとにまとめる） */
  /** ピットを直したら、ピット間の印も新しい壁へ付け直して長さを数え直す */
  useEffect(() => {
    setWalls((current) => {
      const next = refitPitWalls(plan.rects, pits, current);
      return next.some(
        (wall, index) =>
          wall.x1 !== current[index].x1 ||
          wall.y1 !== current[index].y1 ||
          wall.x2 !== current[index].x2 ||
          wall.y2 !== current[index].y2,
      )
        ? next
        : current;
    });
  }, [pits, plan]);

  const wallTable = useMemo(
    () => pitWallTable(walls, wallStep),
    [walls, wallStep],
  );

  /** 人通口・スリーブの種類別×長さ別の個数表 */

  /** 計算式に使える記号（ピットごとのFA1…と、全部の合計FA・WA・GA・CA） */
  const calcVariables = useMemo(() => {
    const values: Record<string, number> = {
      ...pitVariables(quantities),
      ...pitWallVariables(walls, sleeves, sleeveKinds, wallStep),
    };
    fittings.forEach((fitting) => {
      const computed = computeFitting(fitting);
      if (computed.area !== null) values[`<${fitting.symbol}>`] = computed.area;
      if (fitting.width !== null)
        values[`<${fitting.symbol}:W>`] = fitting.width;
      if (fitting.height !== null)
        values[`<${fitting.symbol}:H>`] = fitting.height;
      if (computed.baseboardDeduction !== null)
        values[`<${fitting.symbol}:HL>`] = computed.baseboardDeduction;
    });
    return values;
  }, [fittings, quantities, sleeveKinds, sleeves, walls]);

  const calcResult = useMemo(
    () =>
      evaluateCalcSheet(lower, calcVariables, (set) =>
        pitPartVariables(quantities, partOfSet(set)),
      ),
    [calcVariables, lower],
  );

  const save = useCallback(async () => {
    if (!sheet || printMode) return;
    const trimmed = trimEmptySets(lower);
    setLower(trimmed);
    markSaved({
      pits,
      beams,
      walls,
      sleeves,
      sleeveKinds,
      wallStep,
      lower: trimmed,
      note,
      trace,
      underlays,
      underlayLocked: underlayTool.moveAll,
      scalePending: underlayTool.scalePending,
    });
    const saved = await window.sekisan.savePitSheet({
      id: sheet.id,
      pitsJson: JSON.stringify(pits),
      beamsJson: JSON.stringify(beams),
      wallsJson: JSON.stringify(walls),
      sleevesJson: JSON.stringify(sleeves),
      sleeveKindsJson: JSON.stringify(sleeveKinds),
      wallStep,
      lowerJson: JSON.stringify(trimmed),
      traceJson: JSON.stringify({
        ...trace,
        traced,
        underlay: underlays[0] ?? EMPTY_UNDERLAY,
        underlays,
        underlayLocked: underlayTool.moveAll,
        ...(underlayTool.scalePending ? { scalePending: true } : {}),
      }),
      note,
    });
    setSheet(saved);
    setMessage("保存しました");
  }, [
    beams,
    lower,
    markSaved,
    note,
    pits,
    printMode,
    sheet,
    sleeveKinds,
    sleeves,
    trace,
    traced,
    underlayTool.moveAll,
    underlayTool.scalePending,
    underlays,
    wallStep,
    walls,
  ]);

  const closePage = useCallback(() => {
    const errorKey = calcResult.errors
      .map((error) => `${error.lineId}:${error.message}`)
      .join("|");
    if (calcResult.errors.length > 0 && errorKey !== warnedKey) {
      const first = calcResult.errors[0];
      const set = lower.find((each) => each.id === first.setId);
      const found = set?.lines.findIndex((line) => line.id === first.lineId);
      const index = found === undefined || found < 0 ? 0 : found;
      const line = set?.lines[index];
      const area =
        line && line.formulaA.trim() === "" && line.formulaB.trim() !== ""
          ? "formulaB"
          : "formulaA";
      setCalcFocus({ setId: first.setId, area, index });
      setErrorJump((tick) => tick + 1);
      setWarnedKey(errorKey);
      setMessage(
        `計算式の誤りが${calcResult.errors.length}件あります（${first.message}）。誤りの計算式へカーソルを移しました。直さずに閉じるときは、もう一度押してください`,
      );
      return;
    }
    void (async () => {
      await save();
      onBack();
    })();
  }, [calcResult.errors, lower, onBack, warnedKey, save]);

  const addPit = useCallback(() => {
    changePits((current) => {
      const last = current[current.length - 1];
      return renumber([
        ...current,
        {
          id: newId("pit"),
          symbol: pitSymbol(current.length),
          x: last?.x ?? 4,
          y: last?.y ?? 4,
          depth: last?.depth ?? row.ceilingHeight ?? 1,
          depthManual: last?.depthManual,
          direction: "right",
          gap: last?.gap ?? DEFAULT_PIT_GAP,
        },
      ]);
    });
  }, [changePits, row.ceilingHeight]);

  /**
   * なぞった図（実寸mの点）をピットの形にする。
   * 「選」にチェックが1つだけあるときはそのピットの形を直し、無いときは新しいピットを足す。
   */
  /** 「選」が1つだけのとき、なぞりで形を直すピット */
  const tracePick = useMemo(
    () =>
      picked.length === 1
        ? (pits.find((pit) => pit.id === picked[0]) ?? null)
        : null,
    [picked, pits],
  );

  const applyTrace = useCallback(
    (
      points: { x: number; y: number }[],
      pixels: { x: number; y: number }[],
      /** 下敷きの図面の左上が図の中で置かれている場所（動かした分。なぞった形もその分だけずらして置く） */
      shift: { x: number; y: number },
    ) => {
      const target = picked.length === 1 ? picked[0] : null;
      const origin = {
        x: Math.min(...points.map((point) => point.x)) + shift.x,
        y: Math.min(...points.map((point) => point.y)) + shift.y,
      };
      const id =
        target !== null && pits.some((pit) => pit.id === target)
          ? target
          : newId("pit");
      changePits((current) => {
        const index = current.findIndex((pit) => pit.id === id);
        if (index >= 0)
          return current.map((pit, at) =>
            at === index
              ? placeTracedPit(
                  current.slice(0, index),
                  setPitPoints(pit, points),
                  origin,
                )
              : pit,
          );
        const last = current[current.length - 1];
        const made: PitShape = {
          id,
          symbol: pitSymbol(current.length),
          x: 4,
          y: 4,
          depth: last?.depth ?? row.ceilingHeight ?? 1,
          depthManual: last?.depthManual,
          direction: "right",
          gap: last?.gap ?? DEFAULT_PIT_GAP,
        };
        return renumber([
          ...current,
          placeTracedPit(current, setPitPoints(made, points), origin),
        ]);
      });
      setTraced((current) => [
        ...current.filter((shape) => shape.id !== id),
        { id, points: pixels },
      ]);
      // 次のピットは白紙からなぞる（図面と縮尺はそのまま）
      setTrace((current) => ({ ...current, points: [] }));
    },
    [changePits, picked, pits, row.ceilingHeight],
  );

  /** Ｌ型・コ型で欠いた所へ、ぴったり収まる四角のピットを足す */
  const addNotchPit = useCallback(
    (id: string) => {
      changePits((current) => {
        const base = current.find((pit) => pit.id === id);
        const notch = base ? pitNotch(base, notchGap) : null;
        if (!base || !notch) return current;
        return renumber([
          ...current,
          {
            id: newId("pit"),
            symbol: pitSymbol(current.length),
            x: notch.x,
            y: notch.y,
            depth: base.depth,
            depthManual: base.depthManual,
            direction: "free",
            gap: base.gap,
            baseId: base.id,
            offsetX: notch.offsetX,
            offsetY: notch.offsetY,
          },
        ]);
      });
      setMessage(
        `欠いた所に□の${pitWord}を足しました（すき間 ${formatNumber(notchGap, 2)}m・Ｌ型は2方・コ型は3方）`,
      );
    },
    [changePits, notchGap],
  );

  const removePit = useCallback(
    (id: string) => {
      planHistory.push(planNow);
      setPits(renumber(planNow.pits.filter((pit) => pit.id !== id)));
      setBeams(planNow.beams.filter((beam) => beam.pitId !== id));
    },
    [planHistory, planNow],
  );

  const editPit = useCallback(
    (id: string, values: Partial<PitShape>) => {
      changeShapes([id], (pit) => ({ ...pit, ...values }));
    },
    [changeShapes],
  );

  /**
   * Ｐ記号クリック：入れる先のセットの部位に合わせた記号を計算式へ入れる。
   * 床＝FA*／壁＝WA*／梁型＝GA*／天井＝CA*（式にカーソルが無いときはコピー）
   */
  const useSymbol = useCallback(
    (symbol: string) => {
      const target = calcFocus;
      if (!target || target.area === "detail") {
        void navigator.clipboard.writeText(symbol);
        setMessage(`${symbol} をコピーしました（計算式に貼り付けられます）`);
        return;
      }
      setLower((current) =>
        current.map((each) =>
          each.id !== target.setId
            ? each
            : {
                ...each,
                lines: each.lines.map((line, lineIndex) =>
                  lineIndex !== target.index
                    ? line
                    : target.area === "formulaA"
                      ? { ...line, formulaA: line.formulaA + symbol }
                      : { ...line, formulaB: line.formulaB + symbol },
                ),
              },
        ),
      );
      setMessage(`${symbol} を計算式に入れました`);
      // 入れたあと式の欄にカーソルを戻す（「-」→記号→「-」→記号と続けて打てるように）
      window.setTimeout(() => {
        const input = document.querySelector<HTMLInputElement>(
          `input[data-jump="${target.setId}|${target.area}|${target.index}"]`,
        );
        if (!input) return;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }, 0);
    },
    [calcFocus],
  );

  /** 梁の1本（高い梁で分かれた区間）を消す。全部消したら梁ごと消す */
  const removeBeamSegment = useCallback(
    (id: string, index: number) => {
      changeBeams((current) =>
        current.flatMap((beam) => {
          if (beam.id !== id) return [beam];
          const removed = [...(beam.removed ?? []), index];
          const pit = pits.find((each) => each.id === beam.pitId);
          const next = { ...beam, removed };
          if (pit && beamSegments(pit, next, current).length === 0) return [];
          return [next];
        }),
      );
    },
    [changeBeams, pits],
  );

  const editBeam = useCallback(
    (id: string, values: Partial<PitBeam>) => {
      changeBeams((current) =>
        current.map((beam) => (beam.id === id ? { ...beam, ...values } : beam)),
      );
    },
    [changeBeams],
  );

  /** ピット間（基礎梁）を直す（直す前を図の履歴に積む） */
  const changeWalls = useCallback(
    (update: (current: PitWall[]) => PitWall[]) => {
      planHistory.push(planNow);
      setWalls(update(planNow.walls));
    },
    [planHistory, planNow],
  );

  /**
   * ピット間をクリックしたら、いちばん近いピットの壁から
   * 向かい合うピットの壁へ垂直に印を付ける。
   */
  const placeWall = useCallback(
    (at: { x: number; y: number }) => {
      const link = pitGapLink(plan.rects, pits, at);
      if (link === null) {
        setMessage(
          `${pitWord}と${pitWord}の間（すき間）をクリックしてください`,
        );
        return;
      }
      const length = Math.hypot(
        link.to.x - link.from.x,
        link.to.y - link.from.y,
      );
      if (length < 0.01) {
        setMessage(
          `${pitWord}のすき間がありません（${pitWord}の間をあけてください）`,
        );
        return;
      }
      changeWalls((current) => [
        ...current,
        {
          id: newId("wall"),
          x1: link.from.x,
          y1: link.from.y,
          x2: link.to.x,
          y2: link.to.y,
          width: wallWidth,
          color: wallColor,
        },
      ]);
      setMessage(
        `${pitWord}間に印を付けました（長さ ${Math.round(length * 1000)}mm → 集計は ${groupLengthMm(
          length * 1000,
          wallStep,
        )}mm）`,
      );
    },
    [changeWalls, pits, plan.rects, wallColor, wallStep, wallWidth],
  );

  /** ピット間を消す（付いている人通口・スリーブも消す） */
  const removeWall = useCallback(
    (id: string) => {
      planHistory.push(planNow);
      setWalls(planNow.walls.filter((wall) => wall.id !== id));
      setSleeves(planNow.sleeves.filter((sleeve) => sleeve.wallId !== id));
    },
    [planHistory, planNow],
  );

  /** 選んだ角（複数可）を上下左右へまとめて動かす（右・下がプラス） */
  const moveCorner = useCallback(
    (dx: number, dy: number) => {
      if (corners.length === 0) {
        setMessage("図の角（○印）を選んでから↑↓→←を押してください");
        return;
      }
      const ids = corners.map((each) => each.pitId);
      changeShapes(ids, (pit) =>
        movePitCorners(
          pit,
          corners
            .filter((each) => each.pitId === pit.id)
            .map((each) => each.index),
          dx,
          dy,
        ),
      );
      setMessage(
        `角${corners.length}か所を 横${formatNumber(dx, 2)}／縦${formatNumber(dy, 2)} 動かしました`,
      );
    },
    [changeShapes, corners],
  );

  /** 辺の近くをクリックしたら、その場所へ角を足す */
  const addCorner = useCallback(
    (pitId: string, x: number, y: number) => {
      const target = pits.find((pit) => pit.id === pitId);
      if (!target) return;
      const added = addPitCorner(target, { x, y });
      let index = 0;
      let best = Number.POSITIVE_INFINITY;
      pitPolygon(added).forEach((point, at) => {
        const distance = Math.hypot(x - point.x, y - point.y);
        if (distance < best) {
          best = distance;
          index = at;
        }
      });
      changeShapes([pitId], () => added);
      setCorners([{ pitId, index }]);
      setMessage("角を足しました（X・Yの欄で位置を決められます）");
    },
    [changeShapes, pits],
  );

  /** 選んだ角を消す */
  const dropCorner = useCallback(() => {
    if (corners.length === 0) {
      setMessage("図の角（○印）を選んでから押してください");
      return;
    }
    changeShapes(
      corners.map((each) => each.pitId),
      (pit) =>
        corners
          .filter((each) => each.pitId === pit.id)
          .map((each) => each.index)
          .sort((a, b) => b - a)
          .reduce((shape, index) => removePitCorner(shape, index), pit),
    );
    setCorners([]);
    setMessage("角を消しました");
  }, [changeShapes, corners]);

  /** 選んだ角のピットを四角に戻す */
  const resetShape = useCallback(() => {
    if (corners.length === 0) {
      setMessage("図の角（○印）を選んでから押してください");
      return;
    }
    changeShapes(
      corners.map((each) => each.pitId),
      (pit) => rectanglePit(pit),
    );
    setCorners([]);
    setMessage("四角に戻しました");
  }, [changeShapes, corners]);

  /** 選んだ角を、はじめに選んだ角と同じ通り（たて・よこ）にそろえる */
  const alignCorners = useCallback(
    (axis: "x" | "y") => {
      if (corners.length < 2) {
        setMessage("そろえる角を2か所以上選んでください");
        return;
      }
      const at = (place: { pitId: string; index: number }): number | null => {
        const rect = plan.rects.find((one) => one.id === place.pitId);
        const pit = pits.find((one) => one.id === place.pitId);
        const point = pit ? pitPolygon(pit)[place.index] : undefined;
        if (!rect || !point) return null;
        return axis === "x" ? rect.left + point.x : rect.top + point.y;
      };
      const target = at(corners[0]);
      if (target === null) return;
      changeShapes(
        corners.map((each) => each.pitId),
        (pit) => {
          const rect = plan.rects.find((one) => one.id === pit.id);
          if (!rect) return pit;
          return alignPitCorners(
            pit,
            corners
              .filter((each) => each.pitId === pit.id)
              .map((each) => each.index),
            axis,
            target - (axis === "x" ? rect.left : rect.top),
          );
        },
      );
      setMessage(
        axis === "x"
          ? `角${corners.length}か所を たて一直線 にそろえました`
          : `角${corners.length}か所を よこ一直線 にそろえました`,
      );
    },
    [changeShapes, corners, pits, plan.rects],
  );

  /** 選んだ1つの角の位置（X・Y）を数字で決める */
  const placeCorner = useCallback(
    (values: { x?: number; y?: number }) => {
      if (corners.length !== 1) return;
      const place = corners[0];
      changeShapes([place.pitId], (pit) => {
        const point = pitPolygon(pit)[place.index];
        if (!point) return pit;
        return setPitCorner(pit, place.index, {
          x: values.x ?? point.x,
          y: values.y ?? point.y,
        });
      });
      setMessage("角の位置を決めました");
    },
    [changeShapes, corners],
  );

  /** 図の中をクリックすると、そのピットへ梁を置く（長さは当たる壁まで自動） */
  const placeBeam = useCallback(
    (pitId: string, ratio: number) => {
      changeBeams((current) => [
        ...current,
        {
          id: newId("beam"),
          pitId,
          axis: beamAxis,
          width: beamWidth,
          height: beamHeight,
          position: Math.min(Math.max(ratio, 0), 1),
        },
      ]);
    },
    [beamAxis, beamHeight, beamWidth, changeBeams],
  );

  /** 壁（辺）をクリックして、その壁に沿う梁を置く（斜めの壁にも付く） */
  const placeEdgeBeam = useCallback(
    (pitId: string, at: { x: number; y: number }) => {
      const pit = pits.find((each) => each.id === pitId);
      const edge = pit ? nearestPitEdge(pit, at) : null;
      if (!pit || !edge) return;
      changeBeams((current) => [
        ...current,
        {
          id: newId("beam"),
          pitId,
          axis: "E",
          edge: edge.index,
          width: beamWidth,
          height: beamHeight,
          position: 0,
        },
      ]);
      setMessage(
        `${pit.symbol} の壁に沿う梁を置きました（長さ ${formatNumber(edge.length, 2)}m）`,
      );
    },
    [beamHeight, beamWidth, changeBeams, pits],
  );

  /** 壁⇄柱 で、壁（辺）を選ぶ／外す */
  const toggleEdge = useCallback(
    (pitId: string, at: { x: number; y: number }) => {
      const pit = pits.find((each) => each.id === pitId);
      const edge = pit ? nearestPitEdge(pit, at) : null;
      if (!pit || !edge) return;
      setPickedEdges((current) => {
        const on = current.some(
          (each) => each.pitId === pitId && each.index === edge.index,
        );
        const next = on
          ? current.filter(
              (each) => each.pitId !== pitId || each.index !== edge.index,
            )
          : [...current, { pitId, index: edge.index }];
        setMessage(`選んでいる壁 ${next.length}本（選んだら「✓ 柱にする」）`);
        return next;
      });
    },
    [pits],
  );

  /** 選んだ壁（辺）をまとめて柱にする／壁に戻す */
  const applyPickedEdges = useCallback(
    (column: boolean) => {
      if (pickedEdges.length === 0) {
        setMessage("図の壁をクリックして選んでから押してください");
        return;
      }
      const count = pickedEdges.length;
      changePits((current) =>
        current.map((pit) =>
          setPitColumns(
            pit,
            pickedEdges
              .filter((each) => each.pitId === pit.id)
              .map((each) => each.index),
            column,
          ),
        ),
      );
      setPickedEdges([]);
      setMessage(`${count}本を「${column ? "柱" : "壁"}」にしました`);
    },
    [changePits, pickedEdges],
  );

  /** 選んだピットを、はじめに選んだピットの辺にそろえる */
  const alignPicked = useCallback(
    (side: PitAlignSide) => {
      if (picked.length < 2) {
        setMessage(`そろえる${pitWord}を「選」で2つ以上選んでください`);
        return;
      }
      planHistory.push(planNow);
      const next = alignPits(pits, picked, side);
      setPits(keepPitPlaces(pits, next, picked));
      const label =
        side === "left"
          ? "左の辺"
          : side === "right"
            ? "右の辺"
            : side === "top"
              ? "上の辺"
              : "下の辺";
      setMessage(
        `選んだ ${picked.length} つの${pitWord}を、はじめのＰの${label}にそろえました`,
      );
    },
    [picked, pits, planHistory, planNow],
  );

  const drawing = (
    <div className="pit-drawing">
      {plan.rects.length === 0 &&
      underlayTool.boxes.every((box) => box === null) ? (
        <p className="empty">
          「＋ ${pitWord}追加」でＰ1から順に四角を作ります（1個目が基準）
        </p>
      ) : (
        <svg
          viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
          className={`pit-plan ${underlayTool.svgClass}`}
          onClick={(event) => {
            if (printMode) return;
            if (underlayTool.onSvgClick(event)) return;
            if (planMode !== "wall") return;
            placeWall(
              svgPoint(event.currentTarget, event.clientX, event.clientY),
            );
          }}
          onPointerDown={printMode ? undefined : underlayTool.onPointerDown}
          onPointerMove={underlayTool.onPointerMove}
          onPointerUp={underlayTool.onPointerUp}
        >
          <UnderlayImage u={underlayTool} />
          {plan.rects.map((rect) => (
            <g key={rect.id}>
              <polygon
                points={plan.outlines[rect.id] ?? ""}
                className="pit-rect"
                onClick={(event) => {
                  if (printMode || underlayTool.mode !== "off") return;
                  if (planMode === "wall" || planMode === "none") return;
                  const box = event.currentTarget.getBoundingClientRect();
                  if (
                    planMode === "shape" ||
                    planMode === "column" ||
                    beamAxis === "E"
                  ) {
                    const svg = event.currentTarget.ownerSVGElement;
                    if (!svg) return;
                    const at = svgPoint(svg, event.clientX, event.clientY);
                    const px = at.x - rect.left;
                    const py = at.y - rect.top;
                    if (planMode === "shape") addCorner(rect.id, px, py);
                    else if (planMode === "column")
                      toggleEdge(rect.id, { x: px, y: py });
                    else placeEdgeBeam(rect.id, { x: px, y: py });
                    return;
                  }
                  const ratio =
                    beamAxis === "X"
                      ? (event.clientY - box.top) / box.height
                      : (event.clientX - box.left) / box.width;
                  placeBeam(rect.id, ratio);
                }}
              />
            </g>
          ))}
          {[...plan.beams]
            .sort((a, b) => a.height - b.height)
            .flatMap((beam) =>
              beam.segments.map((segment, index) =>
                beam.line ? (
                  <line
                    key={`${beam.id}-${index}`}
                    x1={beam.line.x1}
                    y1={beam.line.y1}
                    x2={beam.line.x2}
                    y2={beam.line.y2}
                    strokeWidth={beam.width}
                    className="pit-beam-line"
                  />
                ) : (
                  <rect
                    key={`${beam.id}-${index}`}
                    x={
                      beam.axis === "X"
                        ? beam.left + segment.from
                        : beam.left - beam.width / 2
                    }
                    y={
                      beam.axis === "X"
                        ? beam.top - beam.width / 2
                        : beam.top + segment.from
                    }
                    width={
                      beam.axis === "X" ? segment.to - segment.from : beam.width
                    }
                    height={
                      beam.axis === "X" ? beam.width : segment.to - segment.from
                    }
                    className="pit-beam"
                  />
                ),
              ),
            )}
          {/* 柱にした壁・選んでいる壁を色分けして出す */}
          {plan.rects.flatMap((rect) => {
            const pit = pits.find((each) => each.id === rect.id);
            if (!pit) return [];
            return pitEdges(pit).flatMap((line) => {
              const on = (pit.columns ?? []).includes(line.index);
              const pick = pickedEdges.some(
                (each) => each.pitId === rect.id && each.index === line.index,
              );
              if (!on && !pick) return [];
              return [
                <line
                  key={`kind-${rect.id}-${line.index}`}
                  x1={rect.left + line.from.x}
                  y1={rect.top + line.from.y}
                  x2={rect.left + line.to.x}
                  y2={rect.top + line.to.y}
                  className={pick ? "pit-edge-picked" : "pit-edge-column"}
                />,
              ];
            });
          })}
          {/* ピット間（基礎梁）。幅ごとに色を分けて出す。下の太い透明線はクリックしやすくするため */}
          {walls.map((wall) => (
            <g
              key={wall.id}
              className={`pit-wall${hoverWallId === wall.id ? " hover" : ""}`}
              onMouseEnter={() => setHoverWallId(wall.id)}
              onMouseLeave={() =>
                setHoverWallId((current) =>
                  current === wall.id ? null : current,
                )
              }
              onClick={(event) => {
                if (printMode || planMode !== "wall") return;
                event.stopPropagation();
                removeWall(wall.id);
                setMessage(
                  `${pitWord}間の印を消しました（［↶ 戻る］で戻せます）`,
                );
              }}
            >
              <line
                x1={wall.x1}
                y1={wall.y1}
                x2={wall.x2}
                y2={wall.y2}
                stroke="transparent"
                strokeWidth={Math.max(wall.width, 0.5)}
                strokeLinecap="butt"
              />
              <line
                x1={wall.x1}
                y1={wall.y1}
                x2={wall.x2}
                y2={wall.y2}
                stroke={wall.color}
                strokeWidth={wall.width}
                strokeLinecap="butt"
                opacity={hoverWallId === wall.id ? 1 : 0.7}
              />
            </g>
          ))}
          {plan.rects.map((rect) => {
            const pit = pits.find((each) => each.id === rect.id);
            const at = pit
              ? pitLabelPoint(pit)
              : { x: rect.x / 2, y: rect.y / 2 };
            return (
              <g key={`label-${rect.id}`}>
                <text
                  x={rect.left + at.x}
                  y={rect.top + at.y}
                  className="pit-label"
                >
                  {rect.symbol}
                </text>
                <text
                  x={rect.left + at.x}
                  y={rect.top + at.y + 0.45}
                  className="pit-size"
                >
                  {`X=${formatNumber(rect.x, 2)} Y=${formatNumber(rect.y, 2)}`}
                </text>
              </g>
            );
          })}
          {!printMode &&
            planMode === "shape" &&
            plan.rects.flatMap((rect) => {
              const pit = pits.find((each) => each.id === rect.id);
              if (!pit) return [];
              const size = Math.max(plan.width, plan.height) / 70;
              return pitPolygon(pit).map((point, index) => (
                <circle
                  key={`${rect.id}-${index}`}
                  cx={rect.left + point.x}
                  cy={rect.top + point.y}
                  r={size}
                  className={
                    corners.some(
                      (each) => each.pitId === rect.id && each.index === index,
                    )
                      ? "pit-corner on"
                      : "pit-corner"
                  }
                  onClick={(event) => {
                    event.stopPropagation();
                    setCorners((current) => {
                      const on = current.some(
                        (each) =>
                          each.pitId === rect.id && each.index === index,
                      );
                      const next = on
                        ? current.filter(
                            (each) =>
                              each.pitId !== rect.id || each.index !== index,
                          )
                        : [...current, { pitId: rect.id, index }];
                      setMessage(
                        on
                          ? `${rect.symbol} の角を外しました（選んでいる角 ${next.length}か所）`
                          : `${rect.symbol} の角を選びました（選んでいる角 ${next.length}か所・↑↓→←でまとめて動きます）`,
                      );
                      return next;
                    });
                  }}
                />
              ));
            })}
          {!printMode && (
            <UnderlayScaleMarks
              u={underlayTool}
              span={Math.max(view.width, view.height)}
            />
          )}
        </svg>
      )}
    </div>
  );

  const wallTables = (
    <table className="grid pit-wall-tally">
      <thead>
        <tr>
          <th></th>
          {wallTable.lengths.map((length) => (
            <th
              className="num"
              key={length}
              title={`長さ ${length}mm 以下（${wallStep}mmごとに切り上げ）の本数`}
            >
              {`〜${length}`}
            </th>
          ))}
          <th className="num">計</th>
        </tr>
      </thead>
      <tbody>
        {wallTable.rows.length === 0 ? (
          <tr>
            <td colSpan={2}>
              「＝
              {pitWord}間」で{pitWord}
              のすき間をクリックすると、ここに種類（線色）＋A・B別×長さ別の本数が出ます
            </td>
          </tr>
        ) : (
          wallTable.rows.map((row, index) => {
            const kind =
              sleeveKinds[
                PIT_MARK_COLORS.findIndex((each) => each.color === row.color)
              ];
            return (
              <tr key={row.color}>
                <td>
                  <span
                    className="kind-chip"
                    style={{ background: row.color }}
                  />
                  {kind?.name ?? "線色"}
                </td>
                {row.counts.map((count, column) => (
                  <td
                    className="num symbol"
                    key={wallTable.lengths[column]}
                    title="クリックで計算式へ（この種類・この長さの本数）"
                    onClick={() =>
                      useSymbol(`MN${index + 1}L${wallTable.lengths[column]}`)
                    }
                  >
                    {count === 0 ? "" : count}
                  </td>
                ))}
                <td
                  className="num symbol"
                  title="クリックで計算式へ（この種類の合計本数）"
                  onClick={() => useSymbol(`MN${index + 1}`)}
                >
                  {row.total}
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );

  /** ピット間を１本ずつ（表の行にマウスを置くと図の線が濃くなり、［消す］でその1本だけ消す） */
  const wallList = (
    <table className="grid pit-wall-list">
      <thead>
        <tr>
          <th>No</th>
          <th>種類（線色）</th>
          <th>太さ</th>
          <th className="num">長さ(m)</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {walls.map((wall, index) => {
          const kind =
            sleeveKinds[
              PIT_MARK_COLORS.findIndex((each) => each.color === wall.color)
            ];
          return (
            <tr
              key={wall.id}
              className={hoverWallId === wall.id ? "hover" : ""}
              onMouseEnter={() => setHoverWallId(wall.id)}
              onMouseLeave={() =>
                setHoverWallId((current) =>
                  current === wall.id ? null : current,
                )
              }
            >
              <td className="num row-number no-calc-scale">{index + 1}</td>
              <td>
                <span
                  className="kind-chip"
                  style={{ background: wall.color }}
                />
                {kind?.name ?? "線色"}
              </td>
              <td>{pitWallSizeLabel(wall.width)}</td>
              <td className="num">
                <input
                  key={`${wall.id}:${wall.length ?? "auto"}`}
                  className={`num${typeof wall.length === "number" ? " manual" : ""}`}
                  type="number"
                  step="0.01"
                  min="0"
                  defaultValue={
                    typeof wall.length === "number"
                      ? formatNumber(wall.length / 1000, 2)
                      : ""
                  }
                  placeholder={formatNumber(pitWallSpan(wall), 2)}
                  title={`長さを数字で直せます（まとめ表にだけ反映。空欄にすると図の間隔 ${formatNumber(
                    pitWallSpan(wall),
                    2,
                  )}m に戻ります）`}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      (event.target as HTMLInputElement).blur();
                    }
                  }}
                  onBlur={(event) => {
                    const text = event.target.value.trim();
                    if (text === "") {
                      if (typeof wall.length === "number") {
                        changeWalls((current) =>
                          current.map((each) => {
                            if (each.id !== wall.id) return each;
                            const { length: _manual, ...rest } = each;
                            return rest;
                          }),
                        );
                        setMessage(
                          `${pitWord}間 No.${index + 1} の長さを図の間隔（${formatNumber(
                            pitWallSpan(wall),
                            2,
                          )}m）に戻しました`,
                        );
                      }
                      return;
                    }
                    const mm = Math.round(Number(text) * 1000);
                    if (!(mm > 0)) {
                      setMessage("長さは0より大きい数字で入れてください");
                      return;
                    }
                    if (wall.length === mm) return;
                    changeWalls((current) =>
                      current.map((each) =>
                        each.id === wall.id ? { ...each, length: mm } : each,
                      ),
                    );
                    setMessage(
                      `${pitWord}間 No.${index + 1} の長さを ${formatNumber(
                        mm / 1000,
                        2,
                      )}m に直しました（まとめ表にだけ反映。空欄で自動に戻ります）`,
                    );
                  }}
                />
              </td>
              <td>
                <button
                  type="button"
                  title="この1本だけ消します（［↶ 戻る］で戻せます）"
                  onClick={() => {
                    removeWall(wall.id);
                    setHoverWallId(null);
                    setMessage(
                      `${pitWord}間 No.${index + 1} を消しました（［↶ 戻る］で戻せます）`,
                    );
                  }}
                >
                  消す
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const quantityTable = (
    <table className="grid pit-quantities">
      <thead>
        <tr>
          <th>記号</th>
          {PIT_QUANTITY_COLUMNS.map((column) => (
            <th className="num quantity-header" key={column.field}>
              <span className="quantity-header-label">{column.label}</span>
              <span className="quantity-header-symbol">{column.symbol}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr className="pit-total">
          <td>ＰＡ</td>
          {PIT_QUANTITY_COLUMNS.map((column) => {
            const symbol = column.totalSymbol;
            return symbol ? (
              <td
                className="num quantity-symbol"
                key={column.field}
                onClick={() => useSymbol(symbol)}
                title={`クリックで計算式へ（${symbol}）`}
              >
                {formatNumber(total[column.field], 2)}
              </td>
            ) : (
              <td className="num" key={column.field}></td>
            );
          })}
        </tr>
        {quantities.map((quantity, index) => (
          <tr key={quantity.id}>
            <td>{quantity.symbol}</td>
            {PIT_QUANTITY_COLUMNS.map((column) => {
              const symbol = `${column.symbol}${index + 1}`;
              return (
                <td
                  className="num quantity-symbol"
                  key={column.field}
                  onClick={() => useSymbol(symbol)}
                  title={`クリックで計算式へ（${symbol}）`}
                >
                  {formatNumber(quantity[column.field], 2)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );

  const pitWallsSection = (
    <section className="pit-walls">
      <div className="section-bar">
        <h3>{pitWord}間（種類＝線の色）</h3>
        <label title="表の長さをまとめる単位を選びます">
          長さのまとめ
          <select
            value={wallStep}
            onChange={(e) => setWallStep(Number(e.target.value))}
          >
            {PIT_LENGTH_STEPS.map((step) => (
              <option key={step} value={step}>
                {step}mmごと
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="pit-wall-tables">
        {wallTables}
        {walls.length > 0 && wallList}
      </div>
    </section>
  );

  if (printMode)
    return (
      <CalcPrintSheet
        title={`${sheetName}　${project.managementNo} ${project.name}　${roomName || "（名称なし）"}`}
        upper={
          <div className="pit-print-upper">
            {drawing}
            {quantityTable}
            {walls.length > 0 && wallTables}
          </div>
        }
        sets={lower}
        result={calcResult}
      />
    );

  return (
    <div className="room-sheet-page pit-sheet-page" ref={pageRef}>
      <div className="toolbar" ref={toolbarRef}>
        <button type="button" onClick={closePage}>
          ← 部位別入力表へ
        </button>
        <h2>{sheetName}</h2>
        <span className="project">
          {project.managementNo} {roomName || "（名称なし）"}
        </span>
        <label className="grow">
          備考
          <input
            lang="ja"
            key={`note-${sheet?.id ?? "new"}`}
            defaultValue={note}
            onBlur={(e) => setNote(e.target.value)}
          />
        </label>
        <button type="button" onClick={() => void save()}>
          💾 保存
        </button>
        <button
          type="button"
          title="建具表を別の窓で開きます。この窓を左半分、建具表を右半分にします（建具表で保存すると、この計算書にもすぐ反映します）"
          onClick={() => void window.sekisan.openFittingsWindow(project.id)}
        >
          🚪 建具表を横に開く
        </button>
        <span className="status">{message}</span>
      </div>

      <div
        className={expanded ? "pit-upper expanded" : "pit-upper"}
        style={expanded ? undefined : { height: `${visibleUpperHeight}px` }}
      >
        <div className="pit-side">
          <section className="pit-list">
            <div className="section-bar">
              <h3>
                {pitWord}（Ｐ1が基準・深さだけ手入力・数量は自動）
                <span
                  className="ceiling-height"
                  title="部位別入力表の天井高さ。深さはこの値にそろいます（深さを書き換えたピットはそのまま）"
                >
                  　天井高さ（部位別入力表）
                  {row.ceilingHeight === null
                    ? "－"
                    : formatNumber(row.ceilingHeight, 2)}
                </span>
              </h3>
              <label title="「□を作る」で、欠いた所の内側に空けるすき間（Ｌ型は2方・コ型は3方）">
                □のすき間（m）
                <input
                  data-half="1"
                  className="num"
                  defaultValue={notchGap}
                  onBlur={(e) => setNotchGap(parseNumber(e.target.value) ?? 0)}
                />
              </label>
              <button type="button" onClick={addPit}>
                ＋ {pitWord}追加
              </button>
              <span className="status">
                そろえ（「選」を2つ以上・はじめのＰに合わせます）
              </span>
              <button
                type="button"
                title="選んだ四角の左の辺を一直線にします"
                disabled={picked.length < 2}
                onClick={() => alignPicked("left")}
              >
                左でそろえる
              </button>
              <button
                type="button"
                title="選んだ四角の右の辺を一直線にします（Ｘ通りに合わせるとき）"
                disabled={picked.length < 2}
                onClick={() => alignPicked("right")}
              >
                右でそろえる
              </button>
              <button
                type="button"
                title="選んだ四角の上の辺を一直線にします"
                disabled={picked.length < 2}
                onClick={() => alignPicked("top")}
              >
                上でそろえる
              </button>
              <button
                type="button"
                title="選んだ四角の下の辺を一直線にします"
                disabled={picked.length < 2}
                onClick={() => alignPicked("bottom")}
              >
                下でそろえる
              </button>
              <button
                type="button"
                disabled={picked.length === 0}
                onClick={() => setPicked([])}
              >
                選び直す
              </button>
            </div>
            <table className="grid">
              <thead>
                <tr>
                  <th title={`まとめてそろえる${pitWord}を選びます`}>選</th>
                  <th>記号</th>
                  <th className="num">X（m）</th>
                  <th className="num">Y（m）</th>
                  <th className="num">深さ（m）</th>
                  <th>形</th>
                  <th>欠く所</th>
                  <th className="num">欠きX（m）</th>
                  <th className="num">欠きY（m）</th>
                  <th className="num">欠き位置（m）</th>
                  <th>基準</th>
                  <th>置き方</th>
                  <th>そろえ／Y位置</th>
                  <th className="num">すき間／X位置</th>
                  {PIT_LIST_QUANTITY_COLUMNS.map((column) => (
                    <th className="num quantity-header" key={column.field}>
                    <span className="quantity-header-label">{column.label}</span>
                    <span className="quantity-header-symbol">{column.symbol}</span>
                    </th>
                  ))}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr className="pit-total">
                  <td></td>
                  <td
                    className="symbol"
                    onClick={() => useSymbol("PA")}
                    title={`全部の${pitWord}の合計。クリックで計算式へ（部位で中身が変わります）`}
                  >
                    ＰＡ
                  </td>
                  <td colSpan={12}>合計（全{pitWord}）</td>
                  {PIT_LIST_QUANTITY_COLUMNS.map((column) => {
                    const symbol = column.totalSymbol;
                    return symbol ? (
                      <td
                        className="num quantity-symbol"
                        key={column.field}
                        onClick={() => useSymbol(symbol)}
                        title={`クリックで計算式へ（${symbol}）`}
                      >
                        {formatNumber(total[column.field], 2)}
                      </td>
                    ) : (
                      <td className="num" key={column.field}></td>
                    );
                  })}
                  <td></td>
                </tr>
                {pits.map((pit, index) => (
                  <tr key={pit.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={picked.includes(pit.id)}
                        onChange={() =>
                          setPicked((current) =>
                            current.includes(pit.id)
                              ? current.filter((each) => each !== pit.id)
                              : [...current, pit.id],
                          )
                        }
                      />
                    </td>
                    <td
                      className="symbol"
                      onClick={() => useSymbol(pitFormulaSymbol(index))}
                      title="クリックで計算式へ（部位で中身が変わります）"
                    >
                      {pit.symbol}
                    </td>
                    <td className="num">
                      {pit.points ? (
                        formatNumber(pit.x, 2)
                      ) : (
                        <input
                          data-half="1"
                          className="num"
                          defaultValue={pit.x}
                          key={`x-${pit.id}-${pit.x}`}
                          onBlur={(e) =>
                            editPit(pit.id, {
                              x: parseNumber(e.target.value) ?? 0,
                            })
                          }
                        />
                      )}
                    </td>
                    <td className="num">
                      {pit.points ? (
                        formatNumber(pit.y, 2)
                      ) : (
                        <input
                          data-half="1"
                          className="num"
                          defaultValue={pit.y}
                          key={`y-${pit.id}-${pit.y}`}
                          onBlur={(e) =>
                            editPit(pit.id, {
                              y: parseNumber(e.target.value) ?? 0,
                            })
                          }
                        />
                      )}
                    </td>
                    <td className="num">
                      <input
                        data-half="1"
                        className="num"
                        defaultValue={pit.depth}
                        key={`d-${pit.id}-${pit.depth}`}
                        title="空欄は部位別入力表の天井高さにそろいます。書き換えるとそのまま（消すと天井高さに戻ります）"
                        onBlur={(e) => {
                          const parsed = parseNumber(e.target.value);
                          editPit(
                            pit.id,
                            parsed === null
                              ? {
                                  depth: row.ceilingHeight ?? pit.depth,
                                  depthManual: false,
                                }
                              : { depth: parsed, depthManual: true },
                          );
                        }}
                      />
                    </td>
                    <td>
                      {pit.points ? (
                        `自由 ${pitPolygon(pit).length}角`
                      ) : (
                        <select
                          value={pit.kind ?? "rect"}
                          onChange={(e) =>
                            changeShapes([pit.id], (one) =>
                              setPitKind(one, e.target.value as PitKind),
                            )
                          }
                        >
                          <option value="rect">四角</option>
                          <option value="L">Ｌ型</option>
                          <option value="U">コ型</option>
                        </select>
                      )}
                    </td>
                    <td>
                      {pit.points || !pit.kind ? (
                        ""
                      ) : pit.kind === "L" ? (
                        <select
                          value={pit.cutCorner ?? "br"}
                          onChange={(e) =>
                            editPit(pit.id, {
                              cutCorner: e.target.value as PitCorner,
                            })
                          }
                        >
                          <option value="tl">左上</option>
                          <option value="tr">右上</option>
                          <option value="bl">左下</option>
                          <option value="br">右下</option>
                        </select>
                      ) : (
                        <select
                          value={pit.cutSide ?? "bottom"}
                          onChange={(e) =>
                            editPit(pit.id, {
                              cutSide: e.target.value as PitSide,
                            })
                          }
                        >
                          <option value="top">上の辺</option>
                          <option value="bottom">下の辺</option>
                          <option value="left">左の辺</option>
                          <option value="right">右の辺</option>
                        </select>
                      )}
                    </td>
                    <td className="num">
                      {pit.points || !pit.kind ? (
                        ""
                      ) : (
                        <input
                          data-half="1"
                          className="num"
                          key={`cw-${pit.id}-${pit.cutW ?? 0}`}
                          defaultValue={pit.cutW ?? 0}
                          onBlur={(e) =>
                            editPit(pit.id, {
                              cutW: parseNumber(e.target.value) ?? 0,
                            })
                          }
                        />
                      )}
                    </td>
                    <td className="num">
                      {pit.points || !pit.kind ? (
                        ""
                      ) : (
                        <input
                          data-half="1"
                          className="num"
                          key={`cd-${pit.id}-${pit.cutD ?? 0}`}
                          defaultValue={pit.cutD ?? 0}
                          onBlur={(e) =>
                            editPit(pit.id, {
                              cutD: parseNumber(e.target.value) ?? 0,
                            })
                          }
                        />
                      )}
                    </td>
                    <td className="num">
                      {pit.points || pit.kind !== "U" ? (
                        ""
                      ) : (
                        <input
                          data-half="1"
                          className="num"
                          title="欠きの始まり（上の辺・下の辺は左から、左の辺・右の辺は上から）"
                          key={`ca-${pit.id}-${pit.cutAt ?? ""}`}
                          defaultValue={pit.cutAt ?? ""}
                          onBlur={(e) =>
                            editPit(pit.id, {
                              cutAt: parseNumber(e.target.value) ?? undefined,
                            })
                          }
                        />
                      )}
                    </td>
                    <td>
                      {index === 0 ? (
                        "基準（中央）"
                      ) : (
                        <select
                          value={pit.baseId ?? pits[index - 1]?.id ?? ""}
                          onChange={(e) =>
                            editPit(pit.id, { baseId: e.target.value })
                          }
                        >
                          {pits.slice(0, index).map((base) => (
                            <option key={base.id} value={base.id}>
                              {base.symbol}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      {index === 0 ? (
                        ""
                      ) : (
                        <select
                          value={pit.direction}
                          onChange={(e) =>
                            editPit(pit.id, {
                              direction: e.target.value as PitDirection,
                            })
                          }
                        >
                          {DIRECTIONS.map((direction) => (
                            <option key={direction.key} value={direction.key}>
                              {direction.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      {index === 0 ? (
                        ""
                      ) : pit.direction === "free" ? (
                        <input
                          data-half="1"
                          className="num"
                          key={`oy-${pit.id}-${pit.offsetY ?? 0}`}
                          defaultValue={pit.offsetY ?? 0}
                          title={`基準${pitWord}の上からの位置（m）`}
                          onBlur={(e) =>
                            editPit(pit.id, {
                              offsetY: parseNumber(e.target.value) ?? 0,
                            })
                          }
                        />
                      ) : (
                        <select
                          value={pit.align ?? "start"}
                          onChange={(e) =>
                            editPit(pit.id, {
                              align: e.target.value as PitAlign,
                            })
                          }
                        >
                          {(pit.direction === "up" || pit.direction === "down"
                            ? ALIGNS_UPDOWN
                            : ALIGNS_SIDE
                          ).map((align) => (
                            <option key={align.key} value={align.key}>
                              {align.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="num">
                      {index === 0 ? (
                        ""
                      ) : pit.direction === "free" ? (
                        <input
                          data-half="1"
                          className="num"
                          key={`ox-${pit.id}-${pit.offsetX ?? 0}`}
                          defaultValue={pit.offsetX ?? 0}
                          title={`基準${pitWord}の左からの位置（m）`}
                          onBlur={(e) =>
                            editPit(pit.id, {
                              offsetX: parseNumber(e.target.value) ?? 0,
                            })
                          }
                        />
                      ) : (
                        <input
                          data-half="1"
                          className="num"
                          defaultValue={pit.gap}
                          key={`g-${pit.id}-${pit.gap}`}
                          onBlur={(e) =>
                            editPit(pit.id, {
                            gap: parseNumber(e.target.value) ?? DEFAULT_PIT_GAP,
                            })
                          }
                        />
                      )}
                    </td>
                    {PIT_LIST_QUANTITY_COLUMNS.map((column) => {
                      const symbol = `${column.symbol}${index + 1}`;
                      return (
                        <td
                          className="num quantity-symbol"
                          key={column.field}
                          onClick={() => useSymbol(symbol)}
                          title={`クリックで計算式へ（${symbol}）`}
                        >
                        {formatNumber(quantities[index]?.[column.field] ?? 0, 2)}
                        </td>
                      );
                    })}
                    <td>
                      {pitNotch(pit) && (
                        <button
                          type="button"
                          title={`欠いた所に四角の${pitWord}を足します（囲まれる側は「すき間」欄の分だけ離します）`}
                          onClick={() => addNotchPit(pit.id)}
                        >
                          □を作る
                        </button>
                      )}
                      <button type="button" onClick={() => removePit(pit.id)}>
                        削除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="section-bar beam-bar">
              <h3>
                梁型（置いたあとも直せます／高い梁Hで分かれた1本ずつ消せます）
              </h3>
            </div>
            <table className="grid pit-beams">
              <thead>
                <tr>
                  <th>{pitWord}</th>
                  <th>向き</th>
                  <th className="num">梁W（m）</th>
                  <th className="num">梁H（m）</th>
                  <th className="num">位置（m）</th>
                  <th className="num">区間（m）</th>
                  <th className="num">長さ（m）</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {plan.beams.map((beam) => {
                  const pit = pits.find((each) => each.id === beam.pitId);
                  const across = (beam.axis === "X" ? pit?.y : pit?.x) ?? 0;
                  const span = beam.segments.length || 1;
                  return beam.segments.map((segment, order) => (
                    <tr key={`${beam.id}-${segment.index}`}>
                      {order === 0 && (
                        <>
                          <td rowSpan={span}>{beam.symbol}</td>
                          <td rowSpan={span}>
                            {beam.axis === "E" ? (
                              "壁沿い（斜め可）"
                            ) : (
                              <select
                                value={beam.axis}
                                onChange={(e) =>
                                  editBeam(beam.id, {
                                    axis: e.target.value === "Y" ? "Y" : "X",
                                    removed: [],
                                  })
                                }
                              >
                                <option value="X">X方向</option>
                                <option value="Y">Y方向</option>
                              </select>
                            )}
                          </td>
                          <td className="num" rowSpan={span}>
                            <input
                              data-half="1"
                              className="num"
                              key={`bw-${beam.id}-${beam.width}`}
                              defaultValue={beam.width}
                              onBlur={(e) =>
                                editBeam(beam.id, {
                                  width: parseNumber(e.target.value) ?? 0.3,
                                })
                              }
                            />
                          </td>
                          <td className="num" rowSpan={span}>
                            <input
                              data-half="1"
                              className="num"
                              key={`bh-${beam.id}-${beam.height}`}
                              defaultValue={beam.height}
                              onBlur={(e) =>
                                editBeam(beam.id, {
                                  height: parseNumber(e.target.value) ?? 0.6,
                                  removed: [],
                                })
                              }
                            />
                          </td>
                          <td className="num" rowSpan={span}>
                            {beam.axis === "E" ? (
                              "壁の上"
                            ) : (
                              <input
                                data-half="1"
                                className="num"
                                key={`bp-${beam.id}-${beam.position}`}
                                defaultValue={formatNumber(
                                  beam.position * across,
                                  2,
                                )}
                                onBlur={(e) => {
                                  const value = parseNumber(e.target.value);
                                  if (value === null || across <= 0) return;
                                  editBeam(beam.id, {
                                    position: value / across,
                                    removed: [],
                                  });
                                }}
                              />
                            )}
                          </td>
                        </>
                      )}
                      <td className="num">
                        {formatNumber(segment.from, 2)}〜
                        {formatNumber(segment.to, 2)}
                      </td>
                      <td className="num">
                        {formatNumber(segment.to - segment.from, 2)}
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() =>
                            removeBeamSegment(beam.id, segment.index)
                          }
                        >
                          削除
                        </button>
                      </td>
                    </tr>
                  ));
                })}
              </tbody>
            </table>
          </section>

          {pitWallsSection}
        </div>

        <section className="pit-plan-area">
          <div className="section-bar">
            <h3>
              平面図（
              {planMode === "beam"
                ? "梁型入力中：図をクリックで梁型を置く（小窓で方向・Ｗ・Ｈを決めます）"
                : planMode === "column"
                  ? "壁⇄柱中：図の壁をまとめてクリックし、「✓ 柱にする」を押す"
                  : planMode === "wall"
                    ? `${pitWord}間中：${pitWord}のすき間をクリックで印を付ける／印をクリックで消す`
                    : planMode === "shape"
                      ? "形を直す中：○角を選んで↑↓→←で動かす／辺をクリックで角を足す（梁は置けません）"
                      : `ボタンを押して入力に入ります（▭ 梁型入力／＝ ${pitWord}間 など）`}
              ）／全体 {pitCornerCount(pits)}角
            </h3>
            <button
              type="button"
              title={`図（${pitWord}・梁）の直前の変更を取り消します`}
              disabled={!planHistory.canUndo}
              onClick={undoPlan}
            >
              ↶ 戻る
            </button>
            <button
              type="button"
              title="戻した図の変更をやり直します"
              disabled={!planHistory.canRedo}
              onClick={redoPlan}
            >
              ↷ やり直し
            </button>
            <button
              type="button"
              className={planMode === "beam" ? "on" : ""}
              title="図をクリックして梁型を置きます（方向・梁Ｗ・梁Ｈは小窓で決めます）"
              onClick={() => {
                const next = planMode === "beam" ? "none" : "beam";
                setPlanMode(next);
                setCorners([]);
                setPickedEdges([]);
                setMessage(
                  next === "beam"
                    ? "小窓で方向・梁Ｗ・梁Ｈを決めて、図をクリックしてください"
                    : "梁型の入力をやめました",
                );
              }}
            >
              ▭ 梁型入力
            </button>
            <button
              type="button"
              className={planMode === "shape" ? "on" : ""}
              title={
                planMode === "shape"
                  ? "○角を消して、クリックで梁型を置く状態に戻します"
                  : "図の角を動かして台形・Ｌ型・コ型を作ります（梁は置けません）"
              }
              onClick={() => {
                setPlanMode(planMode === "shape" ? "none" : "shape");
                setCorners([]);
                setMessage(
                  planMode === "shape"
                    ? "○角を消しました（クリックで梁型を置けます）"
                    : "形を直します（○角を選んで↑↓→←、辺をクリックで角を足す／この間は梁を置けません）",
                );
              }}
            >
              {planMode === "shape"
                ? "✓ ○角を消して梁入力に戻る"
                : "○ 形を直す"}
            </button>
            <button
              type="button"
              className={planMode === "column" ? "on" : ""}
              title="押してから図の壁をまとめてクリックし、一括で柱（または壁）にします。柱にした分は壁面長さから外れ、柱長さに入ります"
              onClick={() => {
                const next = planMode === "column" ? "none" : "column";
                setPlanMode(next);
                setCorners([]);
                setPickedEdges([]);
                setMessage(
                  next === "column"
                    ? "柱にする壁を図でクリックして選んでください（何本でも）"
                    : "壁⇄柱 をやめました",
                );
              }}
            >
              壁⇄柱
            </button>
            {planMode === "column" && (
              <span className="kind-pick">
                <span>{pickedEdges.length}本選択</span>
                <button
                  type="button"
                  disabled={pickedEdges.length === 0}
                  onClick={() => applyPickedEdges(true)}
                >
                  ✓ 柱にする
                </button>
                <button
                  type="button"
                  disabled={pickedEdges.length === 0}
                  onClick={() => applyPickedEdges(false)}
                >
                  ✓ 壁に戻す
                </button>
                <button
                  type="button"
                  disabled={pickedEdges.length === 0}
                  onClick={() => setPickedEdges([])}
                >
                  選び直す
                </button>
              </span>
            )}
            <button
              type="button"
              className={planMode === "wall" ? "on" : ""}
              title={`${pitWord}と${pitWord}の間（基礎梁）に印を付けます。始めと終わりの2回クリックで1本引きます`}
              onClick={() => {
                const next = planMode === "wall" ? "none" : "wall";
                setPlanMode(next);
                setCorners([]);
                setPickedEdges([]);
                setMessage(
                  next === "wall"
                    ? `${pitWord}と${pitWord}の間（すき間）をクリックすると、向かいの${pitWord}壁まで垂直に印を付けます（印をクリックで消せます）`
                    : `${pitWord}間の入力をやめました`,
                );
              }}
            >
              ＝ {pitWord}間
            </button>
            {planMode === "wall" && (
              <span className="kind-pick">
                <label title="図に出す印の太さです（梁のＷと同じ図の表記。集計には使いません）">
                  図の太さ
                  <select
                    value={`${wallWidth}`}
                    onChange={(e) => {
                      const width = parseNumber(e.target.value) ?? 0.5;
                      setWallWidth(width);
                      const size = PIT_WALL_SIZES.find(
                        (each) => each.width === width,
                      );
                      if (size) setWallColor(size.color);
                    }}
                  >
                    {PIT_WALL_SIZES.map((size) => (
                      <option key={size.width} value={size.width}>
                        {`${Math.round(size.width * 1000)}mm`}
                      </option>
                    ))}
                  </select>
                </label>
                <label title="線の色＝種類（人通口600φなど）。10色から選びます">
                  種類（線色）
                  <select
                    className="kind-pick-color"
                    value={wallColor}
                    style={{ color: wallColor, fontWeight: 700 }}
                    onChange={(e) => setWallColor(e.target.value)}
                  >
                    {PIT_MARK_COLORS.map((each, index) => (
                      <option
                        key={each.color}
                        value={each.color}
                        style={{ color: each.color }}
                      >
                        {`■ ${each.name}：${sleeveKinds[index]?.name ?? ""}`}
                      </option>
                    ))}
                  </select>
                </label>
              </span>
            )}
            <button
              type="button"
              className={showSleeveKinds ? "on" : ""}
              title="線の色ごとの種類名（人通口600φなど・10種類）を直します"
              onClick={() => setShowSleeveKinds(!showSleeveKinds)}
            >
              🎨 色の種類名
            </button>
            <button
              type="button"
              className={showTrace ? "on" : ""}
              title={`Shift+Windows+S で切り取った図面を Ctrl+V で貼り付け（PDF・画像ファイルも可）、なぞって${pitWord}の形にします。「選」を1つだけ付けているとその${pitWord}の形を直し、付けていないときは新しい${pitWord}を足します`}
              onClick={() => {
                setTrace(traceFromUnderlay(trace, underlay));
                setShowTrace(true);
              }}
            >
              🖼 図面をなぞる（
              {tracePick ? `${tracePick.symbol}を直す` : `新しい${pitWord}`}）
            </button>
            <UnderlayTools
              u={underlayTool}
              onImport={() => setImportPicker(true)}
            />
            <button
              type="button"
              className={expanded ? "on" : ""}
              title="図を画面いっぱいに開いて、そのまま入力できます"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "✕ 閉じる" : "⤡ 大きく開く"}
            </button>
            {planMode === "shape" && (
              <>
                <label>
                  動かす寸法（m）
                  <input
                    data-half="1"
                    className="num"
                    defaultValue={cornerStep}
                    onBlur={(e) =>
                      setCornerStep(parseNumber(e.target.value) ?? 1)
                    }
                  />
                </label>
                <button
                  type="button"
                  title="選んだ角を左へ"
                  onClick={() => moveCorner(-cornerStep, 0)}
                >
                  ←
                </button>
                <button
                  type="button"
                  title="選んだ角を右へ"
                  onClick={() => moveCorner(cornerStep, 0)}
                >
                  →
                </button>
                <button
                  type="button"
                  title="選んだ角を上へ"
                  onClick={() => moveCorner(0, -cornerStep)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  title="選んだ角を下へ"
                  onClick={() => moveCorner(0, cornerStep)}
                >
                  ↓
                </button>
                <button type="button" onClick={dropCorner}>
                  角を消す
                </button>
                <button type="button" onClick={resetShape}>
                  □ 四角に戻す
                </button>
                <button
                  type="button"
                  title="選んだ角を、はじめに選んだ角と同じたての通りにそろえる"
                  onClick={() => alignCorners("x")}
                >
                  たてにそろえる
                </button>
                <button
                  type="button"
                  title="選んだ角を、はじめに選んだ角と同じよこの通りにそろえる"
                  onClick={() => alignCorners("y")}
                >
                  よこにそろえる
                </button>
                {corners.length === 1 &&
                  (() => {
                    const place = corners[0];
                    const pit = pits.find((one) => one.id === place.pitId);
                    const point = pit
                      ? pitPolygon(pit)[place.index]
                      : undefined;
                    if (!point) return null;
                    return (
                      <>
                        <label>
                          角のX
                          <input
                            data-half="1"
                            className="num"
                            key={`cx-${place.pitId}-${place.index}-${point.x}`}
                            defaultValue={point.x}
                            onBlur={(e) =>
                              placeCorner({
                                x: parseNumber(e.target.value) ?? point.x,
                              })
                            }
                          />
                        </label>
                        <label>
                          角のY
                          <input
                            data-half="1"
                            className="num"
                            key={`cy-${place.pitId}-${place.index}-${point.y}`}
                            defaultValue={point.y}
                            onBlur={(e) =>
                              placeCorner({
                                y: parseNumber(e.target.value) ?? point.y,
                              })
                            }
                          />
                        </label>
                      </>
                    );
                  })()}
                <button
                  type="button"
                  title="選んだ角を全部外す"
                  onClick={() => {
                    setCorners([]);
                    setMessage("選んだ角を外しました");
                  }}
                >
                  選び直す
                </button>
                <span className="status">
                  {corners.length === 0
                    ? "角（○印）をクリック（続けて押すと何か所でも選べます）"
                    : corners
                        .map((each) => {
                          const pit = pits.find((one) => one.id === each.pitId);
                          const point = pit
                            ? pitPolygon(pit)[each.index]
                            : undefined;
                          return point
                            ? `${pit?.symbol} X=${formatNumber(point.x, 2)} Y=${formatNumber(point.y, 2)}`
                            : "";
                        })
                        .filter((text) => text !== "")
                        .join(" ／ ")}
                </span>
              </>
            )}
          </div>
          {planMode === "beam" && !printMode && (
            <div className="pit-beam-popup">
              <strong>梁型入力</strong>
              <label>
                方向
                <select
                  value={beamAxis}
                  onChange={(e) =>
                    setBeamAxis(
                      e.target.value === "Y"
                        ? "Y"
                        : e.target.value === "E"
                          ? "E"
                          : "X",
                    )
                  }
                >
                  <option value="X">X方向（よこ）</option>
                  <option value="Y">Y方向（たて）</option>
                  <option value="E">壁沿い（斜めの壁も）</option>
                </select>
              </label>
              <label>
                梁W（m）
                <input
                  data-half="1"
                  className="num"
                  defaultValue={beamWidth}
                  onBlur={(e) =>
                    setBeamWidth(parseNumber(e.target.value) ?? 0.3)
                  }
                />
              </label>
              <label>
                梁H（m）
                <input
                  data-half="1"
                  className="num"
                  defaultValue={beamHeight}
                  onBlur={(e) =>
                    setBeamHeight(parseNumber(e.target.value) ?? 0.6)
                  }
                />
              </label>
              <span className="status">
                {beamAxis === "E"
                  ? "壁の近くをクリックすると、その壁に沿う梁が付きます"
                  : "図の中をクリックすると、その所に梁型が入ります"}
              </span>
            </div>
          )}
          {showSleeveKinds && !printMode && (
            <div className="pit-beam-popup pit-sleeve-kinds-popup">
              <strong>色の種類名（10色）</strong>
              <span className="status">
                名前を打ち替えると、{pitWord}間の「種類（線色）」に出ます
              </span>
              <table className="grid pit-sleeve-kinds">
                <thead>
                  <tr>
                    <th>No</th>
                    <th>名前</th>
                    <th>線の色</th>
                  </tr>
                </thead>
                <tbody>
                  {sleeveKinds.map((kind, index) => (
                    <tr key={kind.id}>
                      <td className="num row-number no-calc-scale">
                        {index + 1}
                      </td>
                      <td>
                        <input
                          lang="ja"
                          value={kind.name}
                          onChange={(e) =>
                            setSleeveKinds((current) =>
                              current.map((each) =>
                                each.id === kind.id
                                  ? { ...each, name: e.target.value }
                                  : each,
                              ),
                            )
                          }
                        />
                      </td>
                      <td>
                        <span
                          className="kind-chip"
                          style={{ background: kind.color }}
                        />
                        {PIT_MARK_COLORS.find(
                          (each) => each.color === kind.color,
                        )?.name ?? ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="button" onClick={() => setShowSleeveKinds(false)}>
                ✕ 閉じる
              </button>
            </div>
          )}
          {drawing}
        </section>
      </div>

      <div
        className={`pit-splitter${expanded ? " hidden" : ""}`}
        ref={splitterRef}
        role="separator"
        aria-orientation="horizontal"
        title="上下にドラッグして上段の高さを変えます"
        onPointerDown={(event) => {
          if (expanded) return;
          event.preventDefault();
          upperDragRef.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            startHeight: visibleUpperHeight,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = upperDragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          setUpperHeight(
            clampPitUpperHeight(
              drag.startHeight + event.clientY - drag.startY,
              upperHeightMax,
            ),
          );
        }}
        onPointerUp={(event) => {
          const drag = upperDragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          const next = clampPitUpperHeight(
            drag.startHeight + event.clientY - drag.startY,
            upperHeightMax,
          );
          setUpperHeight(next);
          window.localStorage.setItem(PIT_UPPER_HEIGHT_KEY, String(next));
          upperDragRef.current = null;
        }}
        onPointerCancel={(event) => {
          const drag = upperDragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          setUpperHeight(drag.startHeight);
          upperDragRef.current = null;
        }}
      />

      {showTrace && !printMode && (
        <RoomTracePanel
          trace={trace}
          onChange={(next) => {
            if (next.image !== trace.image) {
              // 図面が替わったら、前の図面でなぞった形・位置は目印にならないので消す
              setTraced([]);
              if (pits.some((pit) => pit.traceX !== undefined))
                setPits(
                  pits.map((pit) => ({
                    ...pit,
                    traceX: undefined,
                    traceY: undefined,
                  })),
                );
            }
            setTrace(next);
          }}
          underlays={underlays}
          activeIndex={underlayTool.active}
          onUnderlay={(perPixel) => {
            // なぞらずに図面だけを図形の下敷きにする。同じ図面が既にあればその枚をそろえる（重複しない）。
            // 無ければ選んでいる図面を置き替え、全部無ければ新しい1枚として足す
            const fallback = Math.max(plan.width, plan.height, 10) / 1000;
            const matchIndex = underlays.findIndex(
              (item) => item.image === trace.image,
            );
            const slotIndex =
              matchIndex >= 0
                ? matchIndex
                : Math.min(underlayTool.active, underlays.length - 1);
            const matched = slotIndex >= 0 ? underlays[slotIndex] : undefined;
            const next = {
              image: trace.image,
              metersPerPixel:
                perPixel > 0 ? perPixel : (matched?.metersPerPixel ?? fallback),
              x: matched?.x ?? underlayTool.nextSpot.x,
              y: matched?.y ?? underlayTool.nextSpot.y,
              opacity: matched?.opacity ?? underlay.opacity,
              ...(perPixel > 0 || matched?.scaled === true
                ? { scaled: true }
                : {}),
            };
            if (matched === undefined) {
              setUnderlays([...underlays, next], underlays.length);
            } else {
              setUnderlays(
                underlays.map((item, index) =>
                  index === slotIndex ? next : item,
                ),
                slotIndex,
              );
            }
            setShowTrace(false);
            setMessage(
              perPixel > 0
                ? "図面を図形の下に敷きました（動かす・濃さは図の上のボタンで調整できます）"
                : "図面を図形の下に敷きました（縮尺は仮です。「⤢ 縮尺合わせ」で図形に合わせてください）",
            );
          }}
          targetName={pitWord}
          rectFirst
          subject={
            tracePick
              ? `${tracePick.symbol} の形を直す（「選」を外すと新しい${pitWord}になります）`
              : `新しい${pitWord} ${pitSymbol(pits.length)} を作る（「選」を1つ付けるとその${pitWord}を直します）`
          }
          done={traced.flatMap((shape) => {
            const pit = pits.find((each) => each.id === shape.id);
            return pit ? [{ label: pit.symbol, points: shape.points }] : [];
          })}
          onApply={(_shape, meters, pixels, perPixel) => {
            // なぞった図面と縮尺を図形の下敷きにそろえ、なぞった位置に重なるように置く。
            // 同じ図面が既にあればその枚だけを書き替え、無ければ選んだ図面を置き替え（全部無ければ新しい1枚を足す）
            if (trace.image === "") {
              applyTrace(meters, pixels, { x: underlay.x, y: underlay.y });
            } else {
              const matchIndex = underlays.findIndex(
                (item) => item.image === trace.image,
              );
              const slotIndex =
                matchIndex >= 0
                  ? matchIndex
                  : Math.min(underlayTool.active, underlays.length - 1);
              const base =
                slotIndex >= 0
                  ? underlays[slotIndex]
                  : {
                      image: trace.image,
                      metersPerPixel: 0,
                      x: 0,
                      y: 0,
                      opacity: underlay.opacity,
                    };
              const synced =
                underlayForTrace(
                  { ...trace, metersPerPixel: perPixel },
                  base,
                ) ?? base;
              applyTrace(meters, pixels, { x: synced.x, y: synced.y });
              if (slotIndex >= 0) {
                setUnderlays(
                  underlays.map((item, index) =>
                    index === slotIndex ? synced : item,
                  ),
                  slotIndex,
                );
              } else {
                setUnderlays([...underlays, synced], underlays.length);
              }
            }
            // 直したあとは「選」を外して、続けてなぞる分は新しいピットにする
            if (picked.length === 1) setPicked([]);
            setMessage(
              picked.length === 1
                ? `なぞった形をその${pitWord}に入れました（寸法は表・「○ 形を直す」で直せます）。続けてなぞると新しい${pitWord}になります`
                : `なぞった形で新しい${pitWord}を作りました。そのまま次をなぞると図面どおりの位置に置きます（終わるときは［✕ 閉じる］）`,
            );
          }}
          onClose={() => setShowTrace(false)}
        />
      )}

      {importPicker && !printMode && (
        <DrawingSourcePicker
          projectId={project.id}
          excludeRowId={row.id}
          excludeCalcType="pit"
          onPick={importDrawings}
          onClose={() => setImportPicker(false)}
        />
      )}

      <RoomCalcSheet
        sets={lower}
        onChange={setLower}
        variables={calcVariables}
        options={options}
        projectId={project.id}
        roomPartName={roomPartName}
        focus={calcFocus}
        onFocus={setCalcFocus}
        jumpTick={errorJump}
        jumpDetail={sheet !== null ? jumpDetail : null}
        result={calcResult}
        onMessage={setMessage}
        hasUpper
        template={{
          label: "ピット計算書",
          save: async (sets: CalcSet[]) => {
            await window.sekisan.saveLowerTemplate("pit", JSON.stringify(sets));
          },
        }}
        windowTitle={`${sheetName}　${project.managementNo}`}
        saveSheet={save}
      />

      <p className="hint" ref={hintRef}>
        Ｌ型・コ型は表の「形」で選び、欠く所（Ｌ型＝角／コ型＝辺）と欠きX・欠きY（コ型は欠き位置も）を入れるだけで作れます。
        こまかく直したいときだけ「○
        形を直す」を押して、図の○角を選んで↑↓→←で動かします（辺をクリックすると角が増えます）。角を動かすと「形」は自由になります（「□
        四角に戻す」で戻せます）。 直し終わったら「✓
        ○角を消して梁入力に戻る」を押してください（○角が出ている間は梁型を置けません）。
        ○角は続けてクリックすると何か所でも選べ（別のＰの角も可・もう一度押すと外れる）、↑↓→←でまとめて動きます。
        1つ選ぶと「角のX・角のY」の欄で位置を数字で決められ、2つ以上選ぶと「たてにそろえる」「よこにそろえる」で一直線になります。
        Ｌ型のあとに□を入れるときは、{pitWord}
        を追加して置き方を「自由（位置指定）」にし、X位置・Y位置を入れます。
        <br />
        Ｐ記号（P1・P2…）は、その行のセット部位で中身が変わります（床＝床面積／壁＝壁面積／梁型＝梁面積／天井＝天井面積）。
        FA:床面積／WL:壁面長さ／CL:柱長さ／HA:柱面積／WA:壁面面積／GB:梁底面積／GA:梁面積／CA:天井面積
        は全部の合計、FA1・WL1・CL1・HA1・DP1・WA1・GB1・GA1・CA1 …は{pitWord}
        ごとです。
        <br />
        表の数字をクリックすると、その記号が計算式に入ります。
      </p>
    </div>
  );
}
