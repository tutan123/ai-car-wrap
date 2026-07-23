import { describe, it, expect } from 'vitest';
import { isBodyPanel } from './bodyParts';

describe('isBodyPanel', () => {
  it('EXT: 车身色网格为覆盖件', () => {
    expect(isBodyPanel('EXT', 'Lynkco09_EXT_51')).toBe(true);
    expect(isBodyPanel('EXT', 'EXT_01_hood')).toBe(true);
    expect(isBodyPanel('EXT', 'EXT_03')).toBe(true);
  });

  it('EXT: 玻璃/饰条/车灯不是覆盖件', () => {
    expect(isBodyPanel('EXT', 'EXT_06')).toBe(false);
    expect(isBodyPanel('EXT', 'EXT_07_glass')).toBe(false);
    expect(isBodyPanel('EXT', 'EXT_34')).toBe(false);
    expect(isBodyPanel('EXT', 'EXT_11')).toBe(false);
    expect(isBodyPanel('EXT', 'EXT_62_headlight')).toBe(false);
    expect(isBodyPanel('EXT', 'EXT_63')).toBe(false);
  });

  it('门与尾箱: 01/05/92 为覆盖件', () => {
    expect(isBodyPanel('LFDoor', 'LFDoor_01')).toBe(true);
    expect(isBodyPanel('RBDoor', 'RBDoor_05')).toBe(true);
    expect(isBodyPanel('Trunk', 'Trunk_92')).toBe(true);
  });

  it('门与尾箱: 玻璃(03/08)与黑色塑料件不是覆盖件', () => {
    expect(isBodyPanel('LFDoor', 'LFDoor_03')).toBe(false);
    expect(isBodyPanel('RFDoor', 'RFDoor_08')).toBe(false);
    expect(isBodyPanel('Trunk', 'Trunk_12')).toBe(false);
  });

  it('Tires: 仅车身色件为覆盖件，轮胎/轮毂/卡钳排除', () => {
    expect(isBodyPanel('Tires', 'Tire_01')).toBe(true);
    expect(isBodyPanel('Tires', 'Tire_14')).toBe(true);
    expect(isBodyPanel('Tires', 'Tire_19')).toBe(false);
    expect(isBodyPanel('Tires', 'Tire_10')).toBe(false);
    expect(isBodyPanel('Tires', 'Tire_03')).toBe(false);
  });

  it('内饰与天窗遮阳板永不贴膜', () => {
    expect(isBodyPanel('INT', 'INT_01')).toBe(false);
    expect(isBodyPanel('Sunproof', 'Sunproof_01')).toBe(false);
  });
});
