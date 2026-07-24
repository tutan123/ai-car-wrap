import { useRef } from 'react';
import { Viewer } from './components/Viewer';
import { ChatPanel } from './components/ChatPanel';
import { PipelinePanel } from './components/PipelinePanel';
import type { CarWrapModelHandle } from './components/CarWrapModel';
import { runUserRequest, regenerateView, runBaselineBake, rebakeOnly, runRegionEdit } from './pipeline';
import { useWrapStore } from './store';
import type { ViewKey } from './types';

export default function App() {
  const modelRef = useRef<CarWrapModelHandle | null>(null);
  const doorsOpen = useWrapStore((s) => s.doorsOpen);

  const requireModel = (): CarWrapModelHandle | null => {
    if (!modelRef.current) {
      useWrapStore.getState().addMessage('agent', '模型还没加载好，稍等一下。');
      return null;
    }
    return modelRef.current;
  };

  return (
    <div className="app-layout">
      <div className="viewer-pane">
        <Viewer modelRef={modelRef} doorsOpen={doorsOpen} />
      </div>
      <div className="side-pane">
        <ChatPanel
          onSend={(text) => {
            const m = requireModel();
            if (!m) return;
            // 有选区 → 区域重绘；否则 → 整车流程
            if (useWrapStore.getState().region) void runRegionEdit(text, m);
            else void runUserRequest(text, m);
          }}
        />
        <PipelinePanel
          onRegenerate={(key: ViewKey) => requireModel() && void regenerateView(key, requireModel()!)}
          onExport={() => {
            useWrapStore
              .getState()
              .addMessage(
                'agent',
                '投影车衣是运行时 shader 效果，暂不支持导出进 GLB（后续会用 UV 重展开补回导出功能）。'
              );
          }}
          onBaseline={() => requireModel() && void runBaselineBake(requireModel()!)}
          onRebake={() => requireModel() && void rebakeOnly(requireModel()!)}
        />
      </div>
    </div>
  );
}
