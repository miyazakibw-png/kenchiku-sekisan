import { describe, expect, it } from "vitest";
import {
  COMMON_DISPLAY_ZOOM_KEY,
  createZoomScreenStack,
  readDisplayZoom,
  SCREEN_DISPLAY_ZOOM_KEY,
  writeDisplayZoom,
  type ZoomStorage,
} from "../../src/renderer/src/hooks/displayZoomStore";

function createStorage(initial: Record<string, string> = {}): ZoomStorage {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe("display zoom store", () => {
  it("uses the common value until a screen has its own value", () => {
    const storage = createStorage({ [COMMON_DISPLAY_ZOOM_KEY]: "0.8" });

    expect(readDisplayZoom(storage, "sheet:room")).toBe(0.8);
    expect(writeDisplayZoom(storage, "sheet:room", 1.1)).toBe(1.1);
    expect(readDisplayZoom(storage, "sheet:room")).toBe(1.1);
    expect(readDisplayZoom(storage, "sheet:frame")).toBe(0.8);
    expect(storage.getItem(COMMON_DISPLAY_ZOOM_KEY)).toBe("0.8");
  });

  it("clamps stored and written values to the supported range", () => {
    const storage = createStorage();

    expect(writeDisplayZoom(storage, "sheet:room", 2)).toBe(1.6);
    expect(readDisplayZoom(storage, "sheet:room")).toBe(1.6);
    storage.setItem(
      SCREEN_DISPLAY_ZOOM_KEY,
      JSON.stringify({ "sheet:room": 0.1 }),
    );
    expect(readDisplayZoom(storage, "sheet:room")).toBe(0.5);
  });

  it("falls back to the common value when the screen map is broken", () => {
    const storage = createStorage({
      [COMMON_DISPLAY_ZOOM_KEY]: "0.75",
      [SCREEN_DISPLAY_ZOOM_KEY]: "{broken",
    });

    expect(readDisplayZoom(storage, "sheet:room")).toBe(0.75);
  });

  it("uses the innermost screen and restores the previous one on unmount", () => {
    const stack = createZoomScreenStack();
    const main = stack.createRegistration();
    const menu = stack.createRegistration();
    const sheet = stack.createRegistration();

    stack.register(sheet, "sheet:room");
    stack.register(menu, "menu:home");
    stack.register(main, "nav:projects");
    expect(stack.getCurrentKey()).toBe("sheet:room");

    stack.unregister(sheet);
    expect(stack.getCurrentKey()).toBe("menu:home");
    stack.unregister(menu);
    expect(stack.getCurrentKey()).toBe("nav:projects");
  });
});
