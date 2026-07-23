/**
 * 覆盖件识别规则 —— 与 ai-glass-car-control/smart_agent/components/device/lumina/CarModel.tsx
 * 中"喷车漆的网格"命名规则保持一致：
 *  - EXT:      EXT_51 / EXT_01 / EXT_03
 *  - 门/尾箱:  名字含 01 / 05 / 92
 *  - Tires:    Tire_01 / Tire_14（轮眉等车身色件）
 * 玻璃、车灯、内饰、轮胎橡胶、轮毂一律排除。
 */

export type PartName =
  | 'EXT'
  | 'LFDoor'
  | 'RFDoor'
  | 'LBDoor'
  | 'RBDoor'
  | 'Trunk'
  | 'Tires'
  | 'INT'
  | 'Sunproof';

export function isBodyPanel(part: PartName, meshName: string): boolean {
  switch (part) {
    case 'EXT':
      return (
        meshName.includes('EXT_51') ||
        meshName.includes('EXT_01') ||
        meshName.includes('EXT_03')
      );
    case 'LFDoor':
    case 'RFDoor':
    case 'LBDoor':
    case 'RBDoor':
    case 'Trunk':
      return (
        meshName.includes('01') ||
        meshName.includes('05') ||
        meshName.includes('92')
      );
    case 'Tires':
      return meshName.includes('Tire_01') || meshName.includes('Tire_14');
    case 'INT':
    case 'Sunproof':
      return false;
  }
}
