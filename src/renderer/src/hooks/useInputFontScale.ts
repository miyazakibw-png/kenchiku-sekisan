import { useEffect } from "react";
import type { InputFontScale } from "@shared/types";

export const DEFAULT_INPUT_FONT_SCALE: InputFontScale = 1;

const INPUT_LINE_RATIO_FALLBACK = 1.2;
const INPUT_SCALE_PROPERTY = "--input-font-scale";
const INPUT_PRESERVED_HEIGHT_PROPERTY = "--input-preserved-height";

let lineHeightRatiosMeasured = false;
let inputHeightObserver: MutationObserver | null = null;
let inputHeightResizeHandler: (() => void) | null = null;
let pendingInputHeights = new Set<TextControl>();
let inputHeightFrame: number | null = null;

function measureLineHeightRatio(fontFamily: string, text = "Mg"): number {
  const sample = document.createElement("span");
  Object.assign(sample.style, {
    position: "absolute",
    visibility: "hidden",
    display: "inline-block",
    fontFamily,
    fontSize: "100px",
    lineHeight: "normal",
    whiteSpace: "nowrap",
    padding: "0",
    margin: "0",
    border: "0",
  });
  sample.textContent = text;
  document.body.append(sample);
  try {
    const ratio = sample.getBoundingClientRect().height / 100;
    return Number.isFinite(ratio) && ratio > 0
      ? ratio
      : INPUT_LINE_RATIO_FALLBACK;
  } finally {
    sample.remove();
  }
}

function measureInputLineHeightRatios(): void {
  if (lineHeightRatiosMeasured) return;
  lineHeightRatiosMeasured = true;

  const root = document.documentElement;
  try {
    const body = document.body;
    if (!body) throw new Error("Document body is not available");
    const appFontFamily = getComputedStyle(body).fontFamily;
    const appLineRatio = measureLineHeightRatio(appFontFamily);
    root.style.setProperty("--input-line-ratio", String(appLineRatio));
    root.style.setProperty(
      "--input-cjk-line-ratio",
      String(measureLineHeightRatio(appFontFamily, "あ")),
    );

    const input = document.createElement("input");
    input.type = "text";
    Object.assign(input.style, {
      position: "absolute",
      visibility: "hidden",
      padding: "0",
      margin: "0",
      border: "0",
    });
    body.append(input);
    let inputFontFamily = "";
    try {
      inputFontFamily = getComputedStyle(input).fontFamily;
    } finally {
      input.remove();
    }

    if (inputFontFamily !== appFontFamily) {
      root.style.setProperty(
        "--input-ua-line-ratio",
        String(measureLineHeightRatio(inputFontFamily)),
      );
    } else {
      root.style.removeProperty("--input-ua-line-ratio");
    }
  } catch {
    root.style.setProperty(
      "--input-line-ratio",
      String(INPUT_LINE_RATIO_FALLBACK),
    );
    root.style.setProperty(
      "--input-cjk-line-ratio",
      String(INPUT_LINE_RATIO_FALLBACK),
    );
    root.style.setProperty(
      "--input-ua-line-ratio",
      String(INPUT_LINE_RATIO_FALLBACK),
    );
  }
}

type TextControl = HTMLInputElement | HTMLTextAreaElement;

function isTextControl(element: Element): element is TextControl {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  );
}

function hasPreservedInputHeight(control: TextControl): boolean {
  return Boolean(
    control.style.getPropertyValue(INPUT_PRESERVED_HEIGHT_PROPERTY),
  );
}

function queueInputHeight(control: TextControl): void {
  if (!control.isConnected || hasPreservedInputHeight(control)) return;
  pendingInputHeights.add(control);
}

function scheduleInputHeightBatch(): void {
  if (inputHeightFrame !== null || pendingInputHeights.size === 0) return;
  inputHeightFrame = window.requestAnimationFrame(() => {
    inputHeightFrame = null;
    const controls = [...pendingInputHeights];
    pendingInputHeights.clear();
    measureInputHeights(controls);
    scheduleInputHeightBatch();
  });
}

function measureInputHeights(controls: Iterable<TextControl>): void {
  const candidates = [...new Set(controls)].filter(
    (control) => control.isConnected && !hasPreservedInputHeight(control),
  );
  const previousScale = new Map<
    TextControl,
    { value: string; priority: string }
  >();

  for (const control of candidates) {
    previousScale.set(control, {
      value: control.style.getPropertyValue(INPUT_SCALE_PROPERTY),
      priority: control.style.getPropertyPriority(INPUT_SCALE_PROPERTY),
    });
    control.style.setProperty(INPUT_SCALE_PROPERTY, "1");
  }

  const heights = candidates.map((control) => ({
    control,
    height: control.offsetHeight,
  }));

  for (const { control, height } of heights) {
    const previous = previousScale.get(control);
    if (previous?.value) {
      control.style.setProperty(
        INPUT_SCALE_PROPERTY,
        previous.value,
        previous.priority,
      );
    } else {
      control.style.removeProperty(INPUT_SCALE_PROPERTY);
    }
    if (
      height > 0 &&
      control.isConnected &&
      !hasPreservedInputHeight(control)
    ) {
      control.style.setProperty(INPUT_PRESERVED_HEIGHT_PROPERTY, `${height}px`);
    }
  }
}

function queueInputHeightsIn(node: Node): void {
  if (node instanceof Element && isTextControl(node)) {
    queueInputHeight(node);
  }
  if (node instanceof Element) {
    node
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea",
      )
      .forEach(queueInputHeight);
  }
}

function queueCurrentInputHeights(): void {
  document
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")
    .forEach(queueInputHeight);
  scheduleInputHeightBatch();
}

function styleVisibilityChanged(record: MutationRecord): boolean {
  const target = record.target;
  if (!(target instanceof Element)) return false;
  const previousStyle = record.oldValue ?? "";
  const currentStyle = target.getAttribute("style") ?? "";
  const value = (style: string, property: string): string =>
    new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, "i")
      .exec(style)?.[1]
      ?.trim() ?? "";
  return (
    value(previousStyle, "display") !== value(currentStyle, "display") ||
    value(previousStyle, "visibility") !== value(currentStyle, "visibility")
  );
}

function clearInputHeightPreservation(): void {
  if (inputHeightFrame !== null) {
    window.cancelAnimationFrame(inputHeightFrame);
    inputHeightFrame = null;
  }
  pendingInputHeights.clear();
  inputHeightObserver?.disconnect();
  inputHeightObserver = null;
  if (inputHeightResizeHandler) {
    window.removeEventListener("resize", inputHeightResizeHandler);
    inputHeightResizeHandler = null;
  }
  document
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")
    .forEach((control) =>
      control.style.removeProperty(INPUT_PRESERVED_HEIGHT_PROPERTY),
    );
}

function observeInputHeights(): void {
  if (inputHeightObserver) return;
  inputHeightObserver = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") {
        record.addedNodes.forEach(queueInputHeightsIn);
        continue;
      }
      if (!(record.target instanceof Element)) continue;
      if (
        isTextControl(record.target) &&
        hasPreservedInputHeight(record.target)
      ) {
        continue;
      }
      if (record.attributeName === "style" && !styleVisibilityChanged(record)) {
        continue;
      }
      queueInputHeightsIn(record.target);
    }
    scheduleInputHeightBatch();
  });
  inputHeightObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "hidden", "style"],
    attributeOldValue: true,
    childList: true,
    subtree: true,
  });

  inputHeightResizeHandler = queueCurrentInputHeights;
  window.addEventListener("resize", inputHeightResizeHandler);
}

export function applyInputFontScale(scale: InputFontScale): void {
  const root = document.documentElement;
  measureInputLineHeightRatios();
  const scaled = scale !== 1;
  if (scaled && !root.classList.contains("input-font-scaled")) {
    measureInputHeights(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea",
      ),
    );
  } else if (!scaled) {
    clearInputHeightPreservation();
  }
  root.style.setProperty("--input-font-scale", String(scale));
  root.classList.toggle("input-font-scaled", scaled);
  if (scaled) observeInputHeights();
}

export function useInputFontScale(): void {
  useEffect(() => {
    void window.sekisan.getInputFontScale().then(applyInputFontScale);
    window.sekisan.onInputFontScaleChanged(applyInputFontScale);
  }, []);
}
