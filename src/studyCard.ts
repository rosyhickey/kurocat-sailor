import { t } from './i18n';
import {
  normalizeStudyOrder,
  pickStudyWord,
  type StudyOrder,
  type StudyPickState,
  type StudyWord,
} from './studyCore';
import { invalidateStudyVocabulary, loadStudyVocabulary } from './studyVocabulary';

export interface StudyCardSettings {
  enabled: boolean;
  seconds: number;
  order: StudyOrder;
}

export interface StudyCardOptions {
  cardEl: HTMLElement | null;
  getSettings: () => StudyCardSettings;
  /** Distance from the window bottom to the card's bottom edge (above the cat's head). */
  getAnchorBottom: () => number;
  /** Pet-stage height excluding temporary bubble headroom. */
  getStageHeight: () => number;
  /** Extra window height the card needs above the base stage. */
  onHeadroomChange: (px: number) => void;
}

const CURSOR_STORAGE_KEY = 'kurocat_study_cursor_v1';
const HIDE_FADE_MS = 180;

function normalizeSeconds(raw: unknown): number {
  const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 8;
  return Math.max(2, Math.min(60, value));
}

function loadCursorState(): StudyPickState {
  try {
    const raw = window.localStorage.getItem(CURSOR_STORAGE_KEY);
    if (!raw) return { cursor: 0, lastIndex: -1 };
    const parsed = JSON.parse(raw) as Partial<StudyPickState>;
    return {
      cursor: Number.isFinite(parsed.cursor) ? Math.max(0, Math.floor(Number(parsed.cursor))) : 0,
      lastIndex: Number.isFinite(parsed.lastIndex)
        ? Math.max(-1, Math.floor(Number(parsed.lastIndex)))
        : -1,
    };
  } catch {
    return { cursor: 0, lastIndex: -1 };
  }
}

export class StudyCardController {
  private readonly cardEl: HTMLElement | null;
  private readonly getSettings: () => StudyCardSettings;
  private readonly getAnchorBottom: () => number;
  private readonly getStageHeight: () => number;
  private readonly onHeadroomChange: (px: number) => void;
  private hideTimer: number | null = null;
  private leaveTimer: number | null = null;
  private requestSeq = 0;
  private pickState: StudyPickState = loadCursorState();
  private requestedHeadroom = 0;

  constructor(options: StudyCardOptions) {
    this.cardEl = options.cardEl;
    this.getSettings = options.getSettings;
    this.getAnchorBottom = options.getAnchorBottom;
    this.getStageHeight = options.getStageHeight;
    this.onHeadroomChange = options.onHeadroomChange;
  }

  public handleHeadTap(): void {
    void this.showNext();
  }

  public reposition(): void {
    if (!this.cardEl || this.cardEl.classList.contains('hidden')) return;
    this.applyAnchor();
    this.measureHeadroom();
  }

  /** Called after the custom list is imported / reset. */
  public resetForNewList(): void {
    this.requestSeq += 1;
    this.pickState = { cursor: 0, lastIndex: -1 };
    this.persistPickState();
    invalidateStudyVocabulary();
    this.hide();
  }

  private async showNext(): Promise<void> {
    const settings = this.getSettings();
    if (!settings.enabled || !this.cardEl) return;

    const requestId = ++this.requestSeq;
    let words: StudyWord[];
    try {
      words = await loadStudyVocabulary();
    } catch {
      if (requestId !== this.requestSeq) return;
      this.renderMessage(t('study.load_error'));
      return;
    }
    if (requestId !== this.requestSeq) return;
    if (words.length === 0) {
      this.renderMessage(t('study.empty'));
      return;
    }

    const picked = pickStudyWord(words, normalizeStudyOrder(settings.order), this.pickState);
    if (!picked) {
      this.renderMessage(t('study.empty'));
      return;
    }
    this.pickState = picked.next;
    this.persistPickState();
    this.renderWord(picked.word);
  }

  private persistPickState(): void {
    try {
      window.localStorage.setItem(CURSOR_STORAGE_KEY, JSON.stringify(this.pickState));
    } catch {
      // Ignore storage quota / sandbox errors.
    }
  }

  private applyAnchor(): void {
    if (!this.cardEl) return;
    const bottom = Number.isFinite(this.getAnchorBottom()) ? this.getAnchorBottom() : 0;
    this.cardEl.style.setProperty('--study-card-bottom', `${Math.max(8, Math.round(bottom + 6))}px`);
  }

  private setRequestedHeadroom(px: number): void {
    const next = Math.max(0, Math.ceil(Number.isFinite(px) ? px : 0));
    if (next === this.requestedHeadroom) return;
    this.requestedHeadroom = next;
    this.onHeadroomChange(next);
  }

  private measureHeadroom(): void {
    if (!this.cardEl || this.cardEl.classList.contains('hidden')) return;
    // Measure the full content even when the card is currently clipped by max-height.
    const contentHeight = Math.max(0, this.cardEl.scrollHeight);
    const stageHeight = Math.max(1, this.getStageHeight());
    const anchorBottom = Math.max(8, Math.round(this.getAnchorBottom() + 6));
    const builtInSpace = Math.max(0, stageHeight - anchorBottom);
    this.setRequestedHeadroom(contentHeight + 10 - builtInSpace);
  }

  private clearTimers(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.leaveTimer !== null) {
      window.clearTimeout(this.leaveTimer);
      this.leaveTimer = null;
    }
  }

  private setField(id: string, value: string): void {
    const el = this.cardEl?.querySelector<HTMLElement>(`#${id}`);
    if (!el) return;
    el.textContent = value;
    el.classList.toggle('hidden', value.length === 0);
  }

  private renderWord(item: StudyWord): void {
    if (!this.cardEl) return;
    this.cardEl.dataset.kind = 'word';
    this.setField('study-word', item.word);
    this.setField('study-pos', item.pos);
    this.setField('study-phonetic', item.phonetic ?? '');
    this.setField('study-meaning', item.meaning);
    this.setField('study-example', item.example);
    this.setField('study-extra', item.extra);
    this.setField('study-category', item.category);
    this.reveal();
  }

  private renderMessage(message: string): void {
    if (!this.cardEl) return;
    this.cardEl.dataset.kind = 'message';
    this.setField('study-word', message);
    this.setField('study-pos', '');
    this.setField('study-phonetic', '');
    this.setField('study-meaning', '');
    this.setField('study-example', '');
    this.setField('study-extra', '');
    this.setField('study-category', '');
    this.reveal();
  }

  private reveal(): void {
    if (!this.cardEl) return;
    this.clearTimers();
    this.applyAnchor();
    this.cardEl.classList.remove('hidden', 'leaving');
    // Restart the pop-in animation even when one card is replacing another.
    this.cardEl.style.animation = 'none';
    void this.cardEl.offsetWidth;
    this.cardEl.style.animation = '';
    this.measureHeadroom();
    const seconds = normalizeSeconds(this.getSettings().seconds);
    this.hideTimer = window.setTimeout(() => this.hide(), seconds * 1000);
  }

  private hide(): void {
    if (!this.cardEl || this.cardEl.classList.contains('hidden')) return;
    this.clearTimers();
    this.cardEl.classList.add('leaving');
    this.leaveTimer = window.setTimeout(() => {
      this.leaveTimer = null;
      this.cardEl?.classList.add('hidden');
      this.cardEl?.classList.remove('leaving');
      this.setRequestedHeadroom(0);
    }, HIDE_FADE_MS);
  }
}
