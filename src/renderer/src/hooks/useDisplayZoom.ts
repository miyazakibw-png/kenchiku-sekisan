import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  clampZoom,
  COMMON_DISPLAY_ZOOM_KEY,
  readDisplayZoom,
  SCREEN_DISPLAY_ZOOM_KEY,
  writeDisplayZoom,
  type ZoomScreenRegistration,
  zoomScreenStack,
  ZOOM_MAX,
  ZOOM_MIN,
} from "./displayZoomStore";

export { ZOOM_MAX, ZOOM_MIN };

/**
 * 画面全体の表示倍率（ブラウザのズームと同じ仕組み）。
 * 画面の種類ごとに倍率を覚える。0.5〜1.6（50〜160%）。
 */
/** 選べる倍率（5%きざみ） */
export const ZOOM_STEPS = Array.from(
  { length: (ZOOM_MAX - ZOOM_MIN) * 20 + 1 },
  (_value, index) => ZOOM_MIN + index * 0.05,
);

export function useZoomScreen(key: string, enabled = true): void {
  const registrationRef = useRef<ZoomScreenRegistration | null>(null);
  if (registrationRef.current === null) {
    registrationRef.current = zoomScreenStack.createRegistration();
  }
  const registration = registrationRef.current;

  useLayoutEffect(() => {
    if (enabled) zoomScreenStack.register(registration, key);
    else zoomScreenStack.unregister(registration);
  }, [enabled, key, registration]);
  useLayoutEffect(
    () => () => zoomScreenStack.unregister(registration),
    [registration],
  );
}

export function useDisplayZoom(): [number, (factor: number) => void] {
  const screenKey = useSyncExternalStore(
    zoomScreenStack.subscribe,
    zoomScreenStack.getCurrentKey,
    zoomScreenStack.getCurrentKey,
  );
  const [selection, setSelection] = useState(() => ({
    screenKey,
    factor: readDisplayZoom(window.localStorage, screenKey),
  }));
  const factor =
    selection.screenKey === screenKey
      ? selection.factor
      : readDisplayZoom(window.localStorage, screenKey);

  const apply = useCallback(
    (next: number) => {
      const clamped = clampZoom(next);
      if (screenKey !== null) {
        writeDisplayZoom(window.localStorage, screenKey, clamped);
      }
      setSelection({ screenKey, factor: clamped });
    },
    [screenKey],
  );

  // 起動時・画面切替時・変更時に実際の倍率をかける
  useEffect(() => {
    window.sekisan.setZoomFactor(factor);
  }, [factor, screenKey]);

  // 別ウィンドウの同じ画面種類で倍率が変わったら反映する
  useEffect(() => {
    const sync = (event: StorageEvent): void => {
      if (
        event.key === null ||
        event.key === COMMON_DISPLAY_ZOOM_KEY ||
        event.key === SCREEN_DISPLAY_ZOOM_KEY
      ) {
        setSelection({
          screenKey,
          factor: readDisplayZoom(window.localStorage, screenKey),
        });
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [screenKey]);

  // Ctrl＋−／＋／0 でブラウザと同じズーム操作
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        apply(factor - 0.05);
      } else if (event.key === "+" || event.key === "=" || event.key === ";") {
        event.preventDefault();
        apply(factor + 0.05);
      } else if (event.key === "0") {
        event.preventDefault();
        apply(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [apply, factor]);

  return [factor, apply];
}
