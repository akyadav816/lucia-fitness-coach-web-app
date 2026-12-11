/**
 * Dialogs and sheets.
 *
 * - <Modal>: the accessible base (focus moves in and is restored, Escape and
 *   clicking outside close it, the page behind doesn't scroll).
 * - ask(): an awaitable confirm/alert, like Alert.alert in the Android app.
 *   Rendered by <DialogHost/>, mounted once in App.
 * - <NumberPrompt> (manual steps) and <TimePrompt> (fasting break time, call time).
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Button, T } from './ui';

/** Open modals, innermost last: only the top one reacts to keys and outside clicks. */
const stack: object[] = [];

export function Modal({
  open,
  onClose,
  children,
  sheet,
  labelledBy,
  dismissable = true,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  sheet?: boolean;
  labelledBy?: string;
  dismissable?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The latest onClose, so re-renders (new inline functions) don't re-run the focus logic.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const me = {};
    stack.push(me);
    const isTop = () => stack[stack.length - 1] === me;
    const before = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = box.current?.querySelector<HTMLElement>('[autofocus], input, textarea, button, [href], [tabindex]:not([tabindex="-1"])');
    (first ?? box.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (!isTop()) return;
      if (e.key === 'Escape' && dismissable) {
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key === 'Tab' && box.current) {
        // Keep keyboard focus inside the dialog.
        const items = [...box.current.querySelectorAll<HTMLElement>('input, textarea, button:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')];
        if (!items.length) return;
        const [a, z] = [items[0], items[items.length - 1]];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(me), 1);
      document.body.style.overflow = prevOverflow;
      before?.focus?.();
    };
  }, [open, dismissable]);

  if (!open) return null;
  return createPortal(
    <div
      className={`scrim${sheet ? ' sheet-scrim' : ''}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && dismissable) onClose();
      }}
    >
      <div ref={box} className={sheet ? 'sheet' : 'dialog'} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>
        {sheet && <div className="handle" aria-hidden />}
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ----------------------------------------------------------------------------- ask()

export type DialogButton = { text: string; value: string; kind?: 'filled' | 'text' | 'danger' | 'outlined' };
type Pending = { title: string; message?: string; buttons: DialogButton[]; resolve: (v: string | null) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

/** Close the open dialog with a button's value (null = dismissed). */
function settle(v: string | null) {
  const p = pending;
  if (!p) return;
  pending = null;
  emit();
  p.resolve(v);
}

/** Show a dialog; resolves with the chosen button's value, or null if dismissed. */
export function ask(title: string, message?: string, buttons: DialogButton[] = [{ text: 'OK', value: 'ok' }]): Promise<string | null> {
  pending?.resolve(null);
  return new Promise((resolve) => {
    pending = { title, message, buttons, resolve };
    emit();
  });
}

/** Mounted once (App): renders the dialog requested by ask(). */
export function DialogHost() {
  const p = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => pending,
  );
  const id = useId();
  const close = settle;
  return (
    <Modal open={!!p} onClose={() => close(null)} labelledBy={id}>
      {p && (
        <>
          <T v="title" as="h2" id={id}>
            {p.title}
          </T>
          {p.message && (
            <T v="body-medium" muted className="mt-s" style={{ whiteSpace: 'pre-line' }}>
              {p.message}
            </T>
          )}
          <div className="dialog-actions">
            {p.buttons.map((b, i) => (
              <Button
                key={b.value}
                compact
                kind={b.kind ?? (i === p.buttons.length - 1 ? 'filled' : 'text')}
                label={b.text}
                onClick={() => close(b.value)}
              />
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

// ----------------------------------------------------------------------------- prompts

export function NumberPrompt({
  open,
  title,
  placeholder,
  max = 999_999,
  onCancel,
  onSave,
}: {
  open: boolean;
  title: string;
  placeholder?: string;
  max?: number;
  onCancel: () => void;
  onSave: (n: number) => void;
}) {
  const [text, setText] = useState('');
  const id = useId();
  const save = () => {
    if (!text) return;
    onSave(Math.min(max, Number(text)));
    setText('');
  };
  return (
    <Modal open={open} onClose={onCancel} labelledBy={id}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <T v="title" as="h2" id={id}>
          {title}
        </T>
        <input
          className="field mt-l"
          inputMode="numeric"
          autoFocus
          aria-label={title}
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 6))}
        />
        <div className="dialog-actions">
          <Button kind="text" compact label="Cancel" onClick={onCancel} />
          <Button compact type="submit" label="Save" disabled={!text} />
        </div>
      </form>
    </Modal>
  );
}

/** Pick a time ("HH:MM"). */
export function TimePrompt({
  open,
  title,
  value,
  onCancel,
  onSave,
}: {
  open: boolean;
  title: string;
  value: string;
  onCancel: () => void;
  onSave: (hhmm: string) => void;
}) {
  const [t, setT] = useState(value);
  const id = useId();
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setT(value);
  }
  return (
    <Modal open={open} onClose={onCancel} labelledBy={id}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (/^\d{2}:\d{2}$/.test(t)) onSave(t);
        }}
      >
        <T v="title" as="h2" id={id}>
          {title}
        </T>
        <input className="field mt-l" type="time" step={300} required autoFocus aria-label={title} value={t} onChange={(e) => setT(e.target.value)} />
        <div className="dialog-actions">
          <Button kind="text" compact label="Cancel" onClick={onCancel} />
          <Button compact type="submit" label="Save" />
        </div>
      </form>
    </Modal>
  );
}
