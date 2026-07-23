import * as THREE from 'three';
import type { ViewKey } from '../types';

export interface ViewCamera {
  key: ViewKey;
  camera: THREE.OrthographicCamera;
  /** 指向相机的单位向量（用于烘焙权重 dot(N, viewDir)） */
  viewDir: THREE.Vector3;
}

/** 车轴约定：长轴为 Z，车头 +Z，车左 +X，上 +Y（与 Lynkco09 模型一致） */
const VIEW_DEFS: Record<ViewKey, { dir: THREE.Vector3; up: THREE.Vector3 }> = {
  front: { dir: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0) },
  rear: { dir: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0) },
  left: { dir: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0) },
  right: { dir: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0) },
  top: { dir: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, 1) },
};

/**
 * 依据包围盒构建 5 个正交相机。
 * margin 放大 frustum，保证整车落在图像内且四周留边。
 */
export function buildCameraRig(bounds: THREE.Box3, margin = 1.1): ViewCamera[] {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const D = Math.max(size.x, size.y, size.z) * 2;

  return (Object.keys(VIEW_DEFS) as ViewKey[]).map((key) => {
    const { dir, up } = VIEW_DEFS[key];
    const position = center.clone().addScaledVector(dir, D);

    // 该视角下的画面宽高：与视线垂直的两个包围盒维度
    const w = key === 'left' || key === 'right' ? size.z : size.x;
    const h = key === 'top' ? size.z : size.y;
    const halfW = (w * margin) / 2;
    const halfH = (h * margin) / 2;

    const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, D * 4);
    camera.position.copy(position);
    camera.up.copy(up);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    return { key, camera, viewDir: dir.clone() };
  });
}

/** 世界坐标 → 某视角图像 uv（0..1，原点在图像左下） */
export function projectToView(worldPos: THREE.Vector3, vc: ViewCamera): { u: number; v: number } {
  const p = worldPos
    .clone()
    .applyMatrix4(vc.camera.matrixWorldInverse)
    .applyMatrix4(vc.camera.projectionMatrix);
  return { u: p.x * 0.5 + 0.5, v: p.y * 0.5 + 0.5 };
}
