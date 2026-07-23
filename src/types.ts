export type ViewKey = 'front' | 'rear' | 'left' | 'right' | 'top';
export const VIEW_KEYS: ViewKey[] = ['front', 'rear', 'left', 'right', 'top'];

export interface DesignBrief {
  mode: 'livery' | 'color';
  /** livery 模式：每个视角的英文生图 prompt */
  views?: Record<ViewKey, string>;
  /** color 模式：改色膜参数 */
  color?: { hex: string; roughness: number; metalness: number };
}

export type ViewStatus = 'idle' | 'pending' | 'done' | 'error';
export interface ViewImage {
  key: ViewKey;
  status: ViewStatus;
  dataUrl?: string;
  error?: string;
}

export interface ChatMessage {
  role: 'user' | 'agent';
  text: string;
}
