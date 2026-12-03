import { invoke } from '@tauri-apps/api/core';
import { parseVocabularyTxt, type StudyWord } from './studyCore';

let builtinPromise: Promise<StudyWord[]> | null = null;
let vocabularyPromise: Promise<StudyWord[]> | null = null;
let vocabularySource: 'builtin' | 'custom' = 'builtin';

export function loadBuiltinVocabulary(): Promise<StudyWord[]> {
  if (!builtinPromise) {
    builtinPromise = import('../translate/vocabulary.txt?raw').then((mod) => {
      const text = typeof mod.default === 'string' ? mod.default : String(mod.default ?? '');
      return parseVocabularyTxt(text);
    });
  }
  return builtinPromise;
}

/**
 * Returns the custom list when one was imported, otherwise the bundled IELTS list.
 * The bundle import is dynamic so the ~350 KB source text is never parsed on startup.
 */
export function loadStudyVocabulary(force = false): Promise<StudyWord[]> {
  if (force) {
    vocabularyPromise = null;
  }
  if (!vocabularyPromise) {
    vocabularyPromise = (async () => {
      let custom: StudyWord[] = [];
      try {
        custom = await invoke<StudyWord[]>('get_custom_vocabulary');
      } catch {
        custom = [];
      }
      if (Array.isArray(custom) && custom.length > 0) {
        vocabularySource = 'custom';
        return custom;
      }
      vocabularySource = 'builtin';
      return loadBuiltinVocabulary();
    })().catch((err) => {
      vocabularyPromise = null;
      throw err;
    });
  }
  return vocabularyPromise;
}

export function getStudyVocabularySource(): 'builtin' | 'custom' {
  return vocabularySource;
}

export function invalidateStudyVocabulary(): void {
  vocabularyPromise = null;
}
