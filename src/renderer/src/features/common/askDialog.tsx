import {
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * 「はい／いいえ」の確認を、Windowsの窓ではなく画面の中に出す。
 * Windowsの確認の窓を使うと、閉じたあとも入力先がそちらに残り、
 * 画面の欄に文字が入らなくなることがあるため。
 */
let host: HTMLDivElement | null = null;
let root: Root | null = null;

function moveDialogButtonFocus(
  event: ReactKeyboardEvent<HTMLDivElement>,
  container: HTMLDivElement | null,
): void {
  const direction =
    event.key === "ArrowRight" || event.key === "ArrowDown"
      ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? -1
        : 0;
  if (direction === 0) return;
  if (
    event.nativeEvent.isComposing ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey
  ) {
    event.stopPropagation();
    return;
  }
  event.preventDefault();
  event.stopPropagation();

  const buttons = Array.from(container?.querySelectorAll("button") ?? []);
  if (buttons.length === 0) return;
  const activeIndex = buttons.indexOf(
    document.activeElement as HTMLButtonElement,
  );
  if (activeIndex < 0) {
    buttons[0].focus();
    return;
  }
  buttons[activeIndex + direction]?.focus();
}

function AskBox(props: {
  message: string;
  confirmText: string;
  cancelText: string;
  onAnswer: (answer: boolean) => void;
}): JSX.Element {
  const okRef = useRef<HTMLButtonElement>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    okRef.current?.focus();
  }, []);

  return (
    <div
      className="ask-backdrop"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          props.onAnswer(false);
          return;
        }
        moveDialogButtonFocus(event, buttonsRef.current);
      }}
    >
      <div className="ask-box" role="dialog" aria-modal="true">
        <div className="ask-message">{props.message}</div>
        <div className="ask-buttons" ref={buttonsRef}>
          <button
            type="button"
            ref={okRef}
            className="ask-ok"
            onClick={() => props.onAnswer(true)}
          >
            {props.confirmText}
          </button>
          <button type="button" onClick={() => props.onAnswer(false)}>
            {props.cancelText}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 確認を出して、確定なら true を返す */
export function ask(
  message: string,
  confirmText = "はい",
  cancelText = "いいえ",
): Promise<boolean> {
  if (host === null) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  }
  const opener =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  return new Promise<boolean>((resolve) => {
    const answer = (result: boolean): void => {
      root?.render(null);
      if (opener !== null && document.contains(opener)) opener.focus();
      resolve(result);
    };
    root?.render(
      <AskBox
        message={message}
        confirmText={confirmText}
        cancelText={cancelText}
        onAnswer={answer}
      />,
    );
  });
}

function PickBox(props: {
  message: string;
  choices: string[];
  onAnswer: (answer: number) => void;
}): JSX.Element {
  const firstRef = useRef<HTMLButtonElement>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  return (
    <div
      className="ask-backdrop"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          props.onAnswer(-1);
          return;
        }
        moveDialogButtonFocus(event, buttonsRef.current);
      }}
    >
      <div className="ask-box" role="dialog" aria-modal="true">
        <div className="ask-message">{props.message}</div>
        <div className="ask-buttons" ref={buttonsRef}>
          {props.choices.map((choice, index) => (
            <button
              key={choice}
              type="button"
              ref={index === 0 ? firstRef : undefined}
              className={index === 0 ? "ask-ok" : undefined}
              onClick={() => props.onAnswer(index)}
            >
              {choice}
            </button>
          ))}
          <button type="button" onClick={() => props.onAnswer(-1)}>
            やめる
          </button>
        </div>
      </div>
    </div>
  );
}

/** 複数の選択肢から1つを選ばせる（選んだ番号を返す。やめる・Esc は -1） */
export function pick(message: string, choices: string[]): Promise<number> {
  if (host === null) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  }
  const opener =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  return new Promise<number>((resolve) => {
    const answer = (result: number): void => {
      root?.render(null);
      if (opener !== null && document.contains(opener)) opener.focus();
      resolve(result);
    };
    root?.render(
      <PickBox message={message} choices={choices} onAnswer={answer} />,
    );
  });
}
