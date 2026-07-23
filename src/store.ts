import { create } from 'zustand';
import {
  VIEW_KEYS,
  type ChatMessage,
  type DesignBrief,
  type ViewImage,
  type ViewKey,
} from './types';

export type Phase = 'idle' | 'planning' | 'generating' | 'baking' | 'done' | 'error';

export interface HistoryEntry {
  brief: DesignBrief;
  images: Partial<Record<ViewKey, string>>;
}

interface WrapState {
  messages: ChatMessage[];
  brief: DesignBrief | null;
  views: Record<ViewKey, ViewImage>;
  phase: Phase;
  phaseDetail: string;
  doorsOpen: boolean;
  history: HistoryEntry[];
  /** 最近一次的 5 视角白模参考图（单视角重生成时复用） */
  references: Partial<Record<ViewKey, string>>;

  addMessage(role: ChatMessage['role'], text: string): void;
  setPhase(phase: Phase, detail?: string): void;
  setBrief(brief: DesignBrief): void;
  setView(key: ViewKey, patch: Partial<ViewImage>): void;
  setDoorsOpen(open: boolean): void;
  setReferences(refs: Partial<Record<ViewKey, string>>): void;
  pushHistory(): void;
  popHistory(): HistoryEntry | undefined;
}

const initialViews = (): Record<ViewKey, ViewImage> =>
  Object.fromEntries(VIEW_KEYS.map((k) => [k, { key: k, status: 'idle' }])) as Record<
    ViewKey,
    ViewImage
  >;

export const useWrapStore = create<WrapState>((set, get) => ({
  messages: [
    {
      role: 'agent',
      text: '你好！我是车衣设计师。告诉我想贴什么样的车衣，比如「哑光黑改色膜」或「赛博朋克霓虹拉花」。',
    },
  ],
  brief: null,
  views: initialViews(),
  phase: 'idle',
  phaseDetail: '',
  doorsOpen: false,
  history: [],
  references: {},

  addMessage: (role, text) => set((s) => ({ messages: [...s.messages, { role, text }] })),
  setPhase: (phase, detail = '') => set({ phase, phaseDetail: detail }),
  setBrief: (brief) => set({ brief }),
  setView: (key, patch) =>
    set((s) => ({ views: { ...s.views, [key]: { ...s.views[key], ...patch } } })),
  setDoorsOpen: (doorsOpen) => set({ doorsOpen }),
  setReferences: (references) => set({ references }),
  pushHistory: () =>
    set((s) => ({
      history: [
        ...s.history.slice(-9),
        {
          brief: s.brief ?? { mode: 'color', color: { hex: '#bf0012', roughness: 0.45, metalness: 0.4 } },
          images: Object.fromEntries(
            VIEW_KEYS.map((k) => [k, s.views[k].dataUrl ?? null])
          ) as Partial<Record<ViewKey, string>>,
        },
      ],
    })),
  popHistory: () => {
    const h = get().history;
    const last = h[h.length - 1];
    set({ history: h.slice(0, -1) });
    return last;
  },
}));
