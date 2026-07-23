import { describe, it, expect } from 'vitest';
import { parsePlanResponse } from './planner';

describe('parsePlanResponse', () => {
  it('解析合法 livery JSON', () => {
    const raw = JSON.stringify({
      mode: 'livery',
      views: { front: 'f', rear: 'r', left: 'l', right: 'ri', top: 't' },
    });
    const b = parsePlanResponse(raw, '赛博朋克');
    expect(b.mode).toBe('livery');
    expect(b.views).toEqual({ front: 'f', rear: 'r', left: 'l', right: 'ri', top: 't' });
  });

  it('容忍 ```json 包裹和前后废话', () => {
    const raw = '好的，这是设计：\n```json\n{"mode":"livery","views":{"left":"x"}}\n```\n希望你喜欢';
    const b = parsePlanResponse(raw, 'u');
    expect(b.mode).toBe('livery');
    expect(b.views?.left).toBe('x');
  });

  it('修改意图：允许只返回部分视角', () => {
    const raw = '{"mode":"livery","views":{"left":"new l","right":"new r"}}';
    const b = parsePlanResponse(raw, '侧面加条纹');
    expect(b.views).toEqual({ left: 'new l', right: 'new r' });
  });

  it('解析 color 模式并钳制参数', () => {
    const raw = '{"mode":"color","color":{"hex":"#1a1a1a","roughness":1.7,"metalness":-2}}';
    const b = parsePlanResponse(raw, '哑光黑');
    expect(b).toEqual({
      mode: 'color',
      color: { hex: '#1a1a1a', roughness: 1, metalness: 0 },
    });
  });

  it('非法 hex 降级', () => {
    const b = parsePlanResponse('{"mode":"color","color":{"hex":"black"}}', '哑光黑');
    expect(b.mode).toBe('livery');
    expect(b.views?.front).toBe('哑光黑');
  });

  it('垃圾文本降级为五视角共用用户原话', () => {
    const b = parsePlanResponse('我听不懂', '火焰涂装');
    expect(b.mode).toBe('livery');
    expect(Object.keys(b.views!)).toHaveLength(5);
    expect(b.views!.top).toBe('火焰涂装');
  });

  it('JSON 损坏降级', () => {
    const b = parsePlanResponse('{"mode":"livery","views":{"left":', 'x');
    expect(b.mode).toBe('livery');
    expect(b.views!.left).toBe('x');
  });
});
