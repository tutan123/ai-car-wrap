import React, {
  useRef,
  useMemo,
  useEffect,
  forwardRef,
  useImperativeHandle,
  Suspense,
} from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { isBodyPanel, type PartName } from '../wrap/bodyParts';
import { applyWrapProjection, type EditLayer } from '../wrap/projectionMaterial';
import type { ViewCamera } from '../wrap/cameraRig';
import type { ViewKey } from '../types';
import { useWrapStore } from '../store';

const PARTS: { name: PartName; path: string }[] = [
  { name: 'EXT', path: '/models/lynkco09/Lynkco09_EXT_d.glb' },
  { name: 'INT', path: '/models/lynkco09/Lynkco09_INT_d.glb' },
  { name: 'Sunproof', path: '/models/lynkco09/Lynkco09_Sunproof_d.glb' },
  { name: 'Trunk', path: '/models/lynkco09/Lynkco09_Trunk_d.glb' },
  { name: 'Tires', path: '/models/lynkco09/Lynkco09_Tires_d.glb' },
  { name: 'LBDoor', path: '/models/lynkco09/Lynkco09_LBDoor_d.glb' },
  { name: 'LFDoor', path: '/models/lynkco09/Lynkco09_LFDoor_d.glb' },
  { name: 'RBDoor', path: '/models/lynkco09/Lynkco09_RBDoor_d.glb' },
  { name: 'RFDoor', path: '/models/lynkco09/Lynkco09_RFDoor_d.glb' },
];

const DOOR_PARTS: PartName[] = ['LFDoor', 'RFDoor', 'LBDoor', 'RBDoor', 'Trunk'];

const PIVOTS: Record<string, [number, number, number]> = {
  LFDoor: [0.78, 0, 0.75],
  RFDoor: [-0.78, 0, 0.75],
  LBDoor: [0.77, 0, -0.12],
  RBDoor: [-0.77, 0, -0.12],
  Trunk: [0, 1.42, -1.45],
};

const OPEN_TARGETS: Record<string, { angle: number; axis: 'x' | 'y' }> = {
  LFDoor: { angle: -0.9, axis: 'y' },
  RFDoor: { angle: 0.9, axis: 'y' },
  LBDoor: { angle: -1.0, axis: 'y' },
  RBDoor: { angle: 1.0, axis: 'y' },
  Trunk: { angle: 1.4, axis: 'x' },
};

export interface BodyColor {
  hex: string;
  roughness: number;
  metalness: number;
}

export interface CarWrapModelHandle {
  /** 全部覆盖件网格。调用前必须先 resetToBindPose() */
  getBodyMeshes(): THREE.Mesh[];
  /** 车身（覆盖件）包围盒，绑定姿态 */
  getBounds(): THREE.Box3;
  /** 给所有覆盖件贴上投影车衣（调用前必须 resetToBindPose —— bindMatrix 取当前矩阵） */
  applyWrapProjectionAll(
    views: ViewCamera[],
    images: Record<ViewKey, HTMLImageElement | null>,
    editLayer?: EditLayer | null
  ): void;
  /** 改色膜模式：普通车漆材质，改颜色/质感 */
  setBodyColor(c: BodyColor): void;
  /** 所有门/尾箱归位到绑定姿态并刷新矩阵（取图/烘焙前调用） */
  resetToBindPose(): void;
  /** 整个车组（导出 GLB 用） */
  getRoot(): THREE.Group | null;
}

interface Materials {
  body: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  blackMat: THREE.MeshStandardMaterial;
  blackGloss: THREE.MeshStandardMaterial;
  interior: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  hub: THREE.MeshStandardMaterial;
  caliper: THREE.MeshStandardMaterial;
}

const BODY_PARAMS = {
  color: 0xbf0012,
  roughness: 0.45,
  metalness: 0.4,
  clearcoat: 0.1,
  clearcoatRoughness: 0.5,
};

function assignPartMaterial(
  part: PartName,
  mesh: THREE.Mesh,
  materials: Materials,
  bodyMeshes: THREE.Mesh[]
) {
  const n = mesh.name;
  if (isBodyPanel(part, n)) {
    mesh.material = materials.body;
    bodyMeshes.push(mesh);
    return;
  }
  if (part === 'EXT') {
    if (n.includes('EXT_06') || n.includes('EXT_07') || n.includes('EXT_34')) {
      mesh.material = materials.glass;
    } else if (
      n.includes('EXT_11') || n.includes('EXT_21') || n.includes('EXT_41') || n.includes('EXT_48')
    ) {
      mesh.material = materials.blackGloss;
    } else if (
      n.includes('62') || n.includes('63') || n.includes('64') || n.includes('65') ||
      n.toLowerCase().includes('lamp') || n.toLowerCase().includes('headlight')
    ) {
      // 车灯保留 GLB 原始材质
    } else {
      mesh.material = materials.blackMat;
    }
  } else if (part === 'INT') {
    mesh.material = materials.interior;
  } else if (part === 'Sunproof') {
    mesh.material = n.includes('01') ? materials.glass : materials.blackMat;
  } else if (part === 'Tires') {
    if (n.includes('Tire_19')) mesh.material = materials.tire;
    else if (n.toLowerCase().includes('caliper') || n.includes('Tire_03') || n.includes('Tire_05'))
      mesh.material = materials.caliper;
    else if (n.includes('Tire_10') || n.includes('Tire_11')) mesh.material = materials.hub;
    else mesh.material = materials.blackMat;
  } else {
    // 门/尾箱的非覆盖件：03/08 是玻璃，其余黑色塑料
    if (n.includes('03') || n.includes('08')) mesh.material = materials.glass;
    else mesh.material = materials.blackMat;
  }
}

/** 单个门/尾箱：pivot 分组 + 开关动画 */
const AnimatedPart = forwardRef<
  THREE.Group,
  { name: string; scene: THREE.Group; open: boolean }
>(({ name, scene, open }, ref) => {
  const groupRef = useRef<THREE.Group>(null);
  const pivot = PIVOTS[name];

  useImperativeHandle(ref, () => groupRef.current as THREE.Group, []);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const t = OPEN_TARGETS[name];
    const target = open ? t.angle : 0;
    groupRef.current.rotation[t.axis] = THREE.MathUtils.lerp(
      groupRef.current.rotation[t.axis],
      target,
      4 * delta
    );
  });

  return (
    <group position={pivot} ref={groupRef}>
      <primitive object={scene} position={pivot.map((v) => -v)} />
    </group>
  );
});

export const CarWrapModel = forwardRef<CarWrapModelHandle, { doorsOpen: boolean }>(
  ({ doorsOpen }, ref) => {
    const rootRef = useRef<THREE.Group>(null);
    const bodyMeshesRef = useRef<THREE.Mesh[]>([]);
    const doorGroupsRef = useRef<Record<string, THREE.Group | null>>({});

    const models: Record<string, THREE.Group> = {};
    PARTS.forEach((p) => {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      models[p.name] = useGLTF(p.path, '/draco/').scene as THREE.Group;
    });

    const materials = useMemo<Materials>(
      () => ({
        body: new THREE.MeshPhysicalMaterial({ ...BODY_PARAMS }),
        glass: new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: 0.1,
          metalness: 0.1,
          transparent: true,
          opacity: 0.25,
          transmission: 0.9,
          thickness: 0.5,
          ior: 1.45,
        }),
        blackMat: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.7, metalness: 0.2 }),
        blackGloss: new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.2, metalness: 0.6 }),
        interior: new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.8, metalness: 0.1 }),
        tire: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9, metalness: 0 }),
        hub: new THREE.MeshStandardMaterial({ color: 0x666666, roughness: 0.5, metalness: 0.4 }),
        caliper: new THREE.MeshStandardMaterial({ color: 0x990000, roughness: 0.5, metalness: 0.4 }),
      }),
      []
    );

    // 材质分配 + 覆盖件收集 —— 只在挂载时执行一次！
    // （依赖 models 对象字面量会导致每次 React 渲染都把投影/改色材质重置回原厂漆）
    useEffect(() => {
      const bodyMeshes: THREE.Mesh[] = [];
      PARTS.forEach((p) => {
        models[p.name].traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            assignPartMaterial(p.name, c as THREE.Mesh, materials, bodyMeshes);
          }
        });
      });
      bodyMeshesRef.current = bodyMeshes;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useImperativeHandle(ref, () => ({
      getBodyMeshes: () => bodyMeshesRef.current,
      getBounds: () => {
        const box = new THREE.Box3();
        bodyMeshesRef.current.forEach((m) => {
          m.geometry.computeBoundingBox();
          const b = m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld);
          box.union(b);
        });
        return box;
      },
      applyWrapProjectionAll: (views, images, editLayer) => {
        const fallback = new THREE.Color(0x1a1a1a); // 车底等无覆盖区域
        bodyMeshesRef.current.forEach((mesh) => {
          applyWrapProjection(
            mesh,
            {
              roughness: BODY_PARAMS.roughness,
              metalness: BODY_PARAMS.metalness,
              clearcoat: BODY_PARAMS.clearcoat,
              clearcoatRoughness: BODY_PARAMS.clearcoatRoughness,
            },
            { views, images, fallbackColor: fallback, editLayer }
          );
        });
      },
      setBodyColor: (c) => {
        bodyMeshesRef.current.forEach((mesh) => {
          const old = mesh.material as THREE.Material & { __wrapTexs?: (THREE.Texture | null)[] };
          old?.__wrapTexs?.forEach((t) => t?.dispose());
          old?.dispose?.();
          mesh.material = new THREE.MeshPhysicalMaterial({
            ...BODY_PARAMS,
            color: new THREE.Color(c.hex),
            roughness: c.roughness,
            metalness: c.metalness,
          });
        });
      },
      resetToBindPose: () => {
        Object.values(doorGroupsRef.current).forEach((g) => {
          if (g) g.rotation.set(0, 0, 0);
        });
        rootRef.current?.updateMatrixWorld(true);
      },
      getRoot: () => rootRef.current,
    }));

    // 区域换皮：点击选区（pickMode 时）。把命中点换算到绑定姿态坐标并捕获当前相机。
    const handlePick = (e: any) => {
      const { pickMode, setRegion, setPickMode, addMessage } = useWrapStore.getState();
      if (!pickMode) return;
      const hit = e.object as THREE.Mesh;
      if (!bodyMeshesRef.current.includes(hit)) {
        addMessage('agent', '那里不是车身覆盖件（玻璃/轮胎不贴膜），请点车漆部分。');
        return;
      }
      e.stopPropagation();

      const cam = e.camera as THREE.PerspectiveCamera;
      const matrixWorld = cam.matrixWorld.toArray();
      const camPos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
      const viewDir = camPos.clone().sub(e.point).normalize();

      // 命中点 → 局部坐标 → 绑定姿态世界坐标（门开着点选也能正确归位）
      const nowInv = hit.matrixWorld.clone().invert();
      const pLocal = e.point.clone().applyMatrix4(nowInv);
      Object.values(doorGroupsRef.current).forEach((g) => g?.rotation.set(0, 0, 0));
      rootRef.current?.updateMatrixWorld(true);
      const pBind = pLocal.clone().applyMatrix4(hit.matrixWorld);

      setRegion({
        point: pBind.toArray() as [number, number, number],
        meshName: hit.name,
        matrixWorld,
        fov: cam.fov,
        near: cam.near,
        far: cam.far,
        aspect: cam.aspect,
        viewDir: viewDir.toArray() as [number, number, number],
      });
      setPickMode(false);
      addMessage('agent', `已选中区域（${hit.name}）。直接在对话里告诉我要把这块改成什么。`);
    };

    return (
      <group ref={rootRef} scale={1.6} position={[0, -0.5, 0]} onPointerDown={handlePick}>
        <Suspense fallback={null}>
          <primitive object={models['EXT']} />
          <primitive object={models['INT']} />
          <primitive object={models['Sunproof']} />
          <primitive object={models['Tires']} />
          {DOOR_PARTS.map((n) => (
            <AnimatedPart
              key={n}
              name={n}
              scene={models[n]}
              open={doorsOpen}
              ref={(g) => {
                doorGroupsRef.current[n] = g;
              }}
            />
          ))}
          {/* 地面阴影 */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.48, 0]}>
            <planeGeometry args={[10, 10]} />
            <meshStandardMaterial color={0x0e1016} roughness={1} metalness={0} />
          </mesh>
        </Suspense>
      </group>
    );
  }
);

PARTS.forEach((p) => useGLTF.preload(p.path, '/draco/'));
