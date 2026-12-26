export type ReplayHpChange = {
  kind: 'damage' | 'heal';
  amount: number;
  condition: string;
};

function currentHp(condition: string | undefined): number | null {
  const value = String(condition ?? '').trim();
  if (/^0\s+fnt$/i.test(value)) return 0;
  const match = value.match(/^(\d+)(?:\/\d+)?/);
  return match ? Number(match[1]) : null;
}

/**
 * Recover actual HP lost/healed from Showdown protocol snapshots.
 * The protocol reports remaining HP (for example, 8/43), not damage dealt.
 * Switch/drag events establish the starting HP for each active slot.
 */
export function getReplayHpChanges(battleLog: string[]): Map<number, ReplayHpChange> {
  const hpBySlot = new Map<string, number>();
  const changes = new Map<number, ReplayHpChange>();
  let previousLine = '';
  let previousChange: ReplayHpChange | undefined;

  battleLog.forEach((line, index) => {
    const parts = line.split('|');
    const tag = parts[1];
    const slot = parts[2]?.trim() ?? '';

    if (tag === 'switch' || tag === 'drag') {
      const hp = currentHp(parts[4]);
      if (slot && hp !== null) hpBySlot.set(slot, hp);
      previousLine = line;
      previousChange = undefined;
      return;
    }

    if (tag === '-damage' || tag === '-heal') {
      // Showdown's split protocol repeats the same event for each side's view.
      // Reuse the first computed delta so the UI can deduplicate identical text.
      if (line === previousLine && previousChange) {
        changes.set(index, previousChange);
        return;
      }
      const hp = currentHp(parts[3]);
      const before = hpBySlot.get(slot);
      let change: ReplayHpChange | undefined;
      if (hp !== null && before !== undefined) {
        change = {
          kind: tag === '-damage' ? 'damage' : 'heal',
          amount: Math.max(0, tag === '-damage' ? before - hp : hp - before),
          condition: parts[3],
        };
        changes.set(index, change);
      }
      if (hp !== null && slot) hpBySlot.set(slot, hp);
      previousLine = line;
      previousChange = change;
      return;
    }

    if (tag === '-sethp') {
      const hp = currentHp(parts[3]);
      if (hp !== null && slot) hpBySlot.set(slot, hp);
    } else if (tag === 'faint' && slot) {
      hpBySlot.set(slot, 0);
    }
    previousLine = line;
    previousChange = undefined;
  });

  return changes;
}
