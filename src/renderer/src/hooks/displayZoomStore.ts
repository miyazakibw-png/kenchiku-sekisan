export const COMMON_DISPLAY_ZOOM_KEY = "app.displayZoom";
export const SCREEN_DISPLAY_ZOOM_KEY = "app.displayZoom.byScreen";
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 1.6;

export interface ZoomStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ZoomScreenRegistration {
  token: symbol;
  order: number;
}

export function clampZoom(factor: number): number {
  return Math.min(Math.max(factor, ZOOM_MIN), ZOOM_MAX);
}

function readCommonZoom(storage: ZoomStorage): number {
  const raw = storage.getItem(COMMON_DISPLAY_ZOOM_KEY);
  const parsed = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) ? clampZoom(parsed) : 1;
}

function readScreenZooms(storage: ZoomStorage): Record<string, number> {
  const raw = storage.getItem(SCREEN_DISPLAY_ZOOM_KEY);
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return {};
    return Object.fromEntries(
      Object.entries(parsed)
        .filter(
          (entry): entry is [string, number] =>
            typeof entry[1] === "number" && Number.isFinite(entry[1]),
        )
        .map(([key, factor]) => [key, clampZoom(factor)]),
    );
  } catch {
    return {};
  }
}

export function readDisplayZoom(
  storage: ZoomStorage,
  screenKey: string | null,
): number {
  if (screenKey !== null) {
    const factor = readScreenZooms(storage)[screenKey];
    if (factor !== undefined) return factor;
  }
  return readCommonZoom(storage);
}

export function writeDisplayZoom(
  storage: ZoomStorage,
  screenKey: string,
  factor: number,
): number {
  const clamped = clampZoom(factor);
  storage.setItem(
    SCREEN_DISPLAY_ZOOM_KEY,
    JSON.stringify({ ...readScreenZooms(storage), [screenKey]: clamped }),
  );
  return clamped;
}

export function createZoomScreenStack(): {
  createRegistration: () => ZoomScreenRegistration;
  getCurrentKey: () => string | null;
  register: (registration: ZoomScreenRegistration, key: string) => void;
  subscribe: (listener: () => void) => () => void;
  unregister: (registration: ZoomScreenRegistration) => void;
} {
  const entries: {
    registration: ZoomScreenRegistration;
    key: string;
  }[] = [];
  const listeners = new Set<() => void>();
  let nextOrder = 0;

  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  return {
    createRegistration: () => ({
      token: Symbol("zoom-screen"),
      order: nextOrder++,
    }),
    getCurrentKey: () => entries[entries.length - 1]?.key ?? null,
    register: (registration, key) => {
      const existing = entries.find(
        (entry) => entry.registration.token === registration.token,
      );
      if (existing) {
        if (existing.key === key) return;
        existing.key = key;
      } else {
        entries.push({ registration, key });
        entries.sort(
          (left, right) => left.registration.order - right.registration.order,
        );
      }
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    unregister: (registration) => {
      const index = entries.findIndex(
        (entry) => entry.registration.token === registration.token,
      );
      if (index < 0) return;
      entries.splice(index, 1);
      notify();
    },
  };
}

export const zoomScreenStack = createZoomScreenStack();
