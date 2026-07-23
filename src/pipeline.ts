import * as THREE from 'three';
import { VIEW_KEYS, type ViewKey } from './types';
import { buildCameraRig, type ViewCamera } from './wrap/cameraRig';
import { renderReferenceImages } from './wrap/referenceRenderer';
import { bakeWrapTextures } from './wrap/baker';
import { makeBaselineImages, waitImages } from './wrap/baselineImages';
import { planBrief, generateViewImage } from './api';
import { useWrapStore } from './store';
import type { CarWrapModelHandle } from './components/CarWrapModel';

/** 简易并发限制 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图像解码失败'));
    img.src = dataUrl;
  });
}

/** 烘焙当前 store 里所有 done 视角的图，贴回车身 */
async function rebakeAndApply(model: CarWrapModelHandle): Promise<void> {
  const s = useWrapStore.getState();
  model.resetToBindPose();
  const meshes = model.getBodyMeshes();
  const rig = buildCameraRig(model.getBounds());

  const images = {} as Record<ViewKey, HTMLImageElement | null>;
  for (const k of VIEW_KEYS) {
    const v = s.views[k];
    images[k] = v.status === 'done' && v.dataUrl ? await loadImage(v.dataUrl) : null;
  }

  const baked = bakeWrapTextures({ meshes, views: rig, images, textureSize: 1024 });
  baked.forEach((tex, mesh) => model.applyWrapTexture(mesh, tex));
}

/** 只用现有视角图重新烘焙（不重新调用 AI —— 修复着色器/调参后免费用） */
export async function rebakeOnly(model: CarWrapModelHandle): Promise<void> {
  const store = useWrapStore.getState();
  const doneCount = VIEW_KEYS.filter((k) => store.views[k].status === 'done').length;
  if (doneCount === 0) {
    store.addMessage('agent', '还没有已生成的视角图，请先在对话里描述车衣。');
    return;
  }
  store.setPhase('baking', '重新烘焙中…');
  await rebakeAndApply(model);
  useWrapStore.getState().setPhase('done');
  useWrapStore.getState().addMessage('agent', '已用现有涂装图重新烘焙。');
}

/** 主入口：用户发起一次车衣请求 */export async function runUserRequest(text: string, model: CarWrapModelHandle): Promise<void> {
  const store = useWrapStore.getState();
  store.addMessage('user', text);
  store.setPhase('planning', '正在理解你的设计意图…');

  try {
    const brief = await planBrief(text, useWrapStore.getState().messages);
    store.setBrief(brief);

    if (brief.mode === 'color' && brief.color) {
      model.setBodyColor(brief.color);
      store.setPhase('done');
      store.addMessage(
        'agent',
        `已换成改色膜：${brief.color.hex}（粗糙度 ${brief.color.roughness.toFixed(2)}，金属度 ${brief.color.metalness.toFixed(2)}）。`
      );
      return;
    }

    if (!brief.views || Object.keys(brief.views).length === 0) {
      throw new Error('规划器没有给出任何视角的设计');
    }
    store.addMessage('agent', '设计方案已生成，开始渲染白模参考图并逐视角生成涂装…');

    // 快照当前成果，支持回退
    useWrapStore.getState().pushHistory();

    // 白模参考图（5 视角全渲，供本次与后续单视角重生成复用）
    model.resetToBindPose();
    const meshes = model.getBodyMeshes();
    const rig = buildCameraRig(model.getBounds());
    const refs = renderReferenceImages(meshes, rig, 1024);
    store.setReferences(refs);

    // 逐视角生成（2 并发；单视角失败不中断）
    useWrapStore.getState().setPhase('generating', 'AI 正在生成涂装视图…');
    const needed = VIEW_KEYS.filter((k) => brief.views![k]);
    await mapLimit(needed, 2, async (k) => {
      const st = useWrapStore.getState();
      st.setView(k, { status: 'pending', error: undefined });
      try {
        const { dataUrl } = await generateViewImage(brief.views![k], refs[k]);
        useWrapStore.getState().setView(k, { status: 'done', dataUrl });
      } catch (e) {
        useWrapStore.getState().setView(k, { status: 'error', error: (e as Error).message });
      }
    });

    const okCount = needed.filter((k) => useWrapStore.getState().views[k].status === 'done').length;
    if (okCount === 0) throw new Error('所有视角的生成都失败了，请稍后再试或换个描述。');

    // 烘焙贴回
    useWrapStore.getState().setPhase('baking', '正在把涂装投影烘焙到车身…');
    await rebakeAndApply(model);
    useWrapStore.getState().setPhase('done');

    const failed = needed.filter((k) => useWrapStore.getState().views[k].status === 'error');
    useWrapStore
      .getState()
      .addMessage(
        'agent',
        failed.length > 0
          ? `已贴好 ${okCount}/5 个视角。${failed.join('、')} 视角生成失败，可点缩略图单独重试。开门检查一下贴合效果吧！`
          : '车衣贴好了！旋转、开门检查一下贴合效果。不满意可以告诉我改哪里，比如「侧面加道黄条纹」。'
      );
  } catch (e) {
    useWrapStore.getState().setPhase('error');
    useWrapStore.getState().addMessage('agent', `出错了：${(e as Error).message}`);
  }
}

/** 单视角重生成（用最新 brief 里该视角的 prompt + 已有参考图） */
export async function regenerateView(key: ViewKey, model: CarWrapModelHandle): Promise<void> {
  const store = useWrapStore.getState();
  const prompt = store.brief?.views?.[key];
  const ref = store.references[key];
  if (!prompt || !ref) {
    store.addMessage('agent', '这个视角还没有设计 prompt，请先在对话里描述想要的车衣。');
    return;
  }
  store.setView(key, { status: 'pending', error: undefined });
  store.setPhase('generating', `正在重新生成 ${key} 视角…`);
  try {
    const { dataUrl } = await generateViewImage(prompt, ref);
    useWrapStore.getState().setView(key, { status: 'done', dataUrl });
    useWrapStore.getState().setPhase('baking', '重新烘焙中…');
    await rebakeAndApply(model);
    useWrapStore.getState().setPhase('done');
    useWrapStore.getState().addMessage('agent', `${key} 视角已重新生成并贴合。`);
  } catch (e) {
    useWrapStore.getState().setView(key, { status: 'error', error: (e as Error).message });
    useWrapStore.getState().setPhase('error');
    useWrapStore.getState().addMessage('agent', `${key} 视角重生成失败：${(e as Error).message}`);
  }
}

/** 调试用：跳过 AI，直接烘焙 5 张基准网格图 —— 验证"严丝合缝"的几何正确性 */
export async function runBaselineBake(model: CarWrapModelHandle): Promise<void> {
  const store = useWrapStore.getState();
  store.setPhase('baking', '基准贴图烘焙中（验证几何对齐）…');
  model.resetToBindPose();
  const meshes = model.getBodyMeshes();
  const rig = buildCameraRig(model.getBounds());
  const images = makeBaselineImages(1024);
  await waitImages(images);
  const baked = bakeWrapTextures({ meshes, views: rig, images, textureSize: 1024 });
  baked.forEach((tex, mesh) => model.applyWrapTexture(mesh, tex));
  useWrapStore.getState().setPhase('done');
  useWrapStore
    .getState()
    .addMessage('agent', '基准贴图已烘焙：检查网格线是否跨部件连续、字母是否出现在正确的面上。');
}
