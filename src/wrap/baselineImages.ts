import { VIEW_KEYS, type ViewKey } from '../types';

/**
 * 生成 5 张"基准测试图"（不依赖 AI）：白底 + 黑网格 + 中心红十字 + 视角字母。
 * 烘焙正确时，3D 车上应看到跨部件连续对齐的网格线，且字母出现在正确的面上。
 * 用 2D canvas 运行时生成，零二进制资产。
 */
export function makeBaselineImages(size = 1024): Record<ViewKey, HTMLImageElement> {
  const labels: Record<ViewKey, string> = {
    front: 'F 前',
    rear: 'R 后',
    left: 'L 左',
    right: 'R 右',
    top: 'T 顶',
  };
  const out = {} as Record<ViewKey, HTMLImageElement>;
  for (const key of VIEW_KEYS) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(0, 0, size, size);

    // 网格线（每 1/16 一条）
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    const step = size / 16;
    for (let i = 0; i <= 16; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(size, i * step);
      ctx.stroke();
    }

    // 中心红十字
    ctx.strokeStyle = '#e00';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(size / 2 - 60, size / 2);
    ctx.lineTo(size / 2 + 60, size / 2);
    ctx.moveTo(size / 2, size / 2 - 60);
    ctx.lineTo(size / 2, size / 2 + 60);
    ctx.stroke();

    // 视角字母（大，居中偏上）
    ctx.fillStyle = '#06c';
    ctx.font = `bold ${size / 6}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labels[key], size / 2, size / 4);

    // 图像顶部标记（验证方向）：顶端绿色条写 TOP-EDGE
    ctx.fillStyle = '#0a0';
    ctx.fillRect(0, 0, size, 24);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('TOP EDGE', size / 2, 12);

    const img = new Image();
    img.src = canvas.toDataURL('image/png');
    out[key] = img;
  }
  return out;
}

/** 等所有图像加载完成 */
export function waitImages(imgs: Record<ViewKey, HTMLImageElement>): Promise<void> {
  return Promise.all(
    VIEW_KEYS.map(
      (k) =>
        new Promise<void>((resolve) => {
          const img = imgs[k];
          if (img.complete && img.naturalWidth > 0) resolve();
          else {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          }
        })
    )
  ).then(() => undefined);
}
