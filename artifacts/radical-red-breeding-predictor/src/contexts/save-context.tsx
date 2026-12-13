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
} from '@/lib/save-parser';

export type LoadedSave = {
  fileName: string;
  size: number;
  analysis: RadicalRedSaveAnalysis;
};

type SaveContextValue = {
  save: LoadedSave | null;
  uploading: boolean;
  uploadError: string | null;
  openSavePicker: () => void;
};

const SaveContext = createContext<SaveContextValue | null>(null);

export function SaveProvider({ children }: { children: ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [save, setSave] = useState<LoadedSave | null>(null);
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
      setSave({ fileName: file.name, size: file.size, analysis });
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

  return (
    <SaveContext.Provider value={{ save, uploading, uploadError, openSavePicker }}>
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
