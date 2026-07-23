import React, { type RefObject } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Environment } from '@react-three/drei';
import { CarWrapModel, type CarWrapModelHandle } from './CarWrapModel';

export function Viewer({
  modelRef,
  doorsOpen,
}: {
  modelRef: RefObject<CarWrapModelHandle | null>;
  doorsOpen: boolean;
}) {
  return (
    <Canvas
      camera={{ position: [4.5, 1.8, 5.5], fov: 40 }}
      style={{ background: 'radial-gradient(circle at 50% 30%, #1c2230 0%, #0b0d12 70%)' }}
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
      <OrbitControls
        target={[0, 0.4, 0]}
        maxPolarAngle={Math.PI / 2 + 0.05}
        minDistance={2.5}
        maxDistance={14}
      />
    </Canvas>
  );
}
