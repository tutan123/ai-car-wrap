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

/** 点击选区时捕获的相机信息（用于重建同一视角渲染参考图 + 编辑层投影矩阵） */
export interface RegionPick {
  /** 选中点（绑定姿态世界坐标） */
  point: [number, number, number];
  meshName: string;
  /** 相机世界矩阵 16 元素 */
  matrixWorld: number[];
  fov: number;
  near: number;
  far: number;
  aspect: number;
  /** 指向相机的单位向量 */
  viewDir: [number, number, number];
}

/** 已应用的编辑层（内存态，不落盘） */
export interface EditLayerState {
  dataUrl: string;
  vpMatrix: number[]; // 16 元素
  viewDir: [number, number, number];
  center: [number, number, number];
  radius: number;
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
  /** 区域换皮：选区模式开关 */
  pickMode: boolean;
  /** 当前选中的区域（含相机捕获） */
  region: RegionPick | null;
  /** 区域影响半径（米） */
  editRadius: number;
  /** 当前生效的编辑层 */
  editLayer: EditLayerState | null;

  addMessage(role: ChatMessage['role'], text: string): void;
  setPhase(phase: Phase, detail?: string): void;
  setBrief(brief: DesignBrief): void;
  setView(key: ViewKey, patch: Partial<ViewImage>): void;
  setDoorsOpen(open: boolean): void;
  setReferences(refs: Partial<Record<ViewKey, string>>): void;
  setPickMode(on: boolean): void;
  setRegion(region: RegionPick | null): void;
  setEditRadius(r: number): void;
  setEditLayer(layer: EditLayerState | null): void;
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
  pickMode: false,
  region: null,
  editRadius: 0.4,
  editLayer: null,

  addMessage: (role, text) => set((s) => ({ messages: [...s.messages, { role, text }] })),
  setPhase: (phase, detail = '') => set({ phase, phaseDetail: detail }),
  setBrief: (brief) => set({ brief }),
  setView: (key, patch) =>
    set((s) => ({ views: { ...s.views, [key]: { ...s.views[key], ...patch } } })),
  setDoorsOpen: (doorsOpen) => set({ doorsOpen }),
  setReferences: (references) => set({ references }),
  setPickMode: (pickMode) =>
    // 进入选区模式：清空旧选区；退出：保留选区（handlePick 选完后会退出 pickMode）
    set(pickMode ? { pickMode, region: null } : { pickMode }),
  setRegion: (region) => set({ region }),
  setEditRadius: (editRadius) => set({ editRadius }),
  setEditLayer: (editLayer) => set({ editLayer }),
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
