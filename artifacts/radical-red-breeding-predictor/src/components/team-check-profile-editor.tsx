import { useMemo, useState } from 'react';
import {
  readTeamCheckPlayerProfiles,
  serializeTeamCheckPlayerProfiles,
  TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY,
  type TeamCheckPlayerProfile,
  type TeamCheckStatKey,
  type TeamCheckStatValues,
} from '@/lib/team-check-player-data';

const STAT_KEYS: TeamCheckStatKey[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const STAT_LABELS: Record<TeamCheckStatKey, string> = {
  hp: 'HP', atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed',
};
const EMPTY_STATS: Record<TeamCheckStatKey, string> = { hp: '', atk: '', def: '', spa: '', spd: '', spe: '' };

type Props = {
  saveId: string;
  rosterEntryId: string;
  speciesId: number;
  speciesName: string;
};

export default function TeamCheckProfileEditor({ saveId, rosterEntryId, speciesId, speciesName }: Props) {
  const existing = useMemo(() => readTeamCheckPlayerProfiles(
    window.localStorage.getItem(TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY), saveId,
  )[rosterEntryId], [saveId, rosterEntryId]);
  const [level, setLevel] = useState(String(existing?.level ?? ''));
  const [form, setForm] = useState(existing?.form ?? '');
  const [nature, setNature] = useState(existing?.nature ?? '');
  const [ability, setAbility] = useState(existing?.ability ?? '');
  const [heldItem, setHeldItem] = useState(existing?.heldItem ?? '');
  const [ivs, setIvs] = useState<Record<TeamCheckStatKey, string>>(existing ? Object.fromEntries(STAT_KEYS.map((key) => [key, String(existing.ivs[key])])) as Record<TeamCheckStatKey, string> : { ...EMPTY_STATS });
  const [evs, setEvs] = useState<Record<TeamCheckStatKey, string>>(existing ? Object.fromEntries(STAT_KEYS.map((key) => [key, String(existing.evs[key])])) as Record<TeamCheckStatKey, string> : { ...EMPTY_STATS });
  const [moves, setMoves] = useState(Array.from({ length: 4 }, (_, index) => ({
    id: existing?.moves[index]?.id ?? '',
    maxPp: String(existing?.moves[index]?.maxPp ?? ''),
  })));
  const [message, setMessage] = useState('');

  const saveProfile = () => {
    const parsedLevel = Number(level);
    if (STAT_KEYS.some((key) => ivs[key].trim() === '' || evs[key].trim() === '')) {
      setMessage('Enter every IV and EV from the in-game summary. Blank values are not treated as zero.');
      return;
    }
    const cleanMoves = moves.filter((move) => move.id.trim()).map((move) => ({
      id: move.id.trim(),
      maxPp: Number(move.maxPp),
    }));
    const profile: TeamCheckPlayerProfile = {
      rosterEntryId, speciesId, level: parsedLevel, nature: nature.trim(), ability: ability.trim(),
      heldItem: heldItem.trim() || null,
      form: form.trim() || undefined,
      ivs: Object.fromEntries(STAT_KEYS.map((key) => [key, Number(ivs[key])])) as TeamCheckStatValues,
      evs: Object.fromEntries(STAT_KEYS.map((key) => [key, Number(evs[key])])) as TeamCheckStatValues,
      moves: cleanMoves, verifiedFrom: 'manual-entry', updatedAt: Date.now(),
    };
    try {
      const all = readTeamCheckPlayerProfiles(window.localStorage.getItem(TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY), saveId);
      all[rosterEntryId] = profile;
      window.localStorage.setItem(TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY, serializeTeamCheckPlayerProfiles(saveId, all));
      window.dispatchEvent(new Event('rr-team-check-profiles-updated'));
      setMessage('Profile saved on this device.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Profile could not be saved.');
    }
  };

  return (
    <details style={{ marginTop: 8, textAlign: 'left' }}>
      <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
        {existing ? 'Edit battle profile' : 'Enter battle profile'}
      </summary>
      <div style={{ display: 'grid', gap: 8, paddingTop: 10 }}>
        <div style={{ fontSize: 12, opacity: .72 }}>{speciesName} · enter exact in-game values. Nothing is pre-filled with assumed stats. Simulation uses the current trainer level cap, not this recorded level.</div>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>Current level (reference only)
          <input type="number" min="1" max="100" value={level} onChange={(event) => setLevel(event.target.value)} />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>Form / regional variant (optional)
          <input value={form} onChange={(event) => setForm(event.target.value)} placeholder="Exact form name, if different" />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>Nature
          <input value={nature} onChange={(event) => setNature(event.target.value)} placeholder="Exact nature" />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>Randomized ability
          <input value={ability} onChange={(event) => setAbility(event.target.value)} placeholder="Current in-game ability" />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>Held item (optional)
          <input value={heldItem} onChange={(event) => setHeldItem(event.target.value)} placeholder="Current held item, if any" />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
          {STAT_KEYS.map((stat) => (
            <label key={'iv-' + stat} style={{ display: 'grid', gap: 2, fontSize: 11 }}>{STAT_LABELS[stat]} IV
              <input type="number" min="0" max="31" value={ivs[stat]} onChange={(event) => setIvs((current) => ({ ...current, [stat]: event.target.value }))} />
            </label>
          ))}
          {STAT_KEYS.map((stat) => (
            <label key={'ev-' + stat} style={{ display: 'grid', gap: 2, fontSize: 11 }}>{STAT_LABELS[stat]} EV
              <input type="number" min="0" max="252" value={evs[stat]} onChange={(event) => setEvs((current) => ({ ...current, [stat]: event.target.value }))} />
            </label>
          ))}
        </div>
        <strong style={{ fontSize: 12 }}>Current moves / PP overrides (optional)</strong>
        <div style={{ fontSize: 11, opacity: .72 }}>Leave blank to let Team Check score and choose four legal moves for each fight from the save's randomized learnset, relearner and unlocked reusable TMs. Entered PP values override base PP when that move is selected. If a form has no source learnset, enter its verified legal moves manually.</div>
        {moves.map((move, index) => (
          <div key={index} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 70px', gap: 6 }}>
            <input value={move.id} onChange={(event) => setMoves((current) => current.map((item, i) => i === index ? { ...item, id: event.target.value } : item))} placeholder={'Move ' + (index + 1)} />
            <input type="number" min="1" value={move.maxPp} onChange={(event) => setMoves((current) => current.map((item, i) => i === index ? { ...item, maxPp: event.target.value } : item))} placeholder="Max PP" aria-label={'Move ' + (index + 1) + ' max PP'} />
          </div>
        ))}
        <button type="button" onClick={saveProfile} style={{ padding: '9px 12px', borderRadius: 8, fontWeight: 700 }}>Save battle profile</button>
        {message && <div role="status" style={{ fontSize: 12 }}>{message}</div>}
      </div>
    </details>
  );
}
