import * as THREE from 'three';
import { VIEW_KEYS, type ViewKey } from '../types';
import type { ViewCamera } from './cameraRig';

/**
 * 运行时投影车衣材质（方案 B 修订版）。
 *
 * 背景：Lynkco09 的 UV 是平铺纹理 UV（范围远超 [0,1]，多位置共享 texel），
 * 无法烘进唯一贴图。因此不碰 UV —— 在 MeshPhysicalMaterial 上注入投影代码：
 * 每个像素用「绑定姿态世界坐标」反投到 5 张视角生成图，按法线夹角平方权重混合。
 *
 * - 开门跟随：投影矩阵取绑定姿态（门关）时的 modelMatrix，门怎么动图案都在
 * - 跨部件连续：相邻部件采样同一张图
 * - 无接缝：视角间权重渐变
 * - 保留车漆 PBR 质感（clearcoat/metalness 由原材质提供）
 */

export interface WrapProjectionInput {
  views: ViewCamera[];
  images: Record<ViewKey, HTMLImageElement | null>;
  /** 无视角覆盖区域（车底等）的兜底色 */
  fallbackColor: THREE.Color;
}

interface WrapUniforms {
  uBindMatrix: { value: THREE.Matrix4 };
  uVp: { value: THREE.Matrix4[] };
  uViewDir: { value: THREE.Vector3[] };
  uTex: { value: (THREE.Texture | null)[] };
  uEnabled: { value: number[] };
  uFallback: { value: THREE.Color };
}

/**
 * 为指定网格创建/更新车衣投影材质。
 * 必须在绑定姿态（门关好）下调用 —— bindMatrix 取自 mesh.matrixWorld 当前值。
 */
export function applyWrapProjection(
  mesh: THREE.Mesh,
  base: { roughness: number; metalness: number; clearcoat: number; clearcoatRoughness: number },
  input: WrapProjectionInput
): void {
  const bindMatrix = mesh.matrixWorld.clone();

  const vp: THREE.Matrix4[] = [];
  const dirs: THREE.Vector3[] = [];
  const texs: (THREE.Texture | null)[] = [];
  const enabled: number[] = [];
  const viewByKey = new Map(input.views.map((v) => [v.key, v]));
  for (const key of VIEW_KEYS) {
    const vc = viewByKey.get(key);
    const img = input.images[key];
    if (vc && img) {
      vc.camera.updateMatrixWorld(true);
      vp.push(new THREE.Matrix4().multiplyMatrices(vc.camera.projectionMatrix, vc.camera.matrixWorldInverse));
      dirs.push(vc.viewDir.clone());
      const t = new THREE.Texture(img);
      t.needsUpdate = true; // flipY 默认 true：v=1 = 图像上方
      t.colorSpace = THREE.SRGBColorSpace;
      texs.push(t);
      enabled.push(1);
    } else {
      vp.push(new THREE.Matrix4());
      dirs.push(new THREE.Vector3(0, 0, 1));
      texs.push(null);
      enabled.push(0);
    }
  }

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: base.roughness,
    metalness: base.metalness,
    clearcoat: base.clearcoat,
    clearcoatRoughness: base.clearcoatRoughness,
  });

  const uniforms: WrapUniforms = {
    uBindMatrix: { value: bindMatrix },
    uVp: { value: vp },
    uViewDir: { value: dirs },
    uTex: { value: texs },
    uEnabled: { value: enabled },
    uFallback: { value: input.fallbackColor },
  };

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform mat4 uBindMatrix;
         varying vec3 vWrapWorld;
         varying vec3 vWrapNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vWrapWorld = (uBindMatrix * vec4(position, 1.0)).xyz;
         vWrapNormal = normalize(mat3(uBindMatrix) * normal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform mat4 uVp[5];
         uniform vec3 uViewDir[5];
         uniform sampler2D uTex[5];
         uniform float uEnabled[5];
         uniform vec3 uFallback;
         varying vec3 vWrapWorld;
         varying vec3 vWrapNormal;

         vec3 sampleWrap(vec3 n) {
           vec3 acc = vec3(0.0);
           float wsum = 0.0;
           // ANGLE/D3D 要求 sampler 下标为常量 —— 宏手动展开
           #define WRAP_VIEW(i) \
             if (uEnabled[i] > 0.5) { \
               float w = pow(max(dot(n, uViewDir[i]), 0.0), 2.0); \
               if (w > 1e-4) { \
                 vec4 clip = uVp[i] * vec4(vWrapWorld, 1.0); \
                 vec2 tuv = clip.xy / clip.w * 0.5 + 0.5; \
                 if (all(greaterThanEqual(tuv, vec2(0.0))) && all(lessThanEqual(tuv, vec2(1.0)))) { \
                   acc += texture2D(uTex[i], tuv).rgb * w; \
                   wsum += w; \
                 } \
               } \
             }
           WRAP_VIEW(0)
           WRAP_VIEW(1)
           WRAP_VIEW(2)
           WRAP_VIEW(3)
           WRAP_VIEW(4)
           return wsum > 1e-4 ? acc / wsum : uFallback;
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         diffuseColor.rgb *= sampleWrap(normalize(vWrapNormal));`
      );
  };

  // 释放旧投影材质的纹理
  const old = mesh.material as THREE.MeshPhysicalMaterial & { __wrapTexs?: (THREE.Texture | null)[] };
  old?.__wrapTexs?.forEach((t) => t?.dispose());
  old?.dispose?.();

  (mat as unknown as { __wrapTexs: (THREE.Texture | null)[] }).__wrapTexs = texs;
  mesh.material = mat;
}
