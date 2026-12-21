import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getRadicalRedCanonicalSpeciesId } from '../src/lib/team-check-sim-engine';

type Spread = { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
type GistPokemon = {
  species: string;
  item: string | null;
  ability?: string;
  level?: number;
  levelRule?: string;
  nature?: string;
  ivs?: Spread;
  evs?: Spread;
  moves: string[];
};
type GistTrainer = { name: string; sourceId: string; team: GistPokemon[] };

const gistUrl = 'https://gist.githubusercontent.com/Rudo2204/ed23cfda024998b566128318963ea7a5/raw/';
const opponentPath = fileURLToPath(new URL('../src/data/rr41-hardcore-opponents.partial.json', import.meta.url));
const indexPath = fileURLToPath(new URL('../src/data/rr41-hardcore-trainer-index.json', import.meta.url));
const apply = process.argv.includes('--apply');

function parseSpread(value: string): Spread | undefined {
  const spread: Partial<Spread> = {};
  const aliases: Record<string, keyof Spread> = {
    hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spd: 'spd', spe: 'spe',
  };
  for (const part of value.split('/')) {
    const match = part.trim().match(/^(\d+)\s*(HP|Atk|Def|SpA|SpD|Spe)$/i);
    if (!match) continue;
    spread[aliases[match[2].toLowerCase()]] = Number(match[1]);
  }
  const keys: Array<keyof Spread> = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  return keys.every((key) => Number.isInteger(spread[key])) ? spread as Spread : undefined;
}

function parseLevel(value: string): { level?: number; levelRule?: string } {
  const raw = value.trim();
  const exact = raw.match(/^(?:level\s*)?(\d+)$/i);
  if (exact) return { level: Number(exact[1]) };
  const relative = raw.match(/^(?:max\s*level|highest\s*lv)(?:\s*([+-])\s*(\d+))?$/i);
  if (relative) {
    const offset = relative[2] ? ` ${relative[1]} ${relative[2]}` : '';
    return { levelRule: 'Highest Lv' + offset };
  }
  return {};
}

function parseGistTrainers(raw: string): GistTrainer[] {
  const trainers: GistTrainer[] = [];
  let trainer: GistTrainer | null = null;
  let pokemon: GistPokemon | null = null;
  const flushPokemon = () => {
    if (trainer && pokemon) trainer.team.push(pokemon);
    pokemon = null;
  };
  const flushTrainer = () => {
    flushPokemon();
    if (trainer) trainers.push(trainer);
    trainer = null;
  };

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.replace(/^\s*\|\s?/, '').replace(/^#\s*/, '').trim();
    if (!line || line === '```' || line.startsWith('---')) continue;

    const trainerMatch = line.match(/^(.+?)\s+\(id:\s*(0x[0-9a-f]+)\)\s*$/i);
    if (trainerMatch) {
      flushTrainer();
      trainer = { name: trainerMatch[1].trim(), sourceId: trainerMatch[2].toLowerCase(), team: [] };
      continue;
    }

    const pokemonMatch = line.match(/^(.+?)\s+(?:\((?:M|F|Genderless|Gender unknown)\))\s*@\s*(.*)$/i)
      ?? line.match(/^(.+?)\s*@\s*(.*)$/i);
    if (pokemonMatch && trainer) {
      flushPokemon();
      pokemon = {
        species: pokemonMatch[1].trim(),
        item: pokemonMatch[2].trim() || null,
        moves: [],
      };
      continue;
    }
    if (!pokemon) continue;

    if (/^Ability:/i.test(line)) pokemon.ability = line.replace(/^Ability:\s*/i, '').trim();
    else if (/^Level:/i.test(line)) Object.assign(pokemon, parseLevel(line.replace(/^Level:\s*/i, '')));
    else if (/^IVs:/i.test(line)) pokemon.ivs = parseSpread(line.replace(/^IVs:\s*/i, ''));
    else if (/^EVs:/i.test(line)) pokemon.evs = parseSpread(line.replace(/^EVs:\s*/i, ''));
    else if (/^[A-Za-z]+\s+Nature$/i.test(line)) pokemon.nature = line.replace(/\s+Nature$/i, '').trim();
    else if (/^Nature:/i.test(line)) pokemon.nature = line.replace(/^Nature:\s*/i, '').trim();
    else if (line.startsWith('- ')) pokemon.moves.push(line.slice(2).trim());
  }
  flushTrainer();
  return trainers.filter((entry) => entry.team.length > 0);
}

function canonicalSpecies(name: string): string {
  return getRadicalRedCanonicalSpeciesId(name) ?? name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
function sameSpread(a?: Spread, b?: Spread): boolean {
  if (!a || !b) return false;
  return (['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const).every((key) => a[key] === b[key]);
}
function levelRuleIsUnresolved(value?: string): boolean {
  return !value || /see source level offset/i.test(value);
}

async function main() {
  const response = await fetch(gistUrl, { headers: { 'User-Agent': 'RR41-Team-Check-Data-Importer' } });
  if (!response.ok) throw new Error(`Trainer source download failed: HTTP ${response.status}`);
  const raw = await response.text();
  if (raw.length < 10000) throw new Error(`Trainer source unexpectedly short: ${raw.length} characters`);

  const gistTrainers = parseGistTrainers(raw);
  if (gistTrainers.length < 100) throw new Error(`Only parsed ${gistTrainers.length} trainer blocks from the source`);

  const opponents = JSON.parse(await readFile(opponentPath, 'utf8'));
  const trainerIndex = JSON.parse(await readFile(indexPath, 'utf8'));
  const campaignIds = new Set(
    trainerIndex.trainers
      .filter((trainer: any) => !trainer.optional && trainer.order <= 115)
      .map((trainer: any) => trainer.id),
  );

  const report = {
    sourceCharacters: raw.length,
    sourceTrainerBlocks: gistTrainers.length,
    campaignTrainerRecords: 0,
    matchedTrainerRecords: 0,
    matchedPokemon: 0,
    newlyAddedIvSpreads: 0,
    existingIvMatches: 0,
    ivConflicts: [] as Array<{ trainer: string; species: string; current: Spread; source: Spread }>,
    correctedMoveSets: [] as Array<{ trainer: string; species: string; removedMoves: string[] }>,
    missingPokemon: [] as Array<{ trainer: string; trainerId: string; species: string }>,
    ambiguousTrainerMatches: [] as Array<{ trainer: string; trainerId: string; candidates: string[] }>,
    unmatchedTrainerRecords: [] as Array<{ trainer: string; trainerId: string }>,
  };

  for (const record of opponents.trainers) {
    if (!campaignIds.has(record.trainerIndexId)) continue;
    report.campaignTrainerRecords += 1;
    const appSpecies = record.team.map((mon: any) => canonicalSpecies(mon.species));
    const appName = normalizeName(record.name);

    const scoreGroup = (group: GistTrainer[]) => {
      const sourceTeam = group.flatMap((candidate) => candidate.team);
      let overlap = 0;
      let moveOverlap = 0;
      let natureMatches = 0;
      let itemMatches = 0;
      for (const appMon of record.team) {
        const sourceMons = sourceTeam.filter((sourceMon) =>
          canonicalSpecies(sourceMon.species) === canonicalSpecies(appMon.species),
        );
        if (!sourceMons.length) continue;
        overlap += 1;
        const appMoves = new Set((appMon.moves ?? []).map((move: string) =>
          normalizeName(move).replace(/^hp/, 'hiddenpower'),
        ));
        const bestMoveOverlap = Math.max(0, ...sourceMons.map((sourceMon) =>
          sourceMon.moves.filter((move) =>
            appMoves.has(normalizeName(move).replace(/^hp/, 'hiddenpower')),
          ).length,
        ));
        moveOverlap += bestMoveOverlap;
        if (sourceMons.some((sourceMon) => appMon.nature && sourceMon.nature &&
            normalizeName(appMon.nature) === normalizeName(sourceMon.nature))) natureMatches += 1;
        if (sourceMons.some((sourceMon) => appMon.item && sourceMon.item &&
            normalizeName(appMon.item) === normalizeName(sourceMon.item))) itemMatches += 1;
      }
      const nameMatch = group.length === 1 && normalizeName(group[0].name) === appName;
      return {
        group,
        overlap,
        score: overlap * 100 + moveOverlap * 10 + natureMatches * 3 + itemMatches * 2 + (nameMatch ? 5 : 0),
      };
    };

    let candidateGroups: GistTrainer[][] = [];
    if (record.name.includes('&')) {
      const tokens = record.name.split('&').map((part: string) => normalizeName(part)).filter(Boolean);
      const candidateLists = tokens.map((token: string) =>
        gistTrainers.filter((candidate) => normalizeName(candidate.name).includes(token)),
      );
      const singleBlockMatches = gistTrainers.filter((candidate) =>
        tokens.every((token: string) => normalizeName(candidate.name).includes(token)),
      );
      if (singleBlockMatches.length) {
        const scoredSingleBlocks = singleBlockMatches.map((candidate) => scoreGroup([candidate]))
          .filter((entry) => entry.overlap > 0)
          .sort((a, b) => b.score - a.score);
        if (scoredSingleBlocks.length) {
          const bestScore = scoredSingleBlocks[0].score;
          candidateGroups = [scoredSingleBlocks.filter((entry) => entry.score === bestScore)
            .flatMap((entry) => entry.group)];
        }
      }
      if (!candidateGroups.length && candidateLists.every((list) => list.length > 0)) {
        let combinations: GistTrainer[][] = [[]];
        for (const list of candidateLists) {
          combinations = combinations.flatMap((existing) =>
            list.filter((candidate) => !existing.some((entry) => entry.sourceId === candidate.sourceId))
              .map((candidate) => [...existing, candidate]),
          );
        }
        const scoredGroups = combinations.map((group) => scoreGroup(group))
          .filter((entry) => entry.overlap > 0)
          .sort((a, b) => b.score - a.score);
        if (scoredGroups.length) {
          const best = scoredGroups[0];
          const tied = scoredGroups.filter((entry) => entry.score === best.score);
          candidateGroups = [tied.flatMap((entry) => entry.group)];
        }
      }
    }

    if (!candidateGroups.length) {
      const scored = gistTrainers.map((candidate) => scoreGroup([candidate]))
        .filter((entry) => entry.overlap > 0)
        .sort((a, b) => b.score - a.score);
      if (scored.length) {
        const best = scored[0];
        const tied = scored.filter((entry) => entry.score === best.score);
        if (best.overlap / Math.max(1, record.team.length) >= 0.5) {
          candidateGroups = [tied.flatMap((entry) => entry.group)];
        }
      }
    }

    if (!candidateGroups.length) {
      const scored = gistTrainers.map((candidate) => {
        const sourceSpecies = new Set(candidate.team.map((mon) => canonicalSpecies(mon.species)));
        const overlap = appSpecies.filter((species: string) => sourceSpecies.has(species)).length;
        let moveOverlap = 0;
        let natureMatches = 0;
        let itemMatches = 0;
        for (const appMon of record.team) {
          const sourceMons = candidate.team.filter((sourceMon) =>
            canonicalSpecies(sourceMon.species) === canonicalSpecies(appMon.species),
          );
          for (const sourceMon of sourceMons) {
            const appMoves = new Set((appMon.moves ?? []).map((move: string) =>
              normalizeName(move).replace(/^hp/, 'hiddenpower'),
            ));
            moveOverlap += sourceMon.moves.filter((move) =>
              appMoves.has(normalizeName(move).replace(/^hp/, 'hiddenpower')),
            ).length;
            if (appMon.nature && sourceMon.nature &&
                normalizeName(appMon.nature) === normalizeName(sourceMon.nature)) natureMatches += 1;
            if (appMon.item && sourceMon.item &&
                normalizeName(appMon.item) === normalizeName(sourceMon.item)) itemMatches += 1;
          }
        }
        const nameMatch = normalizeName(candidate.name) === appName;
        const score = overlap * 100 + moveOverlap * 10 + natureMatches * 3 + itemMatches * 2 + (nameMatch ? 5 : 0);
        return { candidate, overlap, nameMatch, moveOverlap, score };
      }).filter((entry) => entry.overlap > 0).sort((a, b) => b.score - a.score);
      if (scored.length) {
        const best = scored[0];
        const tied = scored.filter((entry) => entry.score === best.score);
        if (tied.length > 1 && tied.some((entry) => entry.candidate.sourceId !== best.candidate.sourceId)) {
          report.ambiguousTrainerMatches.push({
            trainer: record.name,
            trainerId: record.trainerIndexId,
            candidates: tied.map((entry) => `${entry.candidate.name} ${entry.candidate.sourceId}`),
          });
          continue;
        }
        if (best.overlap / Math.max(1, record.team.length) >= 0.5) {
          candidateGroups = [[best.candidate]];
        }
      }
    }

    if (!candidateGroups.length) {
      report.unmatchedTrainerRecords.push({ trainer: record.name, trainerId: record.trainerIndexId });
      for (const mon of record.team) report.missingPokemon.push({ trainer: record.name, trainerId: record.trainerIndexId, species: mon.species });
      continue;
    }

    report.matchedTrainerRecords += 1;
    const sourceTeam = candidateGroups.flat().flatMap((candidate) => candidate.team);
    for (const mon of record.team) {
      const targetSpecies = canonicalSpecies(mon.species);
      const matches = sourceTeam.filter((candidate) => canonicalSpecies(candidate.species) === targetSpecies);
      if (!matches.length) {
        report.missingPokemon.push({ trainer: record.name, trainerId: record.trainerIndexId, species: mon.species });
        continue;
      }
      const withIvs = matches.filter((candidate) => candidate.ivs);
      if (!withIvs.length) {
        report.missingPokemon.push({ trainer: record.name, trainerId: record.trainerIndexId, species: mon.species });
        continue;
      }
      const distinct = new Map(withIvs.map((candidate) => [JSON.stringify(candidate.ivs), candidate]));
      if (distinct.size > 1) {
        report.ambiguousTrainerMatches.push({
          trainer: record.name,
          trainerId: record.trainerIndexId,
          candidates: matches.map((candidate) => candidate.species + ' ' + JSON.stringify(candidate.ivs)),
        });
        continue;
      }
      const source = [...distinct.values()][0];
      report.matchedPokemon += 1;
      const sourceMoveIds = source.moves.map((move) => normalizeName(move).replace(/^hp/, 'hiddenpower'));
      const appMoveIds = (mon.moves ?? []).map((move: string) => normalizeName(move).replace(/^hp/, 'hiddenpower'));
      if (source.moves.length >= 1 && source.moves.length <= 4 &&
          appMoveIds.length > sourceMoveIds.length &&
          sourceMoveIds.every((moveId) => appMoveIds.includes(moveId))) {
        const removedMoves = mon.moves.filter((move: string) =>
          !sourceMoveIds.includes(normalizeName(move).replace(/^hp/, 'hiddenpower')),
        );
        mon.moves = source.moves;
        report.correctedMoveSets.push({ trainer: record.name, species: mon.species, removedMoves });
      }
      if (mon.ivs) {
        if (sameSpread(mon.ivs, source.ivs)) report.existingIvMatches += 1;
        else report.ivConflicts.push({ trainer: record.name, species: mon.species, current: mon.ivs, source: source.ivs! });
      } else {
        mon.ivs = source.ivs;
        report.newlyAddedIvSpreads += 1;
      }
      if (source.evs && !mon.evs) mon.evs = source.evs;
      if (levelRuleIsUnresolved(mon.levelRule) && source.levelRule) mon.levelRule = source.levelRule;
      if (!Number.isInteger(mon.level) && Number.isInteger(source.level)) mon.level = source.level;
    }
  }

  const reportPath = fileURLToPath(new URL('./rr41-hardcore-import-report.json', import.meta.url));
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  if (apply) await writeFile(opponentPath, JSON.stringify(opponents, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  console.log(apply ? 'Applied source-verified opponent stat updates.' : 'Dry run only; no opponent data changed.');
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
