import { useEffect } from "react";
import type { InputFontScale } from "@shared/types";

export const DEFAULT_INPUT_FONT_SCALE: InputFontScale = 1;

const INPUT_LINE_RATIO_FALLBACK = 1.2;
const INPUT_SCALE_PROPERTY = "--input-font-scale";
const INPUT_PRESERVED_HEIGHT_PROPERTY = "--input-preserved-height";
const INPUT_PRESERVED_ROW_HEIGHT_PROPERTY = "--input-preserved-row-height";
const INPUT_PRESERVED_LINE_HEIGHT_PROPERTY = "--input-preserved-line-height";
const INPUT_PRESERVED_LINE_HEIGHT_SELECTOR =
  ".check-name.calc-value, td.check.number.calc-value, td.num.error";
export const PRINT_PREVIEW_SELECTOR =
  ".calc-print-sheet, .calc-print-page, .aggregate-print-page, .room-calc-print-page, .summary-sheet-print, .summary-sheet-page, .furniture-print";

let lineHeightRatiosMeasured = false;
let inputHeightObserver: MutationObserver | null = null;
let inputHeightResizeHandler: (() => void) | null = null;
let pendingInputHeights = new Set<FormControl>();
let pendingPreservedLineHeights = new Set<HTMLElement>();
let inputHeightFrame: number | null = null;
let pendingBaseScaleMeasurement = false;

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

type FormControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function isFormControl(element: Element): element is FormControl {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  );
}

function hasPreservedInputHeight(control: FormControl): boolean {
  return Boolean(
    control.style.getPropertyValue(INPUT_PRESERVED_HEIGHT_PROPERTY),
  );
}

function hasPreservedInputRowHeight(row: HTMLTableRowElement): boolean {
  return Boolean(
    row.style.getPropertyValue(INPUT_PRESERVED_ROW_HEIGHT_PROPERTY),
  );
}

function queueInputHeight(control: FormControl): void {
  if (!control.isConnected || hasPreservedInputHeight(control)) return;
  pendingInputHeights.add(control);
}

function canPreserveLineHeight(element: HTMLElement): boolean {
  return (
    element.isConnected &&
    !element.closest(PRINT_PREVIEW_SELECTOR) &&
    !element.querySelector("input, select, textarea")
  );
}

function hasPreservedLineHeight(element: HTMLElement): boolean {
  return Boolean(
    element.style.getPropertyValue(INPUT_PRESERVED_LINE_HEIGHT_PROPERTY),
  );
}

function queuePreservedLineHeight(element: HTMLElement): void {
  if (!canPreserveLineHeight(element) || hasPreservedLineHeight(element))
    return;
  pendingPreservedLineHeights.add(element);
}

function scheduleInputHeightBatch(): void {
  if (
    inputHeightFrame !== null ||
    (pendingInputHeights.size === 0 && pendingPreservedLineHeights.size === 0)
  ) {
    return;
  }
  inputHeightFrame = window.requestAnimationFrame(() => {
    inputHeightFrame = null;
    const controls = [...pendingInputHeights];
    pendingInputHeights.clear();
    const lineHeightElements = [...pendingPreservedLineHeights];
    pendingPreservedLineHeights.clear();
    const measureAtBaseScale = pendingBaseScaleMeasurement;
    pendingBaseScaleMeasurement = false;
    const root = document.documentElement;
    const restoreScaledRoot =
      measureAtBaseScale && root.classList.contains("input-font-scaled");
    const previousScale = root.style.getPropertyValue(INPUT_SCALE_PROPERTY);
    const previousScalePriority =
      root.style.getPropertyPriority(INPUT_SCALE_PROPERTY);
    if (restoreScaledRoot) {
      root.classList.remove("input-font-scaled");
      root.style.setProperty(INPUT_SCALE_PROPERTY, "1");
    }
    try {
      measureInputHeights(controls);
      preserveComputedLineHeights(lineHeightElements);
    } finally {
      if (restoreScaledRoot) {
        if (previousScale) {
          root.style.setProperty(
            INPUT_SCALE_PROPERTY,
            previousScale,
            previousScalePriority,
          );
        } else {
          root.style.removeProperty(INPUT_SCALE_PROPERTY);
        }
        root.classList.add("input-font-scaled");
      }
    }
    scheduleInputHeightBatch();
  });
}

function measureInputHeights(controls: Iterable<FormControl>): void {
  const candidates = [...new Set(controls)].filter(
    (control) => control.isConnected && !hasPreservedInputHeight(control),
  );
  const rows = [
    ...new Set(
      candidates.flatMap((control) => {
        const row = control.closest("tr");
        return row instanceof HTMLTableRowElement ? [row] : [];
      }),
    ),
  ].filter((row) => row.isConnected && !hasPreservedInputRowHeight(row));
  const previousScale = new Map<
    FormControl,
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
  const rowHeights = rows.map((row) => ({
    row,
    height: Number.parseFloat(getComputedStyle(row).height),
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
  for (const { row, height } of rowHeights) {
    if (height > 0 && row.isConnected && !hasPreservedInputRowHeight(row)) {
      row.style.setProperty(INPUT_PRESERVED_ROW_HEIGHT_PROPERTY, `${height}px`);
    }
  }
}

function preserveComputedLineHeights(elements: Iterable<HTMLElement>): void {
  const candidates = [...new Set(elements)].filter(
    (element) =>
      canPreserveLineHeight(element) && !hasPreservedLineHeight(element),
  );
  if (candidates.length === 0) return;
  const previousScale = new Map<
    HTMLElement,
    { value: string; priority: string }
  >();
  const previousLineHeight = new Map<
    HTMLElement,
    { value: string; priority: string }
  >();
  for (const element of candidates) {
    previousScale.set(element, {
      value: element.style.getPropertyValue(INPUT_SCALE_PROPERTY),
      priority: element.style.getPropertyPriority(INPUT_SCALE_PROPERTY),
    });
    previousLineHeight.set(element, {
      value: element.style.getPropertyValue(
        INPUT_PRESERVED_LINE_HEIGHT_PROPERTY,
      ),
      priority: element.style.getPropertyPriority(
        INPUT_PRESERVED_LINE_HEIGHT_PROPERTY,
      ),
    });
    element.style.setProperty(INPUT_SCALE_PROPERTY, "1");
    element.style.setProperty(INPUT_PRESERVED_LINE_HEIGHT_PROPERTY, "normal");
  }

  const sampleContainer = document.createElement("div");
  Object.assign(sampleContainer.style, {
    position: "absolute",
    visibility: "hidden",
    left: "-10000px",
    top: "0",
    display: "block",
    margin: "0",
    padding: "0",
    border: "0",
  });
  const rows = candidates.map((element) => {
    const computed = getComputedStyle(element);
    if (computed.lineHeight !== "normal")
      return { element, lineHeight: computed.lineHeight, sample: null };
    const sample = document.createElement("span");
    Object.assign(sample.style, {
      display: "inline-block",
      fontFamily: computed.fontFamily,
      fontSize: computed.fontSize,
      fontWeight: computed.fontWeight,
      fontStyle: computed.fontStyle,
      fontStretch: computed.fontStretch,
      fontVariant: computed.fontVariant,
      letterSpacing: computed.letterSpacing,
      lineHeight: "normal",
      whiteSpace: "nowrap",
      margin: "0",
      padding: "0",
      border: "0",
    });
    sample.textContent = element.textContent?.trim() || "Mg";
    sampleContainer.append(sample);
    return { element, lineHeight: null, sample };
  });
  document.body.append(sampleContainer);
  const lineHeights = rows.map(
    ({ lineHeight, sample }) =>
      lineHeight ?? `${sample?.getBoundingClientRect().height ?? 0}px`,
  );
  sampleContainer.remove();

  rows.forEach(({ element }, index) => {
    const previous = previousScale.get(element);
    if (previous?.value) {
      element.style.setProperty(
        INPUT_SCALE_PROPERTY,
        previous.value,
        previous.priority,
      );
    } else {
      element.style.removeProperty(INPUT_SCALE_PROPERTY);
    }
    const previousMeasuredLineHeight = previousLineHeight.get(element);
    if (previousMeasuredLineHeight?.value) {
      element.style.setProperty(
        INPUT_PRESERVED_LINE_HEIGHT_PROPERTY,
        previousMeasuredLineHeight.value,
        previousMeasuredLineHeight.priority,
      );
    } else {
      element.style.removeProperty(INPUT_PRESERVED_LINE_HEIGHT_PROPERTY);
    }
    if (
      element.isConnected &&
      !hasPreservedLineHeight(element) &&
      Number.parseFloat(lineHeights[index]) > 0
    ) {
      element.style.setProperty(
        INPUT_PRESERVED_LINE_HEIGHT_PROPERTY,
        lineHeights[index],
      );
    }
  });
}

function queueInputHeightsIn(node: Node): void {
  if (node instanceof Element && isFormControl(node)) {
    queueInputHeight(node);
  }
  if (node instanceof Element) {
    node
      .querySelectorAll<FormControl>("input, textarea, select")
      .forEach(queueInputHeight);
    if (
      node instanceof HTMLElement &&
      node.matches(INPUT_PRESERVED_LINE_HEIGHT_SELECTOR)
    ) {
      queuePreservedLineHeight(node);
    }
    node
      .querySelectorAll<HTMLElement>(INPUT_PRESERVED_LINE_HEIGHT_SELECTOR)
      .forEach(queuePreservedLineHeight);
  }
}

function queueCurrentInputHeights(): void {
  document
    .querySelectorAll<FormControl>("input, textarea, select")
    .forEach(queueInputHeight);
  document
    .querySelectorAll<HTMLElement>(INPUT_PRESERVED_LINE_HEIGHT_SELECTOR)
    .forEach(queuePreservedLineHeight);
  scheduleInputHeightBatch();
}

export function remeasureInputHeightsIn(selector: string): void {
  if (!document.documentElement.classList.contains("input-font-scaled")) return;

  const containers = [
    ...document.querySelectorAll<HTMLElement>(selector),
  ].filter((container) => !container.closest(PRINT_PREVIEW_SELECTOR));
  let hasMeasurements = false;
  containers.forEach((container) => {
    const controls =
      container.querySelectorAll<FormControl>("input, textarea, select");
    const lineHeightElements = container.querySelectorAll<HTMLElement>(
      INPUT_PRESERVED_LINE_HEIGHT_SELECTOR,
    );
    hasMeasurements ||= controls.length > 0 || lineHeightElements.length > 0;
    controls.forEach((control) =>
      control.style.removeProperty(INPUT_PRESERVED_HEIGHT_PROPERTY),
    );
    container
      .querySelectorAll<HTMLTableRowElement>("tr")
      .forEach((row) =>
        row.style.removeProperty(INPUT_PRESERVED_ROW_HEIGHT_PROPERTY),
      );
    lineHeightElements.forEach((element) =>
      element.style.removeProperty(INPUT_PRESERVED_LINE_HEIGHT_PROPERTY),
    );
    queueInputHeightsIn(container);
  });
  if (!hasMeasurements) return;
  pendingBaseScaleMeasurement = true;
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
  pendingBaseScaleMeasurement = false;
  pendingInputHeights.clear();
  inputHeightObserver?.disconnect();
  inputHeightObserver = null;
  if (inputHeightResizeHandler) {
    window.removeEventListener("resize", inputHeightResizeHandler);
    inputHeightResizeHandler = null;
  }
  document
    .querySelectorAll<FormControl>("input, textarea, select")
    .forEach((control) =>
      control.style.removeProperty(INPUT_PRESERVED_HEIGHT_PROPERTY),
    );
  document
    .querySelectorAll<HTMLTableRowElement>("tr")
    .forEach((row) =>
      row.style.removeProperty(INPUT_PRESERVED_ROW_HEIGHT_PROPERTY),
    );
  document
    .querySelectorAll<HTMLElement>(INPUT_PRESERVED_LINE_HEIGHT_SELECTOR)
    .forEach((element) =>
      element.style.removeProperty(INPUT_PRESERVED_LINE_HEIGHT_PROPERTY),
    );
  pendingPreservedLineHeights.clear();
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
        isFormControl(record.target) &&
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
      document.querySelectorAll<FormControl>("input, textarea, select"),
    );
    preserveComputedLineHeights(
      document.querySelectorAll<HTMLElement>(
        INPUT_PRESERVED_LINE_HEIGHT_SELECTOR,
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
