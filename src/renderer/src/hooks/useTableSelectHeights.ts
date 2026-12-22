import { useEffect } from "react";
import { PRINT_PREVIEW_SELECTOR } from "./useInputFontScale";

const SELECT_HEIGHT_PROPERTY = "--table-select-height";
const MATCH_INPUT_HEIGHT_ATTRIBUTE = "data-match-input-height";
const TEXT_INPUT_TYPES = new Set([
  "text",
  "number",
  "search",
  "tel",
  "email",
  "url",
  "date",
]);

function isTextInput(input: HTMLInputElement): boolean {
  const type = input.getAttribute("type");
  return type === null || TEXT_INPUT_TYPES.has(type.toLowerCase());
}

function queueSelect(
  select: HTMLSelectElement,
  pendingSelects: Set<HTMLSelectElement>,
): void {
  if (select.isConnected) pendingSelects.add(select);
}

function queueRow(
  row: HTMLTableRowElement,
  pendingSelects: Set<HTMLSelectElement>,
): void {
  row.querySelectorAll<HTMLSelectElement>("td select").forEach((select) => {
    if (select.closest("tr") === row) queueSelect(select, pendingSelects);
  });
}

function queueRowsIn(
  element: Element,
  pendingRows: Set<HTMLTableRowElement>,
): void {
  const row = element.closest("tr");
  if (row instanceof HTMLTableRowElement) pendingRows.add(row);
  element
    .querySelectorAll<HTMLTableRowElement>("tr")
    .forEach((nestedRow) => pendingRows.add(nestedRow));
}

function queueAllSelects(pendingSelects: Set<HTMLSelectElement>): void {
  document
    .querySelectorAll<HTMLSelectElement>("td select")
    .forEach((select) => queueSelect(select, pendingSelects));
}

function isSingleSelect(select: HTMLSelectElement): boolean {
  return (
    select.closest("td") !== null &&
    !select.multiple &&
    select.size <= 1 &&
    !select.closest(PRINT_PREVIEW_SELECTOR)
  );
}

function rowInputHeight(row: HTMLTableRowElement): number {
  let height = 0;
  row.querySelectorAll<HTMLInputElement>("input").forEach((input) => {
    if (input.closest("tr") !== row || input.hidden || !isTextInput(input)) {
      return;
    }
    const style = getComputedStyle(input);
    if (style.display === "none" || style.visibility !== "visible") return;
    height = Math.max(height, input.offsetHeight);
  });
  return height;
}

export function useTableSelectHeights(): void {
  useEffect(() => {
    const pendingSelects = new Set<HTMLSelectElement>();
    let frame: number | null = null;

    const schedule = (): void => {
      if (frame !== null || pendingSelects.size === 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        const selects = [...pendingSelects];
        pendingSelects.clear();

        selects.forEach((select) => {
          select.style.removeProperty(SELECT_HEIGHT_PROPERTY);
          select.removeAttribute(MATCH_INPUT_HEIGHT_ATTRIBUTE);
        });

        const referenceHeights = new Map<HTMLTableRowElement, number>();
        const measurements = selects.flatMap((select) => {
          if (!select.isConnected || !isSingleSelect(select)) return [];
          const row = select.closest("tr");
          if (!(row instanceof HTMLTableRowElement)) return [];
          let referenceHeight = referenceHeights.get(row);
          if (referenceHeight === undefined) {
            referenceHeight = rowInputHeight(row);
            referenceHeights.set(row, referenceHeight);
          }
          return [
            {
              select,
              naturalHeight: select.offsetHeight,
              referenceHeight,
            },
          ];
        });

        measurements.forEach(({ select, naturalHeight, referenceHeight }) => {
          if (referenceHeight <= naturalHeight) return;
          select.style.setProperty(
            SELECT_HEIGHT_PROPERTY,
            `${referenceHeight}px`,
          );
          select.setAttribute(MATCH_INPUT_HEIGHT_ATTRIBUTE, "");
        });

        schedule();
      });
    };

    const observer = new MutationObserver((records) => {
      let queueAll = false;
      const pendingRows = new Set<HTMLTableRowElement>();
      for (const record of records) {
        if (record.type === "childList") {
          const targetRow =
            record.target instanceof Element
              ? record.target.closest("tr")
              : null;
          if (targetRow instanceof HTMLTableRowElement) {
            pendingRows.add(targetRow);
          }
          record.addedNodes.forEach((node) => {
            if (node instanceof Element) {
              queueRowsIn(node, pendingRows);
            }
          });
          continue;
        }

        const attribute = record.attributeName ?? "";
        if (record.target === document.documentElement) {
          if (
            attribute === "class" ||
            attribute === "style" ||
            attribute.startsWith("data-")
          ) {
            queueAll = true;
          }
          continue;
        }
        if (
          attribute !== "class" &&
          attribute !== "style" &&
          attribute !== "hidden" &&
          attribute !== "type" &&
          attribute !== "size" &&
          attribute !== "multiple" &&
          !attribute.startsWith("data-")
        ) {
          continue;
        }
        if (
          record.target instanceof HTMLSelectElement &&
          (attribute === "style" || attribute === MATCH_INPUT_HEIGHT_ATTRIBUTE)
        ) {
          continue;
        }
        if (record.target instanceof Element) {
          queueRowsIn(record.target, pendingRows);
        }
      }

      if (queueAll) queueAllSelects(pendingSelects);
      else pendingRows.forEach((row) => queueRow(row, pendingSelects));
      schedule();
    });

    observer.observe(document.documentElement, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    queueAllSelects(pendingSelects);
    schedule();

    return () => {
      observer.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
      pendingSelects.clear();
    };
  }, []);
}
