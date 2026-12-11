/** Pick weekly fasting days: none, vrat food all day, or no food until a time. */
import { useId, useState } from 'react';

import { breakTime, fastingOn, type FastingType } from '../models/plan';
import { useCoach } from '../state/hooks';
import { COACH_NAME } from '../theme';
import { Modal, TimePrompt } from './dialogs';
import { Button, Chip, T } from './ui';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CHOICES: { key: FastingType | 'none'; label: string }[] = [
  { key: 'none', label: 'No fast' },
  { key: 'vrat', label: 'Vrat food' },
  { key: 'untilEvening', label: 'No food until…' },
];

export function FastingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useCoach();
  const id = useId();
  const [timeFor, setTimeFor] = useState<number | null>(null);
  const plan = s.plan;
  const editing = timeFor !== null && plan ? fastingOn(plan, timeFor) : undefined;
  return (
    <Modal open={open} onClose={onClose} sheet labelledBy={id}>
      <T v="title" as="h2" id={id}>
        Fasting days
      </T>
      <T v="small" className="mt-xs">
        Your meals change on these days. You can also just tell {COACH_NAME}, e.g. "I fast on Tuesdays".
      </T>
      {plan &&
        DAY_NAMES.map((day, wd) => {
          const rule = fastingOn(plan, wd);
          const current = rule?.type ?? 'none';
          return (
            <div key={day} style={{ padding: '12px 0' }}>
              <div className="row-flex" style={{ justifyContent: 'space-between', minHeight: 40 }}>
                <T v="title-small" as="h3">
                  {day}
                </T>
                {rule?.type === 'untilEvening' && (
                  <Button kind="text" compact label={`Until ${breakTime(rule)}`} onClick={() => setTimeFor(wd)} />
                )}
              </div>
              <div className="row-flex wrap gap-s mt-xs" role="group" aria-label={`${day} fasting`}>
                {CHOICES.map((ch) => (
                  <Chip
                    key={ch.key}
                    label={ch.label}
                    selected={current === ch.key}
                    onClick={() =>
                      void s.setFasting(
                        wd,
                        ch.key === 'none' ? null : { weekday: wd, type: ch.key, breakAt: ch.key === 'untilEvening' ? '18:00' : null },
                      )
                    }
                  />
                ))}
              </div>
            </div>
          );
        })}
      <Button label="Done" block onClick={onClose} className="mt-m" />
      <TimePrompt
        open={timeFor !== null}
        title="Fast ends at"
        value={editing ? breakTime(editing) : '18:00'}
        onCancel={() => setTimeFor(null)}
        onSave={(t) => {
          const wd = timeFor!;
          setTimeFor(null);
          void s.setFasting(wd, { weekday: wd, type: 'untilEvening', breakAt: t });
        }}
      />
    </Modal>
  );
}
