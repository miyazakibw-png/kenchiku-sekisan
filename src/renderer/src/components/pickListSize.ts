/** 候補一覧の高さ（基本320pxに倍率を掛け、入る高さまで） */
export const PICK_LIST_BASE_HEIGHT = 320;

export function pickListHeight(scale: number, available: number): number {
  return Math.min(PICK_LIST_BASE_HEIGHT * scale, available);
}

export interface PickListBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PickListBoxOptions {
  rect: Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width">;
  zoomFactor: number;
  viewportWidth: number;
  viewportHeight: number;
  desiredWidth: number;
  popupHeightScale: number;
  popupSide?: "right";
  popupColumns: boolean;
  popupBesideInput: boolean;
  popupAnchorRight?: number;
  nextColumnWidth: number;
}

export function calculatePickListBox({
  rect,
  zoomFactor,
  viewportWidth,
  viewportHeight,
  desiredWidth,
  popupHeightScale,
  popupSide,
  popupColumns,
  popupBesideInput,
  popupAnchorRight,
  nextColumnWidth,
}: PickListBoxOptions): PickListBox {
  if (zoomFactor === 1) {
    const width = desiredWidth;
    if (popupSide === "right") {
      const height = pickListHeight(popupHeightScale, viewportHeight - 16);
      let left: number | null = null;
      if (popupAnchorRight !== undefined) {
        const anchoredLeft = popupAnchorRight + 4;
        if (anchoredLeft + width <= viewportWidth - 4) {
          left = anchoredLeft;
        }
      }
      if (left === null) {
        left =
          rect.right + nextColumnWidth + 4 + width <= viewportWidth - 4
            ? rect.right + nextColumnWidth + 4
            : Math.max(4, rect.left - width - 4);
      }
      const top = Math.max(
        4,
        Math.min(rect.top, viewportHeight - height - 4),
      );
      return { left, top, width, height };
    }

    const below = viewportHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const up = below < 160 && above > below;
    const height = pickListHeight(popupHeightScale, up ? above : below);
    return {
      left: popupBesideInput
        ? Math.max(4, Math.min(rect.right + 2, viewportWidth - width - 4))
        : popupColumns
          ? Math.min(rect.left, viewportWidth - width - 4)
          : Math.min(rect.left, viewportWidth - 240),
      top: up ? rect.top - height : rect.bottom,
      width,
      height,
    };
  }

  const edgeGap = 4 * zoomFactor;
  const maxHeight = Math.max(1, viewportHeight - edgeGap * 2);
  const width = Math.max(
    1,
    Math.min(desiredWidth, Math.max(1, viewportWidth - edgeGap * 2)),
  );
  const rectLeft = rect.left * zoomFactor;
  const rectRight = rect.right * zoomFactor;
  const rectTop = rect.top * zoomFactor;
  const rectBottom = rect.bottom * zoomFactor;
  const clamp = (value: number, min: number, max: number): number =>
    Math.max(min, Math.min(value, Math.max(min, max)));

  if (popupSide === "right") {
    const height = Math.max(
      1,
      Math.min(
        pickListHeight(popupHeightScale, viewportHeight - edgeGap * 2),
        maxHeight,
      ),
    );
    let left: number | null = null;
    if (popupAnchorRight !== undefined) {
      const anchoredLeft = popupAnchorRight * zoomFactor + edgeGap;
      if (anchoredLeft + width <= viewportWidth - edgeGap) {
        left = anchoredLeft;
      }
    }
    if (left === null) {
      const skip = nextColumnWidth * zoomFactor;
      left =
        rectRight + skip + edgeGap + width <= viewportWidth - edgeGap
          ? rectRight + skip + edgeGap
          : Math.max(edgeGap, rectLeft - width - edgeGap);
    }
    return {
      left: clamp(left, edgeGap, viewportWidth - width - edgeGap),
      top: clamp(rectTop, edgeGap, viewportHeight - height - edgeGap),
      width,
      height,
    };
  }

  const below = viewportHeight - rectBottom - 8 * zoomFactor;
  const above = rectTop - 8 * zoomFactor;
  const up = below < 160 * zoomFactor && above > below;
  const height = Math.max(
    1,
    Math.min(
      pickListHeight(popupHeightScale, Math.max(1, up ? above : below)),
      maxHeight,
    ),
  );
  const preferredLeft = popupBesideInput
    ? rectRight + 2 * zoomFactor
    : popupColumns
      ? Math.min(rectLeft, viewportWidth - width - edgeGap)
      : Math.min(rectLeft, viewportWidth - 240 * zoomFactor);
  const top = up ? rectTop - height : rectBottom;
  return {
    left: clamp(preferredLeft, edgeGap, viewportWidth - width - edgeGap),
    top: clamp(top, edgeGap, viewportHeight - height - edgeGap),
    width,
    height,
  };
}
