import type { ChatMessage, DesignBrief } from './types';
import { parsePlanResponse } from './agent/planner';

/** 调代理的 /api/plan（MiniMax-M3），解析为 DesignBrief（含降级） */
export async function planBrief(userInput: string, history: ChatMessage[]): Promise<DesignBrief> {
  const res = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userInput, history: history.slice(-10) }),
  });
  if (!res.ok) throw new Error(`规划失败: ${(await res.json().catch(() => ({}))).error ?? res.status}`);
  const { text } = (await res.json()) as { text: string };
  return parsePlanResponse(text, userInput);
}

/** 调代理的 /api/image（image-01 图生图），返回 dataURL */
export async function generateViewImage(
  prompt: string,
  referenceDataUrl: string,
  aspectRatio?: string
): Promise<{ dataUrl: string; usedReference: boolean }> {
  const res = await fetch('/api/image', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt, referenceDataUrl, aspectRatio }),
  });
  if (!res.ok) throw new Error(`生图失败: ${(await res.json().catch(() => ({}))).error ?? res.status}`);
  const { imageBase64, usedReference } = (await res.json()) as {
    imageBase64: string;
    usedReference: boolean;
  };
  return { dataUrl: `data:image/png;base64,${imageBase64}`, usedReference };
}
