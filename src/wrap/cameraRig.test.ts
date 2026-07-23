import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildCameraRig, projectToView } from './cameraRig';

// 车形包围盒：宽 2（x），高 1.5（y），长 5（z），车头 +Z
const bounds = new THREE.Box3(
  new THREE.Vector3(-1, 0, -2.5),
  new THREE.Vector3(1, 1.5, 2.5)
);

const rig = buildCameraRig(bounds);
const byKey = (k: string) => rig.find((v) => v.key === k)!;

describe('buildCameraRig', () => {
  it('生成 5 个正交相机', () => {
    expect(rig.map((v) => v.key).sort()).toEqual(['front', 'left', 'rear', 'right', 'top']);
    rig.forEach((v) => expect(v.camera.isOrthographicCamera).toBe(true));
  });
});

describe('projectToView', () => {
  it('front：包围盒中心投影到图像中心', () => {
    const { u, v } = projectToView(new THREE.Vector3(0, 0.75, 2.5), byKey('front'));
    expect(u).toBeCloseTo(0.5, 5);
    expect(v).toBeCloseTo(0.5, 5);
  });

  it('front：车左 (+X) 出现在画面右侧 (u>0.5)，上方 (+Y) 在上 (v>0.5)', () => {
    const { u, v } = projectToView(new THREE.Vector3(1, 1.5, 0), byKey('front'));
    expect(u).toBeGreaterThan(0.5);
    expect(v).toBeGreaterThan(0.5);
  });

  it('left：车头 (+Z) 在画面左侧 (u<0.5)，纵向中线 z=0 处 u=0.5', () => {
    expect(projectToView(new THREE.Vector3(1, 0.75, 2.5), byKey('left')).u).toBeLessThan(0.5);
    expect(projectToView(new THREE.Vector3(1, 0.75, 0), byKey('left')).u).toBeCloseTo(0.5, 5);
  });

  it('right：车头 (+Z) 在画面右侧 (u>0.5)', () => {
    expect(projectToView(new THREE.Vector3(-1, 0.75, 2.5), byKey('right')).u).toBeGreaterThan(0.5);
  });

  it('top：车头 (+Z) 在画面上方 (v>0.5)，车左 (+X) 在画面左侧 (u<0.5)', () => {
    const front = projectToView(new THREE.Vector3(0, 1.5, 2.5), byKey('top'));
    expect(front.v).toBeGreaterThan(0.5);
    const left = projectToView(new THREE.Vector3(1, 1.5, 0), byKey('top'));
    expect(left.u).toBeLessThan(0.5);
  });

  it('margin 留白：所有角点投影落在 (0,1) 内', () => {
    const corners = [
      new THREE.Vector3(-1, 0, -2.5), new THREE.Vector3(1, 1.5, 2.5),
      new THREE.Vector3(-1, 1.5, 2.5), new THREE.Vector3(1, 0, -2.5),
    ];
    for (const vc of rig) {
      for (const c of corners) {
        const { u, v } = projectToView(c, vc);
        expect(u).toBeGreaterThan(0);
        expect(u).toBeLessThan(1);
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(1);
      }
    }
  });
});
