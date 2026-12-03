/**
 * Pure IELTS study-card helpers.
 *
 * Kept free of DOM / Tauri / network imports so `scripts/test-study-core.mjs` can load it
 * directly under Node, mirroring the existing `cat2dMath.ts` test arrangement.
 */

export type StudyOrder = 'sequential' | 'random';

export interface StudyWord {
  word: string;
  pos: string;
  phonetic?: string;
  meaning: string;
  example: string;
  extra: string;
  category: string;
}

export interface StudyPickState {
  cursor: number;
  lastIndex: number;
}

export interface StudyPickResult {
  word: StudyWord;
  index: number;
  next: StudyPickState;
}

export const EMPTY_STUDY_FIELD = '-';

export function normalizeStudyOrder(raw: unknown): StudyOrder {
  return raw === 'sequential' ? 'sequential' : 'random';
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  return text === '-' ? '' : text;
}

function normalizeRecord(
  raw: Record<string, unknown>,
  fallbackCategory = '',
): StudyWord | null {
  const rawWord = raw.word ?? raw.spell ?? raw.term ?? raw.text ?? '';
  const word = Array.isArray(rawWord)
    ? rawWord.map((part) => (typeof part === 'string' ? part.trim() : '')).filter(Boolean).join(' / ')
    : cleanText(rawWord);
  if (!word) return null;
  return {
    word,
    pos: cleanText(raw.pos ?? raw.partOfSpeech ?? raw.type),
    phonetic: cleanText(raw.phonetic ?? raw.ipa ?? raw.pronunciation ?? raw.reading),
    meaning: cleanText(raw.meaning ?? raw.definition ?? raw.translation ?? raw.cn),
    example: cleanText(raw.example ?? raw.sentence),
    extra: cleanText(raw.extra ?? raw.note),
    category: cleanText(raw.category) || fallbackCategory,
  };
}

function categoryName(label: string): string {
  return label.replace(/^\d+_/, '').trim();
}

/**
 * Parses the upstream `translate/vocabulary.txt` format:
 *
 *   category
 *   +++
 *   word|pos|meaning|example|extra
 *   ---
 *   ...
 *   ===
 *   next category
 */
export function parseVocabularyTxt(text: string): StudyWord[] {
  const normalized = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const contents = normalized
    .split('\n')
    .map((line) => line.trim())
    .join('\n');

  const words: StudyWord[] = [];
  const categories = contents.split('===\n');
  for (const category of categories) {
    const categoryParts = category.split('+++\n');
    if (categoryParts.length < 2) continue;
    const label = categoryName(categoryParts[0].trim());
    const body = categoryParts.slice(1).join('+++\n');
    const groups = body.split('---\n');
    for (const group of groups) {
      for (const rawLine of group.split('\n')) {
        const line = rawLine.trim();
        if (!line) continue;
        const parts = line.split('|');
        const rawWord = (parts[0] ?? '').trim();
        if (!rawWord) continue;
        const variants = rawWord
          .split('/')
          .map((part) => part.trim())
          .filter(Boolean);
        if (variants.length === 0) continue;
        words.push({
          word: variants.join(' / '),
          pos: cleanText(parts[1]),
          phonetic: cleanText(parts[5]),
          meaning: cleanText(parts[2]),
          example: cleanText(parts[3]),
          extra: cleanText(parts[4]),
          category: label,
        });
      }
    }
  }
  if (words.length === 0 && !contents.includes('+++\n')) {
    for (const line of contents.split('\n')) {
      if (!line || line === '===' || line === '---' || line === '+++') continue;
      const parts = line.split('|');
      const rawWord = (parts[0] ?? '').trim();
      if (!rawWord) continue;
      const variants = rawWord
        .split('/')
        .map((part) => part.trim())
        .filter(Boolean);
      if (variants.length === 0) continue;
      words.push({
        word: variants.join(' / '),
        pos: cleanText(parts[1]),
        phonetic: cleanText(parts[5]),
        meaning: cleanText(parts[2]),
        example: cleanText(parts[3]),
        extra: cleanText(parts[4]),
        category: '',
      });
    }
  }
  return words;
}

function flattenVocabularyJson(raw: unknown): StudyWord[] {
  if (Array.isArray(raw)) {
    const out: StudyWord[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const word = normalizeRecord(item as Record<string, unknown>);
      if (word) out.push(word);
    }
    return out;
  }
  if (!raw || typeof raw !== 'object') return [];

  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.words)) {
    return flattenVocabularyJson(obj.words);
  }
  if (typeof obj.word === 'string' || Array.isArray(obj.word)) {
    const word = normalizeRecord(obj);
    return word ? [word] : [];
  }

  const out: StudyWord[] = [];
  for (const [label, value] of Object.entries(obj)) {
    if (!value || typeof value !== 'object') continue;
    const category = categoryName(label);
    const categoryObj = value as Record<string, unknown>;
    const groups = Array.isArray(categoryObj.words) ? categoryObj.words : [];
    for (const group of groups) {
      const items = Array.isArray(group) ? group : [group];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const word = normalizeRecord(item as Record<string, unknown>, category);
        if (word) out.push(word);
      }
    }
  }
  return out;
}

export function parseVocabularyJson(text: string): StudyWord[] {
  try {
    return flattenVocabularyJson(JSON.parse(text));
  } catch {
    return [];
  }
}

/**
 * The upstream `translate/vocabulary.js` is a JSON object wrapped in
 * `const vocabulary = ...` plus `export default vocabulary`.
 * Keep compatibility with that generated file so it can be imported directly.
 */
function parseGeneratedVocabularyJs(text: string): StudyWord[] {
  const assignment = text.match(/(?:const|let|var)\s+vocabulary\s*=\s*/);
  if (!assignment) return [];
  let body = text.slice(assignment.index! + assignment[0].length).trim();
  body = body
    .replace(/;?\s*export\s+default\s+vocabulary\s*;?\s*$/s, '')
    .replace(/;\s*$/, '')
    .trim();
  return parseVocabularyJson(body);
}

export function parseVocabularyImport(text: string, filename = ''): StudyWord[] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const looksJson = /\.json$/i.test(filename) || clean.startsWith('[') || clean.startsWith('{');
  if (looksJson) {
    const fromJson = parseVocabularyJson(clean);
    if (fromJson.length > 0) return fromJson;
  }
  const looksJs =
    /\.(?:js|mjs)$/i.test(filename) || /(?:const|let|var)\s+vocabulary\s*=/.test(clean);
  if (looksJs) {
    return parseGeneratedVocabularyJs(clean);
  }
  return parseVocabularyTxt(text);
}

/**
 * Sequential mode advances a persisted cursor; random mode avoids repeating the previous
 * index when more than one word is available.
 */
export function pickStudyWord(
  words: StudyWord[],
  order: StudyOrder,
  state: StudyPickState,
  rand: () => number = Math.random,
): StudyPickResult | null {
  const total = words.length;
  if (total === 0) return null;

  if (order === 'sequential') {
    const rawCursor = Number.isFinite(state.cursor) ? Math.floor(state.cursor) : 0;
    const index = ((rawCursor % total) + total) % total;
    return {
      word: words[index],
      index,
      next: { cursor: (index + 1) % total, lastIndex: index },
    };
  }

  let index = Math.min(total - 1, Math.max(0, Math.floor(rand() * total)));
  if (total > 1 && index === state.lastIndex) {
    index = (index + 1 + Math.floor(rand() * (total - 1))) % total;
  }
  return {
    word: words[index],
    index,
    next: { cursor: state.cursor, lastIndex: index },
  };
}
