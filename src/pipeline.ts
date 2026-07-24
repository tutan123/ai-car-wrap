import * as THREE from 'three';
import { VIEW_KEYS, type ViewKey } from './types';
import { buildCameraRig, type ViewCamera } from './wrap/cameraRig';
import { renderReferenceImages, renderReferenceFromCamera } from './wrap/referenceRenderer';
import { makeBaselineImages, waitImages } from './wrap/baselineImages';
import { planBrief, generateViewImage } from './api';
import { useWrapStore } from './store';
import type { EditLayer } from './wrap/projectionMaterial';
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

/** 把当前 store 里所有 done 视角的图（+ 编辑层）投影贴回车身 */
async function rebakeAndApply(model: CarWrapModelHandle): Promise<void> {
  const s = useWrapStore.getState();
  model.resetToBindPose();
  const rig = buildCameraRig(model.getBounds());

  const images = {} as Record<ViewKey, HTMLImageElement | null>;
  for (const k of VIEW_KEYS) {
    const v = s.views[k];
    images[k] = v.status === 'done' && v.dataUrl ? await loadImage(v.dataUrl) : null;
  }

  let editLayer: EditLayer | null = null;
  if (s.editLayer) {
    const e = s.editLayer;
    editLayer = {
      image: await loadImage(e.dataUrl),
      vpMatrix: new THREE.Matrix4().fromArray(e.vpMatrix),
      viewDir: new THREE.Vector3().fromArray(e.viewDir),
      center: new THREE.Vector3().fromArray(e.center),
      radius: e.radius,
    };
  }

  model.applyWrapProjectionAll(rig, images, editLayer);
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

/** MiniMax image-01 支持的宽高比 */
const SUPPORTED_RATIOS: [string, number][] = [
  ['1:1', 1],
  ['4:3', 4 / 3],
  ['3:4', 3 / 4],
  ['3:2', 3 / 2],
  ['2:3', 2 / 3],
  ['16:9', 16 / 9],
  ['9:16', 9 / 16],
];

function nearestRatio(aspect: number): [string, number] {
  let best = SUPPORTED_RATIOS[0];
  for (const r of SUPPORTED_RATIOS) {
    if (Math.abs(r[1] - aspect) < Math.abs(best[1] - aspect)) best = r;
  }
  return best;
}

/** 区域换皮：把选中区域按用户指令局部重绘并叠加 */
export async function runRegionEdit(text: string, model: CarWrapModelHandle): Promise<void> {
  const store = useWrapStore.getState();
  const region = store.region;
  if (!region) {
    store.addMessage('agent', '请先点「区域换皮」再在车身上选一个区域。');
    return;
  }
  store.addMessage('user', text);
  store.setPhase('generating', '正在渲染选区视角参考图…');

  try {
    // 1. 用选区时捕获的相机重建视角（宽高比对齐到 MiniMax 支持的最近比例）
    const [ratioName, ratio] = nearestRatio(region.aspect);
    const cam = new THREE.PerspectiveCamera(region.fov, ratio, region.near, region.far);
    cam.matrixWorld.fromArray(region.matrixWorld);
    cam.matrixWorld.decompose(cam.position, cam.quaternion, cam.scale);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    model.resetToBindPose();
    const meshes = model.getBodyMeshes();

    // 2. 渲染该视角白模参考图，并在选区位置画红圈标记（引导 AI 改对地方）
    const W = 1024;
    const H = Math.round(W / ratio);
    const rawRef = renderReferenceFromCamera(meshes, cam, W, H);
    const refImg = await loadImage(rawRef);

    const markerCanvas = document.createElement('canvas');
    markerCanvas.width = W;
    markerCanvas.height = H;
    const ctx = markerCanvas.getContext('2d')!;
    ctx.drawImage(refImg, 0, 0, W, H);
    const center = new THREE.Vector3().fromArray(region.point);
    const ndc = center.clone().project(cam); // 相机此时 matrixWorldInverse 已就绪
    const sx = (ndc.x * 0.5 + 0.5) * W;
    const sy = (0.5 - ndc.y * 0.5) * H; // canvas y 向下
    ctx.strokeStyle = '#ff3355';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.min(W, H) * 0.08, 0, Math.PI * 2);
    ctx.stroke();
    const markedRef = markerCanvas.toDataURL('image/png');

    // 3. MiniMax 局部重绘
    useWrapStore.getState().setPhase('generating', 'AI 正在重绘选区…');
    const prompt =
      'Keep the exact same camera angle, composition and car shape as the reference image. ' +
      `Only modify the car's paint/livery inside the area marked by the red circle: ${text}. ` +
      'Keep everything outside the red circle unchanged. Keep windows, lights, wheels and tires unchanged.';
    const { dataUrl } = await generateViewImage(prompt, markedRef, ratioName);

    // 4. 应用编辑层
    useWrapStore.getState().setEditLayer({
      dataUrl,
      vpMatrix: new THREE.Matrix4()
        .multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
        .toArray(),
      viewDir: region.viewDir,
      center: region.point,
      radius: useWrapStore.getState().editRadius,
    });
    useWrapStore.getState().setPhase('baking', '叠加到车身…');
    await rebakeAndApply(model);
    useWrapStore.getState().setRegion(null);
    useWrapStore.getState().setPhase('done');
    useWrapStore
      .getState()
      .addMessage('agent', '选区已重绘并叠加。不满意可以重新选区再来一次，或调半径。');
  } catch (e) {
    useWrapStore.getState().setPhase('error');
    useWrapStore.getState().addMessage('agent', `区域重绘失败：${(e as Error).message}`);
  }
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

/** 调试用：跳过 AI，直接投影 5 张基准网格图 —— 验证"严丝合缝"的几何正确性 */
export async function runBaselineBake(model: CarWrapModelHandle): Promise<void> {
  const store = useWrapStore.getState();
  store.setPhase('baking', '基准贴图投影中（验证几何对齐）…');
  model.resetToBindPose();
  const rig = buildCameraRig(model.getBounds());
  const images = makeBaselineImages(1024);
  await waitImages(images);
  model.applyWrapProjectionAll(rig, images);
  useWrapStore.getState().setPhase('done');
  useWrapStore
    .getState()
    .addMessage('agent', '基准贴图已投影：检查网格线是否跨部件连续、字母是否出现在正确的面上。');
}
