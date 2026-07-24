import * as THREE from 'three';
import type { ViewKey } from '../types';
import type { ViewCamera } from './cameraRig';

/** 建一个白模临时场景（黏土材质 + 三向光），返回场景与克隆网格 */
function buildClayScene(meshes: THREE.Mesh[]): { scene: THREE.Scene; dispose: () => void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x202430);
  const clay = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.9, metalness: 0 });
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.2));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 6, 4);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6);
  fill.position.set(-4, 2, -3);
  scene.add(fill);

  const clones: THREE.Mesh[] = [];
  meshes.forEach((m) => {
    const c = new THREE.Mesh(m.geometry, clay);
    m.updateWorldMatrix(true, false);
    c.applyMatrix4(m.matrixWorld);
    c.updateMatrixWorld(true);
    scene.add(c);
    clones.push(c);
  });
  return {
    scene,
    dispose: () => {
      clones.forEach((c) => scene.remove(c));
      clay.dispose();
    },
  };
}

/**
 * 把覆盖件网格渲染成 5 个视角的"白模参考图"（dataURL PNG）。
 * 白模 = 浅灰黏土材质 + 三向打光，让 AI 看得清车身结构与线条。
 * 使用独立 renderer，不影响主画布。
 */
export function renderReferenceImages(
  meshes: THREE.Mesh[],
  views: ViewCamera[],
  size = 1024
): Record<ViewKey, string> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    preserveDrawingBuffer: true,
    antialias: true,
  });
  renderer.setSize(size, size, false);

  const { scene, dispose } = buildClayScene(meshes);
  const out = {} as Record<ViewKey, string>;
  for (const vc of views) {
    renderer.render(scene, vc.camera);
    out[vc.key] = canvas.toDataURL('image/png');
  }

  dispose();
  renderer.dispose();
  return out;
}

/**
 * 用指定相机（区域换皮时捕获的用户视角）渲染一张白模参考图。
 */
export function renderReferenceFromCamera(
  meshes: THREE.Mesh[],
  camera: THREE.Camera,
  width: number,
  height: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    preserveDrawingBuffer: true,
    antialias: true,
  });
  renderer.setSize(width, height, false);

  const { scene, dispose } = buildClayScene(meshes);
  renderer.render(scene, camera);
  const out = canvas.toDataURL('image/png');

  dispose();
  renderer.dispose();
  return out;
}
