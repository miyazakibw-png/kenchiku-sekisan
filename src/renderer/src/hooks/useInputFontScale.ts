import { useEffect } from "react";
import type { InputFontScale } from "@shared/types";

export const DEFAULT_INPUT_FONT_SCALE: InputFontScale = 1;

export function applyInputFontScale(scale: InputFontScale): void {
  document.documentElement.style.setProperty(
    "--input-font-scale",
    String(scale),
  );
}

export function useInputFontScale(): void {
  useEffect(() => {
    void window.sekisan.getInputFontScale().then(applyInputFontScale);
    window.sekisan.onInputFontScaleChanged(applyInputFontScale);
  }, []);
}
