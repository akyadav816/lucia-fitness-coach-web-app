/**
 * Inputs for the one-question-per-screen onboarding: a scroll wheel for numbers
 * (age, height, weight) and large option cards.
 *
 * The wheel works with a mouse wheel, touch, a click on a row, and the
 * keyboard (arrow keys, Page Up/Down, Home/End). Screen readers see it as a
 * spin button with the selected label as its value.
 */
import { useEffect, useRef, useState } from 'react';

import { T, type IconType } from './ui';

const ITEM = 56;

export function WheelPicker({
  labels,
  index,
  onChange,
  width = 120,
  label,
}: {
  labels: string[];
  index: number;
  onChange: (i: number) => void;
  width?: number;
  label: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  const current = useRef(index);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [shown, setShown] = useState(index);
  const clamp = (i: number) => Math.max(0, Math.min(labels.length - 1, i));

  // First render and changes from outside (unit switch, voice pre-fill): move without reporting.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    if (index !== current.current || Math.round(el.scrollTop / ITEM) !== index) {
      current.current = index;
      el.scrollTop = index * ITEM;
    }
  }, [index]);
  const [prevIndex, setPrevIndex] = useState(index);
  if (prevIndex !== index) {
    setPrevIndex(index);
    setShown(index);
  }

  useEffect(() => () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);

  const commit = (i: number) => {
    if (i !== current.current) {
      current.current = i;
      onChange(i);
    }
  };

  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    const i = clamp(Math.round(el.scrollTop / ITEM));
    setShown(i);
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => commit(i), 120);
  };

  const go = (i: number) => {
    const n = clamp(i);
    list.current?.scrollTo({ top: n * ITEM, behavior: 'smooth' });
    setShown(n);
    commit(n);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 };
    if (e.key in step) go(current.current + step[e.key]);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(labels.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div className="wheel" style={{ width }}>
      <div className="band" aria-hidden />
      <div
        ref={list}
        className="list"
        tabIndex={0}
        role="spinbutton"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={labels.length - 1}
        aria-valuenow={shown}
        aria-valuetext={labels[shown]}
        onScroll={onScroll}
        onKeyDown={onKey}
      >
        {labels.map((l, i) => (
          <div key={l + i} className={`item${i === shown ? ' selected' : ''}`} onClick={() => go(i)} aria-hidden>
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A large, single-choice option (radio semantics). */
export function OptionCard({
  icon: Icon,
  title,
  subtitle,
  selected,
  onClick,
}: {
  icon: IconType;
  title: string;
  subtitle?: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={selected} className="option-card" onClick={onClick}>
      <Icon size={26} aria-hidden style={{ flexShrink: 0 }} />
      <span className="grow">
        <T v="title-small" as="span" style={{ display: 'block' }}>
          {title}
        </T>
        {subtitle && (
          <T v="small" as="span" style={{ display: 'block' }}>
            {subtitle}
          </T>
        )}
      </span>
    </button>
  );
}
