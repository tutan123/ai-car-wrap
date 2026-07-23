import { useRef, useState } from 'react';
import { Viewer } from './components/Viewer';
import type { CarWrapModelHandle } from './components/CarWrapModel';

export default function App() {
  const modelRef = useRef<CarWrapModelHandle | null>(null);
  const [doorsOpen, setDoorsOpen] = useState(false);

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <div style={{ flex: 1, position: 'relative' }}>
        <Viewer modelRef={modelRef} doorsOpen={doorsOpen} />
        <button
          onClick={() => setDoorsOpen((v) => !v)}
          style={{
            position: 'absolute',
            bottom: 16,
            left: 16,
            padding: '8px 16px',
            background: '#2a3040',
            color: '#e6e9ef',
            border: '1px solid #3a4155',
            borderRadius: 8,
            cursor: 'pointer',
          }}
        >
          {doorsOpen ? '关门' : '开门'}
        </button>
      </div>
    </div>
  );
}
