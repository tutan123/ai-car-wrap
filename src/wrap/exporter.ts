import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter';

/**
 * 导出带烘焙贴图的整车 GLB。
 * material.map 均为 CanvasTexture（flipY=false），GLTFExporter 可直接内嵌。
 */
export async function exportWrappedGLB(
  root: THREE.Object3D,
  filename = 'lynkco09-wrapped.glb'
): Promise<void> {
  const exporter = new GLTFExporter();
  const glb = await new Promise<ArrayBuffer>((resolvePromise, reject) => {
    exporter.parse(
      root,
      (result) => resolvePromise(result as ArrayBuffer),
      (err) => reject(err),
      { binary: true }
    );
  });
  const blob = new Blob([glb as ArrayBuffer], { type: 'model/gltf-binary' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
