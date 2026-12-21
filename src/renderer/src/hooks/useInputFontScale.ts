import { useEffect } from "react";
import type { InputFontScale } from "@shared/types";

export const DEFAULT_INPUT_FONT_SCALE: InputFontScale = 1;

const INPUT_LINE_RATIO_FALLBACK = 1.2;
const INPUT_SCALE_PROPERTY = "--input-font-scale";
const INPUT_PRESERVED_HEIGHT_PROPERTY = "--input-preserved-height";

let lineHeightRatiosMeasured = false;
let inputHeightObserver: MutationObserver | null = null;
let inputHeightResizeHandler: (() => void) | null = null;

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

function preserveInputHeight(control: TextControl): void {
  if (
    control.style.getPropertyValue(INPUT_PRESERVED_HEIGHT_PROPERTY) ||
    !control.isConnected
  ) {
    return;
  }

  const currentHeight = control.getBoundingClientRect().height;
  if (currentHeight <= 0) return;

  const previousScale = control.style.getPropertyValue(INPUT_SCALE_PROPERTY);
  const previousPriority =
    control.style.getPropertyPriority(INPUT_SCALE_PROPERTY);
  control.style.setProperty(INPUT_SCALE_PROPERTY, "1");
  const unscaledHeight = control.getBoundingClientRect().height;
  if (previousScale) {
    control.style.setProperty(
      INPUT_SCALE_PROPERTY,
      previousScale,
      previousPriority,
    );
  } else {
    control.style.removeProperty(INPUT_SCALE_PROPERTY);
  }

  if (unscaledHeight > 0) {
    control.style.setProperty(
      INPUT_PRESERVED_HEIGHT_PROPERTY,
      `${unscaledHeight}px`,
    );
  }
}

function preserveInputHeightsIn(node: Node): void {
  if (node instanceof Element && isTextControl(node)) {
    preserveInputHeight(node);
  }
  if (node instanceof Element) {
    node
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea",
      )
      .forEach(preserveInputHeight);
  }
}

function preserveCurrentInputHeights(): void {
  document
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")
    .forEach(preserveInputHeight);
}

function clearInputHeightPreservation(): void {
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
        record.addedNodes.forEach(preserveInputHeightsIn);
      } else if (record.target instanceof Element) {
        preserveInputHeightsIn(record.target);
      }
    }
  });
  inputHeightObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "hidden", "style"],
    childList: true,
    subtree: true,
  });

  inputHeightResizeHandler = preserveCurrentInputHeights;
  window.addEventListener("resize", inputHeightResizeHandler);
}

export function applyInputFontScale(scale: InputFontScale): void {
  const root = document.documentElement;
  measureInputLineHeightRatios();
  const scaled = scale !== 1;
  if (scaled && !root.classList.contains("input-font-scaled")) {
    preserveCurrentInputHeights();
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
