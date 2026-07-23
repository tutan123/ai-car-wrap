/**
 * MiniMax 本地代理（端口 8787）。
 * - POST /api/plan  { userInput, history } → MiniMax-M3（Anthropic 兼容端点）→ { text }
 * - POST /api/image { prompt, referenceDataUrl } → image-01 图生图 → { imageBase64, usedReference }
 *   subject_reference 不被接受时自动降级为纯文生图重试一次。
 * API Key 只从 .env 读取，缺失即启动失败。
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadEnv(): Record<string, string> {
  try {
    const raw = readFileSync(resolve(__dirname, '../.env'), 'utf-8');
    return Object.fromEntries(
      raw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#') && l.includes('='))
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])
    );
  } catch {
    return {};
  }
}

const env = loadEnv();
const API_KEY = process.env.MINIMAX_API_KEY || env.MINIMAX_API_KEY;
if (!API_KEY) {
  console.error('[proxy] 缺少 MINIMAX_API_KEY（请写入 .env），代理退出。');
  process.exit(1);
}

const ANTHROPIC_URL = 'https://api.minimaxi.com/anthropic/v1/messages';
const IMAGE_URL = 'https://api.minimaxi.com/v1/image_generation';

// 与 src/agent/prompts.ts 保持一致的系统提示词（服务端自包含，避免跨目录引用前端代码）
const PLANNER_SYSTEM_PROMPT = `你是一个汽车车衣（涂装/改色膜）设计规划器。用户会用中文描述想要的车衣效果。
我们有一台大型 SUV 的 3D 模型，会用 5 个正交视角的参考渲染图（front 正前 / rear 正后 / left 左侧 / right 右侧 / top 车顶俯视）去调用图生图模型，把车漆改成用户想要的样子。

你的任务：输出**严格 JSON**（不要输出任何其他文字、不要用 markdown 代码块），两种格式二选一：

1) 图案拉花（有图案/条纹/拉花/涂装设计）：
{"mode":"livery","views":{"front":"...","rear":"...","left":"...","right":"...","top":"..."}}
每个视角的 value 是该视角的**英文**生图 prompt，必须：
- 以 "Keep the exact same camera angle, composition and car shape as the reference image. Only change the car's paint/livery." 开头
- 描述该视角能看到的部位的涂装设计（颜色、拉花走向、图案位置、留白区域）
- 玻璃、车灯、轮毂、轮胎保持不变（写 "Keep windows, lights, wheels and tires unchanged."）
- 5 个视角的设计必须互相一致（同一套配色与拉花语言，在车身接缝处自然延续）

2) 整车改色膜（纯色/质感变化，无图案）：
{"mode":"color","color":{"hex":"#RRGGBB","roughness":0到1,"metalness":0到1}}
哑光 roughness 0.7-0.9；亮光 0.2-0.4；金属漆 metalness 0.6-0.9；普通漆 metalness 0.2-0.4。

如果用户是在已有设计上提出修改（对话历史里有之前的设计），views 里**只返回需要重新生成的视角**（例如"侧面加条纹"只返回 left/right），并在每条 prompt 里完整描述该视角的新设计（图生图模型没有记忆）。其余键省略。

无法判断时默认走 livery，并把用户描述合理翻译成 5 个视角的英文 prompt。`;

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 2
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
      if (res.ok) return res;
      const body = await res.text();
      // 4xx 不重试（请求本身有问题），把响应体抛给上层做降级判断
      if (res.status >= 400 && res.status < 500) {
        const err = new Error(`MiniMax ${res.status}: ${body}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      lastErr = new Error(`MiniMax ${res.status}: ${body}`);
    } catch (e) {
      lastErr = e;
      if ((e as { status?: number }).status) throw e; // 4xx 不重试
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 1000 : 3000));
    }
  }
  throw lastErr;
}

async function handlePlan(body: { userInput?: string; history?: { role: string; content: string }[] }) {
  const messages = [
    ...(body.history ?? []).slice(-10).map((m) => ({
      role: m.role === 'agent' ? 'assistant' : 'user',
      content: m.content,
    })),
    { role: 'user', content: body.userInput ?? '' },
  ];
  const res = await fetchWithRetry(ANTHROPIC_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': API_KEY!,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'MiniMax-M3',
      max_tokens: 2048,
      system: PLANNER_SYSTEM_PROMPT,
      messages,
    }),
  });
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = data.content?.find((c) => c.type === 'text')?.text ?? '';
  return { text };
}

async function callImageApi(payload: Record<string, unknown>) {
  const res = await fetchWithRetry(IMAGE_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as {
    data?: { image_base64?: string[] };
    base_resp?: { status_code: number; status_msg: string };
  };
}

async function handleImage(body: { prompt?: string; referenceDataUrl?: string }) {
  const base = {
    model: 'image-01',
    prompt: body.prompt ?? '',
    aspect_ratio: '1:1',
    response_format: 'base64',
    n: 1,
  };

  if (body.referenceDataUrl) {
    try {
      const data = await callImageApi({
        ...base,
        subject_reference: [{ type: 'character', image_file: body.referenceDataUrl }],
      });
      const img = data.data?.image_base64?.[0];
      if (img) return { imageBase64: img, usedReference: true };
      console.warn('[proxy] subject_reference 未返回图片，降级纯文生图:', data.base_resp?.status_msg);
    } catch (e) {
      console.warn('[proxy] subject_reference 调用失败，降级纯文生图:', (e as Error).message);
    }
  }

  const data = await callImageApi(base);
  const img = data.data?.image_base64?.[0];
  if (!img) throw new Error(`image-01 未返回图片: ${data.base_resp?.status_msg ?? 'unknown'}`);
  return { imageBase64: img, usedReference: false };
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 25 * 1024 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  try {
    if (req.method !== 'POST' || (req.url !== '/api/plan' && req.url !== '/api/image')) {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    const body = JSON.parse(await readBody(req));
    const out = req.url === '/api/plan' ? await handlePlan(body) : await handleImage(body);
    res.end(JSON.stringify(out));
  } catch (e) {
    console.error('[proxy] 错误:', (e as Error).message);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
});

server.listen(8787, () => console.log('[proxy] MiniMax 代理已启动: http://localhost:8787'));
