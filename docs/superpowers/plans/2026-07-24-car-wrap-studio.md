# 车衣 Agent（Car Wrap Studio）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 独立 Web 应用：自然语言描述 → MiniMax 生成车衣图案 → 多视角投影烘焙严丝合缝贴到领克 09 多部件 GLB 上。

**Architecture:** 浏览器端 three.js 完成全部 3D 工作（5 正交视角白模取图 → MiniMax image-01 图生图 → GPU 反投影烘焙进各部件 UV → 贴回材质/导出 GLB）；本地 Node 代理转发 MiniMax-M3（规划）与 image-01（生图），API Key 只在服务端。

**Tech Stack:** Vite + React 18 + TypeScript + three@0.168 + @react-three/fiber@9 + @react-three/drei@10 + zustand + vitest；代理用 Node http（无框架）。

**Spec:** `docs/superpowers/specs/2026-07-24-car-wrap-agent-design.md`

## Global Constraints

- API Key 只允许出现在 `.env`（gitignore）和 `server/` 内，禁止进前端 bundle
- 覆盖件识别规则必须与 `ai-glass-car-control/smart_agent/components/device/lumina/CarModel.tsx` 一致（见 T1）
- 烘焙/取图必须在绑定姿态（门、尾箱全关）下进行
- 四条验收：跨部件连续、开门跟随、全车覆盖、视角过渡无接缝
- three@0.168、fiber@9、drei@10 版本对齐 smart_agent
- 每个 Task 完成后 commit

## File Structure

```
car-wrap-studio/
├── package.json vite.config.ts tsconfig.json index.html .env .gitignore
├── server/proxy.ts            # /api/plan /api/image 两个端点
├── public/models/lynkco09/*.glb  public/env/cubemap/*.jpg  public/draco/
└── src/
    ├── main.tsx App.tsx
    ├── types.ts               # ViewKey/DesignBrief/ViewImage 等共享类型
    ├── wrap/bodyParts.ts      # 覆盖件识别（纯函数，可测）
    ├── wrap/cameraRig.ts      # 5 正交相机 + 投影数学（纯函数，可测）
    ├── wrap/referenceRenderer.ts # 白模参考图渲染（WebGL）
    ├── wrap/baker.ts          # 投影烘焙 shader + dilation + RT→CanvasTexture
    ├── wrap/exporter.ts       # GLTFExporter 封装
    ├── agent/prompts.ts       # 规划器系统提示词
    ├── agent/planner.ts       # 调 /api/plan + JSON 解析降级（纯函数可测）
    ├── api.ts                 # 前端 fetch 封装
    ├── store.ts               # zustand：brief/viewImages/baked/history/phase
    ├── pipeline.ts            # 编排：runPlan→reference→generate→bake→apply
    └── components/
        ├── Viewer.tsx         # Canvas + 轨道 + 开门按钮
        ├── CarWrapModel.tsx   # 载 9 GLB、材质映射、门动画、贴膜材质槽
        ├── ChatPanel.tsx      # 对话
        └── PipelinePanel.tsx  # 步骤状态 + 缩略图 + 单视角重生成 + 导出
```

共享类型（`src/types.ts`，各 Task 以此为契）：

```ts
export type ViewKey = 'front' | 'rear' | 'left' | 'right' | 'top';
export const VIEW_KEYS: ViewKey[] = ['front', 'rear', 'left', 'right', 'top'];
export interface DesignBrief {
  mode: 'livery' | 'color';
  views?: Record<ViewKey, string>;           // livery: 每视角英文 prompt
  color?: { hex: string; roughness: number; metalness: number }; // color 模式
}
export type ViewStatus = 'idle' | 'pending' | 'done' | 'error';
export interface ViewImage { key: ViewKey; status: ViewStatus; dataUrl?: string; error?: string; }
```

---

### Task 0: 项目脚手架

**Files:**
- Create: `package.json` `vite.config.ts` `tsconfig.json` `index.html` `.env` `src/main.tsx` `src/App.tsx`(占位)
- Copy: `public/models/lynkco09/*.glb`、`public/env/cubemap/*.jpg` ← 来自 `ai-glass-car-control/smart_agent/public/data/...`
- Copy: `public/draco/` ← `smart_agent/public/draco/`（若存在，useGLTF 需要 draco 解码器）

**Interfaces:** Produces: 可 `npm run dev` 打开空白页；`npm test` 可跑 vitest。

- [ ] Step 1: 写 package.json。deps: react, react-dom, three@^0.168.0, @react-three/fiber@^9.4.2, @react-three/drei@^10.7.7, zustand@^5；devDeps: typescript, vite@^6, @vitejs/plugin-react, vitest@^3, @types/react, @types/react-dom, @types/three@^0.168.0, jsdom, tsx（跑 server）。scripts: `dev: vite`、`server: tsx watch server/proxy.ts`、`test: vitest run`、`build: tsc -b && vite build`。
- [ ] Step 2: vite.config.ts 配置 proxy：`/api → http://localhost:8787`。
- [ ] Step 3: 拷贝资产（bash cp），确认 9 个 glb + 6 张 cubemap + draco 就位；写 `.env`：`MINIMAX_API_KEY=<用户提供的 key>`；`.gitignore` 已含 `.env`。
- [ ] Step 4: `npm install`，`npm run build` 通过，Commit `chore: scaffold car-wrap-studio`。

### Task 1: bodyParts（TDD）

**Files:** Create `src/wrap/bodyParts.ts`, Test `src/wrap/bodyParts.test.ts`

**Interfaces:** Produces:
```ts
export type PartName = 'EXT'|'LFDoor'|'RFDoor'|'LBDoor'|'RBDoor'|'Trunk'|'Tires'|'INT'|'Sunproof';
export function isBodyPanel(part: PartName, meshName: string): boolean;
```

规则（与 CarModel.tsx 对齐）：EXT→含 `EXT_51|EXT_01|EXT_03`；门/Trunk→含 `01|05|92`；Tires→含 `Tire_01|Tire_14`；INT/Sunproof→恒 false。

- [ ] Step 1: 写失败测试：EXT_51 翼子板 true、EXT_06 玻璃 false、门 `LFDoor_01` true、`LFDoor_03`（玻璃） false、Tire_19（橡胶） false、Tire_01 true、INT 任意 false。
- [ ] Step 2: 跑测试确认 FAIL。Step 3: 实现。Step 4: PASS。Step 5: Commit `feat(wrap): body panel identification`。

### Task 2: cameraRig（TDD）

**Files:** Create `src/wrap/cameraRig.ts`, Test `src/wrap/cameraRig.test.ts`

**Interfaces:** Produces:
```ts
import * as THREE from 'three';
import type { ViewKey } from '../types';
export interface ViewCamera { key: ViewKey; camera: THREE.OrthographicCamera; viewDir: THREE.Vector3; /* 指向相机的单位向量 */ }
export function buildCameraRig(bounds: THREE.Box3, margin?: number): ViewCamera[];
export function projectToView(worldPos: THREE.Vector3, vc: ViewCamera): { u: number; v: number };
```

布局（车长轴为 Z，前 +Z）：front=(0,0,+D) rear=(0,0,-D) left=(+D,0,0) right=(-D,0,0) top=(0,+D,0) 均看向包围盒中心；正交 frustum 取包围盒在该视角下的投影尺寸 ×margin(默认 1.1)。`projectToView`：point.applyMatrix4(camera.projectionMatrix × matrixWorldInverse) → ndc → u=ndc.x*0.5+0.5, v=ndc.y*0.5+0.5。注意相机需 `updateMatrixWorld()` 和 `updateProjectionMatrix()`。

- [ ] Step 1: 失败测试——构造 Box3(min(-1,0,-2.5), max(1,1.5,2.5))，断言：车前点 (0,0.75,2.5) 在 front 视图 u≈0.5,v≈0.5（中心）；左侧点 (1,0.75,0) 在 left 视图 u≈0.5；front 视图里 x=+1 的点 u>0.5（右方）；top 视图里 z=+2.5 的点 v 与 front 语义一致（前方在上）。跑 → FAIL → 实现 → PASS。
- [ ] Step 2: Commit `feat(wrap): orthographic camera rig`。

### Task 3: 3D 查看器与车门交互

**Files:** Create `src/components/CarWrapModel.tsx` `src/components/Viewer.tsx`；Modify `src/App.tsx`

**Interfaces:**
- Consumes: T1 `isBodyPanel`
- Produces:
```tsx
export interface CarWrapModelHandle {
  getBodyMeshes(): THREE.Mesh[];                       // 全部覆盖件网格（绑定姿态）
  getBounds(): THREE.Box3;
  applyWrapTexture(mesh: THREE.Mesh, tex: THREE.Texture): void; // 设 map 并标记 wrap
  setBodyColor(c: { hex: string; roughness: number; metalness: number }): void;
}
export const CarWrapModel = forwardRef<CarWrapModelHandle, { doorsOpen: boolean }>(...)
export function Viewer(props: { modelRef: RefObject<CarWrapModelHandle>; doorsOpen: boolean }): JSX.Element
```

要点：9 个 GLB 用 `<primitive>`（参照 CarModel.tsx 的 PARTS 表与材质映射，但车漆材质独立成 `wrapMaterial = MeshPhysicalMaterial`，`applyWrapTexture` 只改它的 map 与 color=白）。门/尾箱用 pivot group（坐标抄 CarModel.tsx），`doorsOpen` prop 驱动 lerp。绑定姿态 = doorsOpen=false 时直接取 mesh（此时 pivot 旋转为 0，modelMatrix 即绑定姿态）。地面阴影/cubemap 照搬。

- [ ] Step 1: 实现 + `npm run build` 通过 + dev server 肉眼看到车。
- [ ] Step 2: Commit `feat(viewer): car model with doors and wrap material slot`。

### Task 4: referenceRenderer

**Files:** Create `src/wrap/referenceRenderer.ts`

**Interfaces:** Consumes: T2 `ViewCamera`。Produces:
```ts
export function renderReferenceImages(
  meshes: THREE.Mesh[], views: ViewCamera[], size?: number  // 默认 1024
): Record<ViewKey, string>;  // dataURL PNG
```

实现：独立 `THREE.WebGLRenderer({ preserveDrawingBuffer: true, alpha: true })`（1×1 canvas 即可，用 setSize(size,size)）；把 meshes 的 **clone**（共享 geometry，材质换 `MeshStandardMaterial({color:0xb8bcc4})`）放进临时 Scene + HemisphereLight + 2 盏 DirectionalLight，逐视角 render→`canvas.toDataURL('image/png')`。用完 `renderer.dispose()`。

- [ ] Step 1: 实现；在 Viewer 加一个调试按钮"渲染参考图"把 5 张图 console/新窗口打开肉眼确认。
- [ ] Step 2: Commit `feat(wrap): reference image renderer`。

### Task 5: MiniMax 代理 + 规划器

**Files:** Create `server/proxy.ts` `src/agent/prompts.ts` `src/agent/planner.ts` `src/api.ts`; Test `src/agent/planner.test.ts`

**Interfaces:**
```ts
// src/agent/planner.ts
export function parsePlanResponse(rawText: string, userInput: string): DesignBrief;
// 提取首个 {...} JSON 块并校验；失败 → 降级 { mode:'livery', views: 五视角共用 userInput }
// src/api.ts
export async function planBrief(userInput: string, history: {role:string;content:string}[]): Promise<DesignBrief>;
export async function generateViewImage(prompt: string, referenceDataUrl: string): Promise<string>; // 返回 dataURL
```

`server/proxy.ts`（Node http，端口 8787，读 `process.env.MINIMAX_API_KEY`，缺失则启动即 throw）：
- `POST /api/plan` → `POST https://api.minimaxi.com/anthropic/v1/messages`，headers `x-api-key` + `anthropic-version: 2023-06-01`，body `{ model:'MiniMax-M3', max_tokens:1024, system:<prompts.ts 同款系统提示词>, messages }`，把 `content[0].text` 透传为 `{ text }`。
- `POST /api/image` → `POST https://api.minimaxi.com/v1/image_generation`，body `{ model:'image-01', prompt, aspect_ratio:'1:1', response_format:'base64', subject_reference:[{type:'character', image_file:<referenceDataUrl>}] }`；若 MiniMax 返回错误（subject_reference 拒绝 dataURL 等），代理自动去掉 subject_reference 重试一次（纯文生图降级），返回 `{ imageBase64, usedReference: boolean }`。body 上限调 25mb。
- 超时 120s，单次失败重试 2 次（指数退避 1s/3s）。

`prompts.ts` 系统提示词要点：说明这是一台大型 SUV 的五个正交视图（front/rear/left/right/top），要求输出严格 JSON：`{"mode":"livery","views":{"front":"...","rear":"...","left":"...","right":"...","top":"..."}}` 或 `{"mode":"color","color":{"hex":"#...","roughness":0..1,"metalness":0..1}}`；每视角 prompt 用英文、强调"exact same camera angle and composition as the reference, only change the paint/livery"；带上下文时只返回需要重生成的视角。

- [ ] Step 1: planner 单测——合法 JSON、被 ```json 包裹的 JSON、垃圾文本降级、color 模式。FAIL→实现→PASS。
- [ ] Step 2: 起代理，curl 冒烟 `/api/plan`（真实 API）确认返回。
- [ ] Step 3: Commit `feat(agent): minimax proxy and planner`。

### Task 6: 投影烘焙 baker（核心）

**Files:** Create `src/wrap/baker.ts`

**Interfaces:** Consumes: T2 `ViewCamera`, T3 meshes。Produces:
```ts
export interface BakeInput {
  meshes: THREE.Mesh[];            // 绑定姿态下的覆盖件
  views: ViewCamera[];
  images: Record<ViewKey, HTMLImageElement | null>; // 无图的视角不参与
  textureSize?: number;            // 默认 1024
}
export function bakeWrapTextures(input: BakeInput): Map<THREE.Mesh, THREE.Texture>; // CanvasTexture, sRGB
```

烘焙 shader（每 mesh 渲染到 `WebGLRenderTarget(size,size)`）：

```glsl
// vertex
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);   // 渲染进 UV 空间
}
// fragment
uniform mat4 uVp[5]; uniform vec3 uViewDir[5]; uniform sampler2D uTex[5]; uniform float uEnabled[5];
varying vec3 vWorld; varying vec3 vNormal;
void main() {
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = 0; i < 5; i++) {
    if (uEnabled[i] < 0.5) continue;
    float w = pow(max(dot(normalize(vNormal), uViewDir[i]), 0.0), 2.0);
    if (w < 1e-4) continue;
    vec4 clip = uVp[i] * vec4(vWorld, 1.0);
    vec2 tuv = clip.xy / clip.w * 0.5 + 0.5;
    if (tuv.x < 0.0 || tuv.x > 1.0 || tuv.y < 0.0 || tuv.y > 1.0) continue;
    acc += texture2D(uTex[i], tuv).rgb * w; wsum += w;
  }
  vec3 col = wsum > 1e-4 ? acc / wsum : vec3(0.05);  // 无覆盖(车底) → 深灰
  gl_FragColor = vec4(col, 1.0);
}
```

- 纹理采样 flipY：生成图作为 `THREE.Texture(image)` 时设 `flipY=false`，使 tuv 与图像像素方向一致（RT 与图像都以左下为原点）。
- Dilation：烘焙 RT 先 clear 为 `rgba(0,0,0,0)`；dilation shader 全屏 pass——alpha<0.5 的像素取 8 邻居中 alpha≥0.5 者的平均并写 alpha=1；迭代 3 次（ping-pong 两个 RT）。
- `renderTargetToCanvasTexture(renderer, rt)`：`readRenderTargetPixels` → `ImageData` 上下翻转 → canvas → `CanvasTexture`（`colorSpace=SRGBColorSpace, flipY=false`）。

**基准贴图验证（替代单测，WebGL 无头环境不可行）：** `public/baseline/{front,rear,left,right,top}.png` 五张手工图（白底+黑网格线+方向文字 F/R/L/R/T+中心十字）。Viewer 加"基准烘焙"调试按钮：跳过 AI 直接烘焙五张基准图。肉眼验收：网格线跨部件连续、方向字出现在正确面。此步骤通过才允许提交。

- [ ] Step 1: 实现 baker + dilation + RT 转换。
- [ ] Step 2: 基准烘焙肉眼验收（截图存档）。
- [ ] Step 3: Commit `feat(wrap): projection baker with dilation`。

### Task 7: store + pipeline 编排

**Files:** Create `src/store.ts` `src/pipeline.ts`

**Interfaces:**
```ts
// store.ts
interface WrapState {
  messages: { role: 'user'|'agent'; text: string }[];
  brief: DesignBrief | null;
  views: Record<ViewKey, ViewImage>;
  phase: 'idle'|'planning'|'generating'|'baking'|'done'|'error';
  history: { brief: DesignBrief; images: Record<ViewKey, string|null> }[];
  // actions...
}
// pipeline.ts
export async function runUserRequest(text: string, model: CarWrapModelHandle): Promise<void>;
export async function regenerateView(key: ViewKey, model: CarWrapModelHandle): Promise<void>;
```

编排：planning→（color 模式直接 setBodyColor 结束）→renderReferenceImages→5 视角 2 并发生成（单视角失败标 error 不中断）→bakeWrapTextures→applyWrapTexture→done；异常 → agent 消息说明 + phase=error。重生成单视角后重烘焙全部（秒级，简单优先）。每轮迭代前 push history。

- [ ] Step 1: 实现；Commit `feat(pipeline): orchestration and store`。

### Task 8: UI

**Files:** Create `src/components/ChatPanel.tsx` `src/components/PipelinePanel.tsx`；Modify `src/App.tsx`

布局按 spec 第 5 节：左 Viewer，右 ChatPanel（消息列表+输入框）+ PipelinePanel（phase 步骤、5 缩略图带状态角标与"重生成"按钮、"导出 GLB"、"基准烘焙"调试按钮、doorsOpen 开关）。深色主题，CSS 写 App.css。

- [ ] Step 1: 实现 + build 通过；Commit `feat(ui): chat and pipeline panels`。

### Task 9: GLB 导出

**Files:** Create `src/wrap/exporter.ts`

```ts
export async function exportWrappedGLB(root: THREE.Object3D, filename?: string): Promise<void>;
```
GLTFExporter(scene, binary:true, embedImages:true) → Blob 下载。material.map 已是 CanvasTexture（可直接导出）。

- [ ] Step 1: 实现，导出后用 gltf-viewer 验证贴图在。Commit `feat(export): wrapped GLB export`。

### Task 10: 端到端验证 + README

- [ ] Step 1: `npm test` 全绿、`npm run build` 通过。
- [ ] Step 2: 起 dev+server，Playwright 截图：初始渲染、基准烘焙贴合、开门后跟随。
- [ ] Step 3: 真实 MiniMax 冒烟：一句"哑光黑改色膜"（color 模式零成本）+ 一次单视角 image-01 调用确认 200。
- [ ] Step 4: README.md：启动步骤、.env 说明、人工验收清单（跨部件连续/开门跟随/车顶过渡/导出重载）。
- [ ] Step 5: Commit `docs: readme and acceptance checklist`。

## Self-Review 记录

- Spec 覆盖：架构(T0/T5)、烘焙管线 5 步(T1-T6)、数据流与界面(T7/T8)、错误处理(T5 重试降级/T7 单视角失败)、测试(T1/T2/T5 planner、T6 基准图、T10 验收清单)、导出(T9)。✅
- 类型一致性：ViewKey/DesignBrief/ViewImage 在 types.ts 单点定义；CarWrapModelHandle 在 T3 定义、T7 消费。✅
- 已知风险：MiniMax subject_reference 对非人像主体/dataURL 的支持不确定 → T5 代理内置降级重试，T10 冒烟验证。✅
