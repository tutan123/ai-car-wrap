import * as THREE from 'three';
import { VIEW_KEYS, type ViewKey } from '../types';
import type { ViewCamera } from './cameraRig';

export interface BakeInput {
  /** 覆盖件网格（调用方必须已 resetToBindPose 并 updateMatrixWorld） */
  meshes: THREE.Mesh[];
  views: ViewCamera[];
  /** 每个视角的生成图；为 null 的视角不参与烘焙 */
  images: Record<ViewKey, HTMLImageElement | null>;
  textureSize?: number;
}

/**
 * 投影烘焙：把 5 张视角图按相机参数反投影回每个网格的 UV 空间，
 * 权重 = pow(max(dot(N, viewDir), 0), 2)，归一化混合。
 * 返回每网格一张 CanvasTexture（flipY=false, sRGB），可直接作 material.map / GLTF 导出。
 *
 * 方向约定（与 cameraRig.test.ts 一致）：
 *  - 输入视角图：THREE.Texture 默认 flipY=true → v=1 = 图像上方 = 相机 frustum 上方
 *  - 输出贴图：烘焙 RT 的 WebGL 第 0 行 = uv.y=0；读像素后 canvas 第 0 行(顶) = uv.y=0；
 *    CanvasTexture flipY=false 时几何 v=0 采样 canvas 顶行 —— 恒等映射，无需翻转。
 */
export function bakeWrapTextures(input: BakeInput): Map<THREE.Mesh, THREE.Texture> {
  const size = input.textureSize ?? 1024;
  const renderer = getBakeRenderer(size);

  // ---- 准备 5 视角 uniform ----
  const vp: THREE.Matrix4[] = [];
  const dirs: THREE.Vector3[] = [];
  const texs: THREE.Texture[] = [];
  const enabled: number[] = [];
  const viewByKey = new Map(input.views.map((v) => [v.key, v]));
  for (const key of VIEW_KEYS) {
    const vc = viewByKey.get(key);
    const img = input.images[key];
    if (vc && img) {
      vc.camera.updateMatrixWorld(true);
      vp.push(
        new THREE.Matrix4().multiplyMatrices(vc.camera.projectionMatrix, vc.camera.matrixWorldInverse)
      );
      dirs.push(vc.viewDir.clone());
      const t = new THREE.Texture(img);
      t.needsUpdate = true; // flipY 默认 true：v=1 = 图像上方
      t.colorSpace = THREE.SRGBColorSpace;
      texs.push(t);
      enabled.push(1);
    } else {
      vp.push(new THREE.Matrix4());
      dirs.push(new THREE.Vector3(0, 0, 1));
      texs.push(new THREE.Texture());
      enabled.push(0);
    }
  }

  const bakeMat = new THREE.ShaderMaterial({
    uniforms: {
      uVp: { value: vp },
      uViewDir: { value: dirs },
      uTex: { value: texs },
      uEnabled: { value: enabled },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); // 渲染进 UV 空间
      }
    `,
    fragmentShader: /* glsl */ `
      uniform mat4 uVp[5];
      uniform vec3 uViewDir[5];
      uniform sampler2D uTex[5];
      uniform float uEnabled[5];
      varying vec3 vWorld;
      varying vec3 vNormal;

      // 部分驱动（ANGLE/D3D）要求 sampler 下标必须是常量表达式 —— 用宏手动展开 5 个视角
      #define SAMPLE_VIEW(i) \
        if (uEnabled[i] > 0.5) { \
          float w = pow(max(dot(n, uViewDir[i]), 0.0), 2.0); \
          if (w > 1e-4) { \
            vec4 clip = uVp[i] * vec4(vWorld, 1.0); \
            vec2 tuv = clip.xy / clip.w * 0.5 + 0.5; \
            if (all(greaterThanEqual(tuv, vec2(0.0))) && all(lessThanEqual(tuv, vec2(1.0)))) { \
              acc += texture2D(uTex[i], tuv).rgb * w; \
              wsum += w; \
            } \
          } \
        }

      void main() {
        vec3 n = normalize(vNormal);
        vec3 acc = vec3(0.0);
        float wsum = 0.0;
        SAMPLE_VIEW(0)
        SAMPLE_VIEW(1)
        SAMPLE_VIEW(2)
        SAMPLE_VIEW(3)
        SAMPLE_VIEW(4)
        vec3 col = wsum > 1e-4 ? acc / wsum : vec3(0.05); // 无视角覆盖(车底) → 深灰
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const scene = new THREE.Scene();
  const dummyCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const result = new Map<THREE.Mesh, THREE.Texture>();

  const rtA = () =>
    new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
    });

  for (const mesh of input.meshes) {
    const geom = mesh.geometry as THREE.BufferGeometry;
    if (!geom.getAttribute('uv')) {
      console.warn('[baker] 网格缺少 uv，跳过:', mesh.name);
      continue;
    }
    const bakeMesh = new THREE.Mesh(geom, bakeMat);
    bakeMesh.matrixAutoUpdate = false;
    bakeMesh.matrixWorld.copy(mesh.matrixWorld);
    bakeMesh.frustumCulled = false;
    scene.add(bakeMesh);

    const rt = rtA();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0); // alpha=0 标记"未写入"，供 dilation 识别
    renderer.clear();
    renderer.render(scene, dummyCam);
    scene.remove(bakeMesh);

    const dilated = dilate(renderer, rt, size, 3);
    const canvasTex = renderTargetToCanvasTexture(renderer, dilated, size);
    // 调试钩子：收集烘焙结果 canvas + UV 范围，便于在浏览器控制台/自动化里检查
    const uvAttr = geom.getAttribute('uv');
    let uMin = Infinity, vMin = Infinity, uMax = -Infinity, vMax = -Infinity;
    for (let i = 0; i < uvAttr.count; i++) {
      uMin = Math.min(uMin, uvAttr.getX(i));
      uMax = Math.max(uMax, uvAttr.getX(i));
      vMin = Math.min(vMin, uvAttr.getY(i));
      vMax = Math.max(vMax, uvAttr.getY(i));
    }
    (window as unknown as { __bakeDebug?: object[] }).__bakeDebug ??= [];
    (window as unknown as { __bakeDebug: object[] }).__bakeDebug.push({
      name: mesh.name,
      uvRange: [uMin.toFixed(3), vMin.toFixed(3), uMax.toFixed(3), vMax.toFixed(3)],
      dataUrl: canvasTex.image.toDataURL('image/png'),
    });
    result.set(mesh, canvasTex);

    rt.dispose();
    dilated.dispose();
  }

  texs.forEach((t) => t.dispose());
  bakeMat.dispose();
  renderer.setRenderTarget(null);
  return result;
}

// ---- 内部：边缘扩张（dilation），防止 UV 岛外露出黑缝 ----

const DILATE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const DILATE_FRAG = /* glsl */ `
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D(uSrc, vUv);
    if (c.a > 0.5) { gl_FragColor = c; return; }
    vec3 sum = vec3(0.0);
    float cnt = 0.0;
    for (int dx = -1; dx <= 1; dx++) {
      for (int dy = -1; dy <= 1; dy++) {
        if (dx == 0 && dy == 0) continue;
        vec4 s = texture2D(uSrc, vUv + vec2(float(dx), float(dy)) * uTexel);
        if (s.a > 0.5) { sum += s.rgb; cnt += 1.0; }
      }
    }
    gl_FragColor = cnt > 0.0 ? vec4(sum / cnt, 1.0) : vec4(0.0);
  }
`;

function dilate(
  renderer: THREE.WebGLRenderer,
  src: THREE.WebGLRenderTarget,
  size: number,
  iterations: number
): THREE.WebGLRenderTarget {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSrc: { value: src.texture },
      uTexel: { value: new THREE.Vector2(1 / size, 1 / size) },
    },
    vertexShader: DILATE_VERT,
    fragmentShader: DILATE_FRAG,
  });
  const quadScene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let input = src;
  let output = new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
  });

  for (let i = 0; i < iterations; i++) {
    mat.uniforms.uSrc.value = input.texture;
    renderer.setRenderTarget(output);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(quadScene, cam);
    if (input !== src) input.dispose();
    input = output;
    output = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
    });
  }

  output.dispose();
  quad.geometry.dispose();
  mat.dispose();
  return input;
}

// ---- 内部：RT → CanvasTexture（恒等映射，见文件头方向约定） ----

function renderTargetToCanvasTexture(
  renderer: THREE.WebGLRenderer,
  rt: THREE.WebGLRenderTarget,
  size: number
): THREE.CanvasTexture {
  const buf = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const imageData = new ImageData(new Uint8ClampedArray(buf.buffer), size, size);
  ctx.putImageData(imageData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---- 内部：烘焙专用 renderer（懒加载单例，避免挤占 WebGL 上下文） ----

let bakeRenderer: THREE.WebGLRenderer | null = null;
let bakeRendererSize = 0;

function getBakeRenderer(size: number): THREE.WebGLRenderer {
  if (!bakeRenderer) {
    const canvas = document.createElement('canvas');
    bakeRenderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    bakeRendererSize = 0;
  }
  if (bakeRendererSize !== size) {
    bakeRenderer.setSize(size, size, false);
    bakeRendererSize = size;
  }
  return bakeRenderer;
}
