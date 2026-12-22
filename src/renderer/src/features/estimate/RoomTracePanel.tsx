import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import type { Point, RoomShape } from "../../../../core/room/shape";
import {
  EMPTY_TRACE,
  longestEdgePixels,
  metersPerPixel,
  pointsToShape,
  rectFromCorners,
  snapToAxis,
  toMeters,
  traceArea,
  type RoomTrace,
  type TraceUnderlay,
} from "../../../../core/room/trace";
import { pdfPageImage } from "./pdfPage";
import "./RoomTracePanel.css";

interface Props {
  trace: RoomTrace;
  onChange: (trace: RoomTrace) => void;
  /**
   * なぞった形を使う。meters は実寸（m）の点の並び（ピットの形にも使う）、
   * pixels はなぞったままの画素座標（なぞり済みの形として残すため）、
   * perPixel は使った縮尺（1画素あたりの m。下敷きの図面を同じ縮尺にそろえるため）
   */
  onApply: (
    shape: RoomShape,
    meters: Point[],
    pixels: Point[],
    perPixel: number,
  ) => void;
  /**
   * なぞらずに、読み込んだ図面を図形の下敷きにする（perPixel＝いまの縮尺。0は未設定）。
   * 図面の取り込みをこの画面にまとめているときに渡す
   */
  onUnderlay?: (perPixel: number) => void;
  onClose: () => void;
  /** 見出しの名前（部屋・ピットなど） */
  targetName?: string;
  /** この図面ですでに形にしたなぞり（画素座標）。薄い色で見せて、次をなぞるときの目印にする */
  done?: { label: string; points: Point[] }[];
  /** このなぞりが何になるか（例：「新しいピット P2 を作る」）。見出しに強調して出す */
  subject?: string;
  /** 開いたときに「□なぞり（対角の2点）」を入れておく（ピットのように四角が基本のもの） */
  rectFirst?: boolean;
  /** 図形欄に置いてある図面全部。なぞる図面以外も計算書で合わせた位置・縮尺・濃さで映して、2枚にまたがる部屋をなぞれるようにする */
  underlays?: TraceUnderlay[];
  /** 開いたときに図形欄で選んでいた図面の番号（他の図面を映す基準にする） */
  activeIndex?: number;
}

/** 画像の大きさ（画素）。読み込むまでは仮の大きさ */
interface ImageSize {
  width: number;
  height: number;
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("画像を読めませんでした"));
    reader.readAsDataURL(file);
  });
}

/**
 * 図面画像をなぞって部屋形状を作る画面。
 * 画像は Shift+Windows+S で切り取って Ctrl+V で貼り付けるのが主な使い方。
 */
export default function RoomTracePanel({
  trace,
  onChange,
  onApply,
  onUnderlay,
  onClose,
  targetName = "部屋",
  done = [],
  subject,
  rectFirst = false,
  underlays,
  activeIndex,
}: Props): JSX.Element {
  const [size, setSize] = useState<ImageSize>({ width: 1000, height: 700 });
  const [mode, setMode] = useState<"scale" | "trace">(
    trace.image !== "" && trace.metersPerPixel > 0 ? "trace" : "scale",
  );
  const [scalePoints, setScalePoints] = useState<Point[]>(trace.scalePoints);
  const [scaleText, setScaleText] = useState(
    trace.scaleLength > 0 ? String(trace.scaleLength) : "3.640",
  );
  const [points, setPoints] = useState<Point[]>(trace.points);
  const [snap, setSnap] = useState(true);
  /** □なぞり：向かい合う角（1点目と3点目）の2クリックで四角にする */
  const [rectMode, setRectMode] = useState(rectFirst);
  const [zoom, setZoom] = useState(1);
  const [pageText, setPageText] = useState("1");
  const [edgeText, setEdgeText] = useState("3.640");
  const [warn, setWarn] = useState(false);
  const [message, setMessage] = useState(
    trace.image !== "" && trace.metersPerPixel > 0
      ? rectFirst
        ? `□なぞり：${targetName}の角をクリックし、次に向かい合う角（3点目）をクリックすると四角になります（縮尺は前のものを使います）`
        : `${targetName}の角を順にクリックしてなぞってください。最後に「✓ この形にする」（縮尺は前のものを使います）`
      : "Shift+Windows+S で図面を切り取り、この画面で Ctrl+V を押すと貼り付きます",
  );
  const boxRef = useRef<HTMLDivElement | null>(null);

  const perPixel = trace.metersPerPixel;

  // 画像の大きさ（画素）を測る
  useEffect(() => {
    if (trace.image === "") return;
    const image = new Image();
    image.onload = () =>
      setSize({ width: image.naturalWidth, height: image.naturalHeight });
    image.src = trace.image;
  }, [trace.image]);

  // なぞる図面以外に計算書へ置いてある図面。なぞる図面（同じ画像の下敷き）を基準にして、置いた位置・縮尺のまま薄く映す
  const [otherSizes, setOtherSizes] = useState<Record<string, ImageSize>>({});
  // 基準は「いま選んでいる図面」。画像データが違う経路で貼られて一致しないときも、その図面を基準にする
  const anchorList = underlays ?? [];
  const anchor =
    anchorList.find(
      (item) => item.image === trace.image && item.metersPerPixel > 0,
    ) ??
    (activeIndex !== undefined
      ? (() => {
          const picked =
            anchorList[
              Math.min(
                Math.max(activeIndex, 0),
                Math.max(anchorList.length - 1, 0),
              )
            ];
          return picked !== undefined &&
            picked.image !== "" &&
            picked.metersPerPixel > 0
            ? picked
            : undefined;
        })()
      : undefined);
  // 基準の図面はなぞる図面がその場所を映すので、他の図面には入れない（同じ図面が2重に重ならないように）
  const others = useMemo(
    () =>
      (underlays ?? []).filter(
        (item) =>
          item.image !== "" &&
          item.image !== trace.image &&
          item.metersPerPixel > 0 &&
          item !== anchor,
      ),
    [anchor, underlays, trace.image],
  );
  useEffect(() => {
    others.forEach((item) => {
      if (otherSizes[item.image] !== undefined) return;
      const image = new Image();
      image.onload = () =>
        setOtherSizes((current) =>
          current[item.image] !== undefined
            ? current
            : {
                ...current,
                [item.image]: {
                  width: image.naturalWidth,
                  height: image.naturalHeight,
                },
              },
        );
      image.src = item.image;
    });
  }, [others, otherSizes]);
  /** 他の図面をなぞる画面の座標（なぞる図面の画素）に直したもの */
  const otherImages =
    anchor === undefined
      ? []
      : others
          .map((item) => {
            const natural = otherSizes[item.image];
            if (natural === undefined) return null;
            const scale = item.metersPerPixel / anchor.metersPerPixel;
            return {
              key: item.image,
              image: item.image,
              x: (item.x - anchor.x) / anchor.metersPerPixel,
              y: (item.y - anchor.y) / anchor.metersPerPixel,
              width: natural.width * scale,
              height: natural.height * scale,
              opacity: item.opacity,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);
  /** なぞる図面と他の図面が全部入る範囲（他の図面が無いときはなぞる図面だけの範囲） */
  const frame = useMemo(() => {
    let left = 0;
    let top = 0;
    let right = size.width;
    let bottom = size.height;
    otherImages.forEach((item) => {
      left = Math.min(left, item.x);
      top = Math.min(top, item.y);
      right = Math.max(right, item.x + item.width);
      bottom = Math.max(bottom, item.y + item.height);
    });
    return { x: left, y: top, width: right - left, height: bottom - top };
  }, [otherImages, size.height, size.width]);

  const setImage = useCallback(
    (dataUrl: string) => {
      onChange({
        image: dataUrl,
        metersPerPixel: 0,
        scalePoints: [],
        scaleLength: 0,
        points: [],
      });
      setScalePoints([]);
      setPoints([]);
      setMode("scale");
      setMessage(
        "図の中で長さの分かる所を2回クリックし、その実寸（m）を入れてください",
      );
    },
    [onChange],
  );

  /** Windowsのクリップボードから画像を取り込む（Shift+Windows+S の切り取り） */
  const pasteImage = useCallback(
    async (fallback?: File): Promise<void> => {
      const fromApp = await window.sekisan.readClipboardImage();
      if (fromApp.image !== "") {
        setImage(fromApp.image);
        setMessage(`貼り付けました：${fromApp.note}`);
        return;
      }
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const type = item.types.find((entry) => entry.startsWith("image/"));
          if (type === undefined) continue;
          setImage(await readAsDataUrl(await item.getType(type)));
          setMessage(`貼り付けました：${type}（中身：${fromApp.note}）`);
          return;
        }
      } catch {
        // クリップボードを読めないときは、貼り付けに付いてきたファイルを使う
      }
      if (fallback) {
        setImage(await readAsDataUrl(fallback));
        setMessage(`貼り付けました：${fallback.name}（中身：${fromApp.note}）`);
        return;
      }
      setMessage(`クリップボードに画像がありません（中身：${fromApp.note}）`);
    },
    [setImage],
  );

  // PDF・画像のファイルを選んで図面にする
  const openFile = useCallback(async (): Promise<void> => {
    const page = Number(pageText);
    setMessage("ファイルを読んでいます…");
    const got = await window.sekisan.openDrawingFile(page > 0 ? page : 1);
    if (got.pdf !== "") {
      try {
        const made = await pdfPageImage(got.pdf, page > 0 ? page : 1);
        if (made.image === "") {
          setMessage("PDFを画像にできませんでした");
          return;
        }
        setImage(made.image);
        setMessage(
          `読み込みました：PDF ${Math.min(Math.max(page > 0 ? page : 1, 1), made.pages)}ページ（全${made.pages}ページ）`,
        );
      } catch {
        setMessage("PDFを読めませんでした");
      }
      return;
    }
    if (got.image === "") {
      setMessage(got.note);
      return;
    }
    setImage(got.image);
    setMessage(`読み込みました：${got.note}`);
  }, [pageText, setImage]);

  // Ctrl+V で貼り付け（Shift+Windows+S で切り取った画面をそのまま使う）
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      event.preventDefault();
      const file = Array.from(event.clipboardData?.files ?? []).find((entry) =>
        entry.type.startsWith("image/"),
      );
      void pasteImage(file);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKeyDown);
    boxRef.current?.focus();
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, pasteImage, setImage]);

  /** 画像の画素座標へ直す */
  const pointAt = (event: React.MouseEvent<SVGSVGElement>): Point | null => {
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const origin = svg.createSVGPoint();
    origin.x = event.clientX;
    origin.y = event.clientY;
    const local = origin.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  };

  const click = (event: React.MouseEvent<SVGSVGElement>): void => {
    const point = pointAt(event);
    if (point === null || trace.image === "") return;
    if (mode === "scale") {
      const next = scalePoints.length >= 2 ? [point] : [...scalePoints, point];
      setScalePoints(next);
      setMessage(
        next.length < 2
          ? "もう1点クリックしてください"
          : "実寸（m）を入れて「縮尺を決める」を押してください",
      );
      return;
    }
    if (rectMode) {
      if (points.length !== 1) {
        setPoints([point]);
        setMessage("向かい合う角（3点目）をクリックすると四角になります");
        return;
      }
      const rect = rectFromCorners(points[0], point);
      if (rect === null) {
        setMessage(
          "同じ横位置・縦位置では四角になりません。斜め向かいの角をクリックしてください",
        );
        return;
      }
      setPoints(rect);
      setMessage(
        "四角にしました。「✓ この形にする」で確定（もう一度クリックすると描き直し）",
      );
      return;
    }
    const previous = points[points.length - 1];
    const placed = snap && previous ? snapToAxis(previous, point) : point;
    setPoints([...points, placed]);
  };

  const fixScale = (): void => {
    const length = Number(scaleText);
    if (scalePoints.length < 2 || !(length > 0)) {
      setMessage("2点をクリックしてから、実寸（m）を入れてください");
      return;
    }
    const value = metersPerPixel(scalePoints[0], scalePoints[1], length);
    if (value === 0) {
      setMessage("2点が同じ場所です。離れた2点をクリックしてください");
      return;
    }
    onChange({
      ...trace,
      metersPerPixel: value,
      scalePoints,
      scaleLength: length,
      points,
    });
    setMode("trace");
    setMessage(
      rectMode
        ? `□なぞり：${targetName}の角をクリックし、次に向かい合う角（3点目）をクリックすると四角になります`
        : `${targetName}の角を順にクリックしてなぞってください（直角に合わせます）。最後に「この形にする」`,
    );
  };

  const keep = (next: Point[]): void => {
    setPoints(next);
    onChange({ ...trace, scalePoints, points: next });
  };

  const apply = (): void => {
    if (points.length < 3) {
      setWarn(true);
      setMessage(`${targetName}の角を3点以上クリックしてください`);
      return;
    }
    // 縮尺がまだのときは「一番長い辺の実寸」から出す（やり直さずに済むように）
    let value = perPixel;
    if (value === 0) {
      const length = Number(edgeText);
      const pixels = longestEdgePixels(points);
      value = pixels === 0 || !(length > 0) ? 0 : length / pixels;
      if (value === 0) {
        setWarn(true);
        setMessage(
          "縮尺がまだです。「① 縮尺合わせ」で決めるか、下の「一番長い辺の実寸」に長さ（m）を入れてください",
        );
        return;
      }
    }
    const meters = toMeters(points, value);
    const shape = pointsToShape(meters);
    setWarn(false);
    onChange({ ...trace, metersPerPixel: value, scalePoints, points });
    onApply(shape, meters, points, value);
    // 画面が開いたままなら、続けて次をなぞれるように点を白紙にする
    setPoints([]);
    setMessage(
      rectMode
        ? "形にしました。続けて次の角→向かい合う角をクリックすると次のピットになります（終わるときは［✕ 閉じる］）"
        : "形にしました。続けて次の角を順にクリックできます（終わるときは［✕ 閉じる］）",
    );
  };

  const area =
    perPixel === 0 || points.length < 3
      ? null
      : traceArea(toMeters(points, perPixel));

  const polygon = points.map((point) => `${point.x},${point.y}`).join(" ");
  const dotSize = Math.max(size.width, size.height) / 150;

  return (
    <div className="room-trace-panel">
      <div className="section-bar">
        <span>図面をなぞる</span>
        {subject !== undefined && (
          <strong className="trace-subject">{subject}</strong>
        )}
        <button
          type="button"
          className={mode === "scale" ? "on" : ""}
          onClick={() => setMode("scale")}
        >
          ① 縮尺合わせ
        </button>
        <button
          type="button"
          className={mode === "trace" ? "on" : ""}
          onClick={() => {
            setMode("trace");
            setWarn(perPixel === 0);
            setMessage(
              perPixel === 0
                ? `縮尺がまだです。${targetName}の角をなぞったあと、下の「一番長い辺の実寸」に長さ（m）を入れて「✓ この形にする」を押してください`
                : rectMode
                  ? `□なぞり：${targetName}の角をクリックし、次に向かい合う角（3点目）をクリックすると四角になります`
                  : `${targetName}の角を順にクリックしてなぞってください。最後に「✓ この形にする」`,
            );
          }}
        >
          ② なぞる
        </button>
        <button
          type="button"
          title="PDFや画像のファイルを選んで図面にします（PDFは右のページを画像にします）"
          onClick={() => void openFile()}
        >
          📂 画像・PDFを開く
        </button>
        <label className="page">
          ページ
          <input
            type="number"
            min={1}
            value={pageText}
            onChange={(event) => setPageText(event.target.value)}
          />
        </label>
        <button
          type="button"
          title="Shift+Windows+S で切り取った画像を貼り付けます（この画面で Ctrl+V でも貼れます）"
          onClick={() => void pasteImage()}
        >
          📋 画像を貼り付け
        </button>
        <button
          type="button"
          title={`貼った図面となぞりを消します（${targetName}の形はそのまま残ります）`}
          disabled={trace.image === ""}
          onClick={() => {
            onChange({ ...EMPTY_TRACE });
            setScalePoints([]);
            setPoints([]);
            setMode("scale");
            setMessage(`図面を消しました（${targetName}の形はそのままです）`);
          }}
        >
          🗑 画像を消す
        </button>
        {onUnderlay !== undefined && (
          <button
            type="button"
            title="この図面を、なぞらずにそのまま図形の下敷きにします（図形はそのまま残ります。位置・縮尺・濃さは図の上のボタンで調整できます）"
            disabled={trace.image === ""}
            onClick={() => onUnderlay(perPixel)}
          >
            📥 図面を下に敷く
          </button>
        )}
        <button type="button" onClick={() => setZoom(Math.min(zoom * 1.25, 8))}>
          ＋
        </button>
        <button
          type="button"
          onClick={() => setZoom(Math.max(zoom / 1.25, 0.2))}
        >
          －
        </button>
        <button type="button" onClick={() => setZoom(1)}>
          等倍
        </button>
        <button type="button" onClick={onClose}>
          ✕ 閉じる
        </button>
      </div>

      <div className="trace-tools">
        {mode === "scale" ? (
          <>
            <span>この2点の実寸</span>
            <input
              className="num"
              value={scaleText}
              onChange={(event) => setScaleText(event.target.value)}
            />
            <span>m</span>
            <button type="button" onClick={fixScale}>
              縮尺を決める
            </button>
            <button
              type="button"
              title="縮尺合わせに引いた赤い線（2点）を消します。決めた縮尺はそのまま使えます"
              disabled={scalePoints.length === 0}
              onClick={() => {
                setScalePoints([]);
                onChange({ ...trace, scalePoints: [], points });
                setMessage(
                  perPixel === 0
                    ? "赤い線を消しました。2点をクリックし直してください"
                    : "赤い線を消しました（縮尺はそのままです）",
                );
              }}
            >
              赤線を消す
            </button>
          </>
        ) : (
          <>
            <label
              className="snap"
              title="向かい合う角（1点目と3点目）を2回クリックするだけで四角にします（ピットのような四角のもの向け）"
            >
              <input
                type="checkbox"
                checked={rectMode}
                onChange={(event) => {
                  setRectMode(event.target.checked);
                  if (event.target.checked && points.length > 1) keep([]);
                  setMessage(
                    event.target.checked
                      ? "□なぞり：四角の角をクリックし、次に向かい合う角（3点目）をクリックしてください"
                      : `${targetName}の角を順にクリックしてなぞってください。最後に「✓ この形にする」`,
                  );
                }}
              />
              □なぞり（対角の2点）
            </label>
            {rectMode ? null : (
              <label className="snap">
                <input
                  type="checkbox"
                  checked={snap}
                  onChange={(event) => setSnap(event.target.checked)}
                />
                直角に合わせる
              </label>
            )}
            <button
              type="button"
              onClick={() =>
                keep(
                  rectMode && points.length === 4
                    ? [points[0]]
                    : points.slice(0, -1),
                )
              }
              disabled={points.length === 0}
            >
              ↶ 1点戻す
            </button>
            <button
              type="button"
              onClick={() => keep([])}
              disabled={points.length === 0}
            >
              なぞりを消す
            </button>
            {perPixel === 0 ? (
              <label className="edge">
                一番長い辺の実寸
                <input
                  className="num"
                  value={edgeText}
                  onChange={(event) => setEdgeText(event.target.value)}
                />
                m
              </label>
            ) : null}
            <button type="button" className="apply" onClick={apply}>
              ✓ この形にする
            </button>
          </>
        )}
        <span className="scale-note">
          {perPixel === 0
            ? "縮尺 未設定"
            : `縮尺 1画素＝${(perPixel * 1000).toFixed(1)}mm`}
        </span>
        {area === null ? null : (
          <span className="area">
            なぞった面積 <span className="calc-value">{area.toFixed(2)}</span>㎡
          </span>
        )}
      </div>

      <div
        className="trace-body"
        ref={boxRef}
        tabIndex={-1}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          const file = Array.from(event.dataTransfer.files).find((entry) =>
            entry.type.startsWith("image/"),
          );
          if (!file) return;
          event.preventDefault();
          void readAsDataUrl(file).then(setImage);
        }}
      >
        {trace.image === "" ? (
          <p className="empty">
            Shift+Windows+S で図面を切り取り、この画面で Ctrl+V
            を押すと貼り付きます（「📂
            画像・PDFを開く」でPDFや画像ファイルからも読めます）
          </p>
        ) : (
          <svg
            viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
            style={{ width: `${frame.width * zoom}px` }}
            onClick={click}
          >
            {otherImages.map((item) => (
              <image
                key={item.key}
                href={item.image}
                x={item.x}
                y={item.y}
                width={item.width}
                height={item.height}
                opacity={item.opacity}
              />
            ))}
            <image href={trace.image} width={size.width} height={size.height} />
            {done.map((shape, index) =>
              shape.points.length < 3 ? null : (
                <g key={`d${index}`} className="done-shape">
                  <polygon
                    points={shape.points
                      .map((point) => `${point.x},${point.y}`)
                      .join(" ")}
                    strokeWidth={dotSize / 2}
                  />
                  <text
                    x={
                      shape.points.reduce((sum, point) => sum + point.x, 0) /
                      shape.points.length
                    }
                    y={
                      shape.points.reduce((sum, point) => sum + point.y, 0) /
                      shape.points.length
                    }
                    fontSize={dotSize * 3}
                  >
                    {shape.label}
                  </text>
                </g>
              ),
            )}
            {scalePoints.length === 2 ? (
              <line
                className="scale-line"
                x1={scalePoints[0].x}
                y1={scalePoints[0].y}
                x2={scalePoints[1].x}
                y2={scalePoints[1].y}
                strokeWidth={dotSize / 2}
              />
            ) : null}
            {scalePoints.map((point, index) => (
              <circle
                key={`s${index}`}
                className="scale-dot"
                cx={point.x}
                cy={point.y}
                r={dotSize}
              />
            ))}
            {points.length >= 2 ? (
              <polygon
                className="trace-shape"
                points={polygon}
                strokeWidth={dotSize / 2}
              />
            ) : null}
            {points.map((point, index) => (
              <circle
                key={`p${index}`}
                className="trace-dot"
                cx={point.x}
                cy={point.y}
                r={dotSize}
              />
            ))}
          </svg>
        )}
      </div>

      <p className={warn ? "trace-message warn" : "trace-message"}>{message}</p>
    </div>
  );
}
