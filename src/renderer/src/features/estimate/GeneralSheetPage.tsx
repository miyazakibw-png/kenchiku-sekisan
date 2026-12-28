import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  EstimateRowDraft,
  Fitting,
  GeneralSheet,
  MasterOptions,
  ProjectSummary,
} from "@shared/types";
import {
  evaluateCalcSheet,
  trimEmptySets,
  type CalcSet,
} from "../../../../core/room/calcSheet";
import { computeFitting } from "../../../../core/fittings/fitting";
import {
  DEFAULT_FITTING_PART_VALUES,
  fittingPartVariables,
  type FittingPartValue,
} from "../../../../core/fittings/partValue";
import { formatNumber } from "./estimateRows";
import RoomCalcSheet, {
  type CalcDetailJump,
  type CalcFocus,
} from "./RoomCalcSheet";
import CalcPrintSheet from "../print/CalcPrintSheet";
import "./RoomSheetPage.css";
import { useSaveOnLeave } from "../../hooks/useSaveOnLeave";
import {
  getDisplayZoomFactor,
  useZoomScreen,
} from "../../hooks/useDisplayZoom";

interface Props {
  project: ProjectSummary;
  row: EstimateRowDraft;
  roomName: string;
  roomPartName?: string;
  onBack: () => void;
  jumpDetail?: CalcDetailJump | null;
  /** 天井高さを直したときに部位別入力表の行へも伝える */
  onCeilingHeightChange?: (height: number | null) => void;
  /** 印刷書式（A3横）で出す。入力はせず、保存もしない */
  printMode?: boolean;
}

function parseJson<T>(json: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed === null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/** 汎用計算書：上段（図・記号）が無く、セット明細計算表だけで自由に拾う計算書 */
export default function GeneralSheetPage({
  project,
  row,
  roomName,
  roomPartName,
  onBack,
  jumpDetail = null,
  onCeilingHeightChange,
  printMode = false,
}: Props): JSX.Element {
  useZoomScreen("sheet:general", !printMode);
  const [sheet, setSheet] = useState<GeneralSheet | null>(null);
  const [lower, setLower] = useState<CalcSet[]>([]);
  const [note, setNote] = useState("");
  const [ceilingHeight, setCeilingHeight] = useState<number | null>(
    row.ceilingHeight,
  );
  /** 建具表はボタンでポップアップ表示する */
  const [showFittings, setShowFittings] = useState(false);
  /** 建具表の小窓をつかんで動かした位置（null＝既定の右上） */
  const [fittingsPos, setFittingsPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const fittingsDragRef = useRef<{
    zoomFactor: number;
    fromX: number;
    fromY: number;
    baseX: number;
    baseY: number;
  } | null>(null);
  const [fittings, setFittings] = useState<Fitting[]>([]);
  /** 建具記号を計算式に書いたとき、部位ごとに採る値 */
  const [partValues, setPartValues] = useState<FittingPartValue[]>(
    DEFAULT_FITTING_PART_VALUES,
  );
  const [options, setOptions] = useState<MasterOptions | null>(null);
  const [calcFocus, setCalcFocus] = useState<CalcFocus | null>(null);
  const [message, setMessage] = useState("");
  /** 既に注意した誤りの内容（同じ誤りのまま2回目を押したら閉じる） */
  const [warnedKey, setWarnedKey] = useState("");
  /** 誤りの欄へカーソルを飛ばす合図 */
  const [errorJump, setErrorJump] = useState(0);

  // 画面を閉じる・ウィンドウを閉じるときは、直した内容を自動で保存する
  const { markSaved } = useSaveOnLeave({ lower, note }, () => save());

  useEffect(() => {
    if (row.id === null) return;
    void (async () => {
      const loaded = await window.sekisan.getGeneralSheet(row.id as number);
      const sets = trimEmptySets(parseJson<CalcSet[]>(loaded.lowerJson, []));
      setSheet(loaded);
      setLower(sets);
      setNote(loaded.note);
      markSaved({ lower: sets, note: loaded.note });
      setFittings(await window.sekisan.listFittings(project.id));
      setPartValues(await window.sekisan.getFittingPartValues());
      setOptions(await window.sekisan.getMasterOptions(project.id));
    })();
  }, [markSaved, project.id, row.id]);

  useEffect(
    () =>
      window.sekisan.onFittingsChanged((projectId) => {
        if (projectId === project.id)
          void window.sekisan.listFittings(project.id).then(setFittings);
      }),
    [project.id],
  );

  /** 天井高さは部位別入力表の行と相互に連動する */
  const applyCeilingHeight = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      const value = trimmed === "" ? null : Number(trimmed);
      if (value !== null && Number.isNaN(value)) return;
      setCeilingHeight(value);
      onCeilingHeightChange?.(value);
    },
    [onCeilingHeightChange],
  );

  /** 計算式に使えるのは天井高さ（CH）と建具表の記号 */
  const calcVariables = useMemo(() => {
    const values: Record<string, number> = { CH: ceilingHeight ?? 0 };
    fittings.forEach((fitting) => {
      const computed = computeFitting(fitting);
      if (computed.area !== null) values[`<${fitting.symbol}>`] = computed.area;
      if (fitting.width !== null)
        values[`<${fitting.symbol}:W>`] = fitting.width;
      if (fitting.height !== null)
        values[`<${fitting.symbol}:H>`] = fitting.height;
      if (computed.baseboardDeduction !== null)
        values[`<${fitting.symbol}:HL>`] = computed.baseboardDeduction;
      if (computed.reinforcement !== null)
        values[`<${fitting.symbol}:RF>`] = computed.reinforcement;
    });
    return values;
  }, [ceilingHeight, fittings]);

  const partFittingVariables = useCallback(
    (set: CalcSet): Record<string, number> =>
      fittingPartVariables(
        set,
        fittings.map((fitting) => fitting.symbol),
        calcVariables,
        partValues,
      ),
    [calcVariables, fittings, partValues],
  );

  const calcResult = useMemo(
    () => evaluateCalcSheet(lower, calcVariables, partFittingVariables),
    [calcVariables, lower, partFittingVariables],
  );

  const useSymbol = useCallback(
    (symbol: string) => {
      const target = calcFocus;
      if (!target || target.area === "detail") {
        void navigator.clipboard.writeText(symbol);
        setMessage(`${symbol} をコピーしました`);
        return;
      }
      setLower((current) =>
        current.map((set) =>
          set.id !== target.setId
            ? set
            : {
                ...set,
                lines: set.lines.map((line, index) =>
                  index !== target.index
                    ? line
                    : target.area === "formulaA"
                      ? { ...line, formulaA: line.formulaA + symbol }
                      : { ...line, formulaB: line.formulaB + symbol },
                ),
              },
        ),
      );
      setMessage(`${symbol} を計算式に入れました`);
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

  const insertFittingSymbol = useCallback(
    (symbol: string) => {
      useSymbol(`<${symbol}>`);
    },
    [useSymbol],
  );

  const save = useCallback(async () => {
    // 印刷は見るだけなので、直したことにしない
    if (!sheet || printMode) return;
    // 入力の無いセット明細は保存時に取り除く（画面からも消す）
    const trimmed = trimEmptySets(lower);
    setLower(trimmed);
    markSaved({ lower: trimmed, note });
    const saved = await window.sekisan.saveGeneralSheet({
      id: sheet.id,
      lowerJson: JSON.stringify(trimmed),
      note,
    });
    setSheet(saved);
    setMessage("保存しました");
  }, [lower, markSaved, note, printMode, sheet]);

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
    // 閉じるときは必ず自動保存する
    void (async () => {
      await save();
      onBack();
    })();
  }, [calcResult.errors, lower, onBack, warnedKey, save]);

  if (printMode)
    return (
      <CalcPrintSheet
        title={`汎用計算書　${project.managementNo} ${project.name}　${roomName || "（名称なし）"}${
          ceilingHeight === null ? "" : `　CH ${ceilingHeight.toFixed(2)}`
        }`}
        upper={null}
        sets={lower}
        result={calcResult}
      />
    );

  return (
    <div className="room-sheet-page general-sheet-page">
      <div className="toolbar">
        <button type="button" onClick={closePage}>
          ← 部位別入力表へ
        </button>
        <h2>汎用計算書</h2>
        <span className="project">
          {project.managementNo} {roomName || "（名称なし）"}
        </span>
        <label className="ceiling-height">
          天井高さ
          <input
            className="num"
            key={`gch-${sheet?.id ?? "new"}-${ceilingHeight === null ? "" : ceilingHeight.toFixed(2)}`}
            defaultValue={ceilingHeight === null ? "" : ceilingHeight.toFixed(2)}
            title="この計算書の天井高さ（記号CH）。直すと部位別入力表の天井高さも変わります"
            onBlur={(e) => applyCeilingHeight(e.target.value)}
          />
        </label>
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
          className={showFittings ? "on" : ""}
          onClick={() => setShowFittings(!showFittings)}
        >
          🚪 建具表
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
        hasUpper={false}
        template={{
          label: "汎用計算書",
          save: async (sets: CalcSet[]) => {
            await window.sekisan.saveLowerTemplate(
              "general",
              JSON.stringify(sets),
            );
          },
        }}
        windowTitle={`汎用計算書　${project.managementNo}`}
        saveSheet={save}
      />

      {showFittings && (
        <section
          className="fittings popup"
          style={
            fittingsPos === null
              ? undefined
              : { left: fittingsPos.x, top: fittingsPos.y, right: "auto" }
          }
        >
          <div
            className="section-bar"
            style={{ cursor: "move" }}
            title="この帯をつかんで動かせます"
            onPointerDown={(event) => {
              if (
                (event.target as HTMLElement).closest(
                  "button,input,select,textarea",
                )
              )
                return;
              const section = event.currentTarget.parentElement;
              if (section === null) return;
              const rect = section.getBoundingClientRect();
              const zoomFactor = getDisplayZoomFactor();
              fittingsDragRef.current = {
                zoomFactor,
                fromX:
                  zoomFactor === 1 ? event.clientX : event.clientX * zoomFactor,
                fromY:
                  zoomFactor === 1 ? event.clientY : event.clientY * zoomFactor,
                baseX: zoomFactor === 1 ? rect.left : rect.left * zoomFactor,
                baseY: zoomFactor === 1 ? rect.top : rect.top * zoomFactor,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const drag = fittingsDragRef.current;
              if (drag === null) return;
              if (drag.zoomFactor === 1) {
                setFittingsPos({
                  x: Math.max(0, drag.baseX + event.clientX - drag.fromX),
                  y: Math.max(0, drag.baseY + event.clientY - drag.fromY),
                });
                return;
              }
              const rect =
                event.currentTarget.parentElement?.getBoundingClientRect();
              const maxX = Math.max(
                0,
                document.documentElement.clientWidth * drag.zoomFactor -
                  (rect?.width ?? 0) * drag.zoomFactor,
              );
              const maxY = Math.max(
                0,
                document.documentElement.clientHeight * drag.zoomFactor -
                  (rect?.height ?? 0) * drag.zoomFactor,
              );
              setFittingsPos({
                x: Math.max(
                  0,
                  Math.min(
                    maxX,
                    drag.baseX + event.clientX * drag.zoomFactor - drag.fromX,
                  ),
                ),
                y: Math.max(
                  0,
                  Math.min(
                    maxY,
                    drag.baseY + event.clientY * drag.zoomFactor - drag.fromY,
                  ),
                ),
              });
            }}
            onPointerUp={() => {
              fittingsDragRef.current = null;
            }}
          >
            <span>
              建具表（クリックで計算式へ。部位に合わせて面積／巾木減／横補強を採ります＝建具表画面の「部位ごとの採用値」）
            </span>
            <button type="button" onClick={() => setShowFittings(false)}>
              ✕ 閉じる
            </button>
          </div>
          <table className="grid">
            <thead>
              <tr>
                <th>記号</th>
                <th className="num">W</th>
                <th className="num">H</th>
                <th className="num">腰高</th>
                <th className="num">面積</th>
                <th className="num">巾木減</th>
                <th className="num">横補強</th>
              </tr>
            </thead>
            <tbody>
              {fittings.map((fitting) => {
                const computed = computeFitting(fitting);
                return (
                  <tr
                    key={fitting.id}
                    onClick={() => insertFittingSymbol(fitting.symbol)}
                  >
                    <td>{fitting.symbol}</td>
                    <td className="num">{formatNumber(fitting.width, 2)}</td>
                    <td className="num">{formatNumber(fitting.height, 2)}</td>
                    <td className="num">
                      {formatNumber(fitting.sillHeight, 2)}
                    </td>
                    <td className="num">{formatNumber(computed.area, 2)}</td>
                    <td className="num">
                      {formatNumber(computed.baseboardDeduction, 2)}
                    </td>
                    <td
                      className="num"
                      title="軸組の開口部横補強（自動計算には使いません）"
                    >
                      {formatNumber(computed.reinforcement, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <p className="hint">
        汎用計算書は上段（図・記号）が無く、明細と計算式だけで拾います。計算式には数字と CH（天井高さ）、
        B1〜B100（他セットの累計）、&lt;SD2&gt;・&lt;SD2:W&gt;・&lt;SD2:H&gt;・&lt;SD2:HL&gt;・&lt;SD2:RF&gt;（建具表から直接引用）が使えます。
        &lt;SD2&gt; だけのときはセットの部位に合わせて面積／巾木減／横補強を採ります。
      </p>
    </div>
  );
}
