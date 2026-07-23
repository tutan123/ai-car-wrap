import { VIEW_KEYS, type DesignBrief, type ViewKey } from '../types';

/**
 * 解析规划器（MiniMax-M3）的返回文本为 DesignBrief。
 * 任何解析/校验失败都降级为：livery 模式 + 用户原话作为五视角共用 prompt。
 */
export function parsePlanResponse(rawText: string, userInput: string): DesignBrief {
  const fallback: DesignBrief = {
    mode: 'livery',
    views: Object.fromEntries(VIEW_KEYS.map((k) => [k, userInput])) as Record<ViewKey, string>,
  };

  try {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start < 0 || end <= start) return fallback;
    const parsed = JSON.parse(rawText.slice(start, end + 1));

    if (parsed.mode === 'color' && parsed.color && typeof parsed.color.hex === 'string') {
      const hex = parsed.color.hex;
      if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
      return {
        mode: 'color',
        color: {
          hex,
          roughness: clamp01(Number(parsed.color.roughness ?? 0.5)),
          metalness: clamp01(Number(parsed.color.metalness ?? 0.4)),
        },
      };
    }

    if (parsed.mode === 'livery' && parsed.views && typeof parsed.views === 'object') {
      const views = {} as Record<ViewKey, string>;
      let any = false;
      for (const k of VIEW_KEYS) {
        const v = parsed.views[k];
        if (typeof v === 'string' && v.trim().length > 0) {
          views[k] = v;
          any = true;
        }
      }
      // 修改意图时规划器可能只返回部分视角 —— 允许部分 views（流水线只重生成这些）
      if (any) return { mode: 'livery', views };
    }

    return fallback;
  } catch {
    return fallback;
  }
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0.5;
  return Math.min(1, Math.max(0, n));
}
