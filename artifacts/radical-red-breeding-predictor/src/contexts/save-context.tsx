import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import {
  parseRadicalRedSave,
  type RadicalRedSaveAnalysis,
  type RadicalRedSavedPokemon,
} from '@/lib/save-parser';
import { getAbilityPrediction, type AbilityPrediction } from '@/lib/ability-randomizer';
import { speciesById } from '@/lib/run-data';
import itemIdData from '@/data/radical-red-item-id-map.json';

export type LoadedSave = {
  fileName: string;
  size: number;
  analysis: RadicalRedSaveAnalysis;
  versionConfirmed: boolean;
  uploadId?: string;
};

export type TeamCheckRunData = {
  runId: string;
  ready: boolean;
  trainerId: number;
  learnsetRandomizer: boolean;
  restricted: boolean;
  hardcore: boolean;
  itemInventory: Record<string, number>;
  ownedPokemonEvs: Array<Pick<RadicalRedSavedPokemon['evs'], 'atk' | 'def' | 'spa' | 'spe'>>;
  getAbilityPredictionForSpecies: (speciesId: number) => AbilityPrediction | null;
};

type SaveContextValue = {
  save: LoadedSave | null;
  teamCheckRunData: TeamCheckRunData | null;
  uploading: boolean;
  uploadError: string | null;
  openSavePicker: () => void;
  clearSavedSave: () => void;
  confirmGameVersion: (confirmed: boolean) => void;
  catalogMode: 'all' | 'in-game';
  setCatalogMode: (mode: 'all' | 'in-game') => void;
};

const SaveContext = createContext<SaveContextValue | null>(null);
const SAVED_CONFIGURATION_KEY = 'rr-breeding-tool.save-configuration.v1';

function isLoadedSave(value: unknown): value is LoadedSave {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LoadedSave>;
  const analysis = candidate.analysis as
    | Partial<RadicalRedSaveAnalysis>
    | undefined;
  const flags = analysis?.flags as
    | Partial<RadicalRedSaveAnalysis['flags']>
    | undefined;
  const flagNames: (keyof RadicalRedSaveAnalysis['flags'])[] = [
    'speciesRandomizer',
    'scaledSpeciesRandomizer',
    'abilityRandomizer',
    'learnsetRandomizer',
    'hardcore',
    'restricted',
  ];
  if (
    typeof candidate.fileName !== 'string' ||
    !Number.isFinite(candidate.size) ||
    candidate.size! < 0 ||
    typeof candidate.versionConfirmed !== 'boolean' ||
    !analysis ||
    !Number.isInteger(analysis.trainerId) ||
    analysis.trainerId! < 0 ||
    analysis.trainerId! > 0xffffffff ||
    analysis.detectedSaveLayout !== 'firered-128k'
  ) {
    return false;
  }
  return flagNames.every((name) => typeof flags?.[name] === 'boolean');
}

function readSavedConfiguration(): LoadedSave | null {
  const stored = localStorage.getItem(SAVED_CONFIGURATION_KEY);
  if (!stored) return null;
  const value: unknown = JSON.parse(stored);
  return isLoadedSave(value) ? { ...value, uploadId: value.uploadId ?? `legacy-${value.fileName}-${value.size}-${value.analysis.trainerId}` } : null;
}

export function SaveProvider({ children }: { children: ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [save, setSave] = useState<LoadedSave | null>(() => {
    try {
      return readSavedConfiguration();
    } catch (error) {
      console.warn('Could not restore the locally saved configuration.', error);
      return null;
    }
  });
  const [catalogMode, setCatalogModeState] = useState<'all' | 'in-game'>(() => localStorage.getItem('rr-catalog-mode') === 'in-game' ? 'in-game' : 'all');
  const setCatalogMode = useCallback((mode: 'all' | 'in-game') => { setCatalogModeState(mode); localStorage.setItem('rr-catalog-mode', mode); }, []);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const openSavePicker = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setUploading(true);
    setUploadError(null);
    try {
      const analysis = parseRadicalRedSave(await file.arrayBuffer());
      const sameSave = Boolean(save && save.fileName === file.name && save.size === file.size &&
        save.analysis.trainerId === analysis.trainerId);
      const loadedSave = {
        fileName: file.name,
        size: file.size,
        analysis,
        versionConfirmed: true,
        uploadId: sameSave ? save!.uploadId : `${Date.now()}-${file.name}-${file.size}`,
      };
      setSave(loadedSave);
      try {
        localStorage.setItem(
          SAVED_CONFIGURATION_KEY,
          JSON.stringify(loadedSave),
        );
      } catch (error) {
        setUploadError(
          `Save analyzed locally, but its configuration could not be stored on this device: ${
            error instanceof Error ? error.message : 'local storage is unavailable'
          }`,
        );
      }
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : 'This file could not be read as a Radical Red save.',
      );
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  const clearSavedSave = useCallback(() => {
    try {
      localStorage.removeItem(SAVED_CONFIGURATION_KEY);
      setSave(null);
      setUploadError(null);
    } catch (error) {
      setUploadError(
        `Could not clear the locally saved configuration: ${
          error instanceof Error ? error.message : 'local storage is unavailable'
        }`,
      );
    }
  }, []);

  const confirmGameVersion = useCallback(
    (confirmed: boolean) => {
      if (!save) return;
      const updatedSave = { ...save, versionConfirmed: confirmed };
      setSave(updatedSave);
      try {
        localStorage.setItem(
          SAVED_CONFIGURATION_KEY,
          JSON.stringify(updatedSave),
        );
        setUploadError(null);
      } catch (error) {
        setUploadError(
          `The version confirmation could not be stored on this device: ${
            error instanceof Error ? error.message : 'local storage is unavailable'
          }`,
        );
      }
    },
    [save],
  );

  const teamCheckRunData: TeamCheckRunData | null = save ? {
    runId: save.uploadId ?? `legacy-${save.fileName}-${save.size}-${save.analysis.trainerId}`,
    ready: save.versionConfirmed,
    trainerId: save.analysis.trainerId,
    learnsetRandomizer: save.analysis.flags.learnsetRandomizer,
    restricted: save.analysis.flags.restricted,
    hardcore: save.analysis.flags.hardcore,
    ownedPokemonEvs: [...(save.analysis.partyPokemon ?? []), ...(save.analysis.pcPokemon ?? [])]
      .map((pokemon) => ({
        atk: pokemon.evs.atk,
        def: pokemon.evs.def,
        spa: pokemon.evs.spa,
        spe: pokemon.evs.spe,
      })),
    itemInventory: (() => {
      const namesById = new Map<number, string>(Object.entries((itemIdData as { itemKeysById: Record<string, string> }).itemKeysById).map(([id, key]) => [Number(id), key]));
      const counts: Record<string, number> = {};
      for (const item of save.analysis.inventoryItems ?? []) {
        const name = namesById.get(item.itemId);
        if (name) counts[name] = (counts[name] ?? 0) + item.quantity;
      }
      for (const pokemon of [...(save.analysis.partyPokemon ?? []), ...(save.analysis.pcPokemon ?? [])]) {
        const name = namesById.get(pokemon.heldItemId);
        if (name) counts[name] = (counts[name] ?? 0) + 1;
      }
      // Radical Red 4.1 displays the internal Dream Mist item (0x59) as
      // Dream Patch. Preserve the raw key and expose the Team Check alias.
      if (counts.dreammist) {
        counts.dreampatch = (counts.dreampatch ?? 0) + counts.dreammist;
      }
      return counts;
    })(),
    getAbilityPredictionForSpecies: (speciesId: number) => {
      const species = speciesById.get(speciesId);
      return species ? getAbilityPrediction(species, save) : null;
    },
  } : null;

  return (
    <SaveContext.Provider
      value={{
        save,
        teamCheckRunData,
        uploading,
        uploadError,
        openSavePicker,
        clearSavedSave,
        confirmGameVersion,
        catalogMode,
        setCatalogMode,
      }}
    >
      {children}
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        accept=".sav,.srm,.bin"
        onChange={handleFileChange}
        aria-label="Choose a Radical Red save file"
      />
    </SaveContext.Provider>
  );
}

export function useLoadedSave() {
  const context = useContext(SaveContext);
  if (!context) {
    throw new Error('useLoadedSave must be used inside SaveProvider.');
  }
  return context;
}

export function useTeamCheckRunData() {
  const context = useContext(SaveContext);
  if (!context) throw new Error('useTeamCheckRunData must be used inside SaveProvider.');
  return context.teamCheckRunData;
}

export function isSupportedSave(save: LoadedSave | null) {
  return Boolean(
    save?.versionConfirmed &&
      save.analysis.flags.speciesRandomizer &&
      !save.analysis.flags.scaledSpeciesRandomizer,
  );
}
