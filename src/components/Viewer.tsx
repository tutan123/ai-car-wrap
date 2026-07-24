import React, { type RefObject } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Environment } from '@react-three/drei';
import { CarWrapModel, type CarWrapModelHandle } from './CarWrapModel';
import { useWrapStore } from '../store';

export function Viewer({
  modelRef,
  doorsOpen,
}: {
  modelRef: RefObject<CarWrapModelHandle | null>;
  doorsOpen: boolean;
}) {
  const region = useWrapStore((s) => s.region);
  const pickMode = useWrapStore((s) => s.pickMode);

  return (
    <Canvas
      camera={{ position: [4.5, 1.8, 5.5], fov: 40 }}
      style={{
        background: 'radial-gradient(circle at 50% 30%, #1c2230 0%, #0b0d12 70%)',
        cursor: pickMode ? 'crosshair' : 'default',
      }}
      gl={{ antialias: true }}
    >
      <ambientLight intensity={0.6} />
      <directionalLight position={[5, 8, 5]} intensity={1.2} />
      <directionalLight position={[-5, 4, -5]} intensity={0.4} />
      <Environment
        files={[
          '/env/cubemap/posx.jpg',
          '/env/cubemap/negx.jpg',
          '/env/cubemap/posy.jpg',
          '/env/cubemap/negy.jpg',
          '/env/cubemap/posz.jpg',
          '/env/cubemap/negz.jpg',
        ]}
      />
      <CarWrapModel ref={modelRef} doorsOpen={doorsOpen} />
      {/* 选区标记（region.point 是绑定姿态世界坐标 = 场景坐标） */}
      {region && (
        <mesh position={region.point}>
          <sphereGeometry args={[0.05, 16, 16]} />
          <meshBasicMaterial color={0xff3355} depthTest={false} transparent opacity={0.9} />
        </mesh>
      )}
      <OrbitControls
        target={[0, 0.4, 0]}
        maxPolarAngle={Math.PI / 2 + 0.05}
        minDistance={2.5}
        maxDistance={14}
      />
    </Canvas>
  );
}
