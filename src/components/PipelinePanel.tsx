import React from 'react';
import { VIEW_KEYS, type ViewKey } from '../types';
import { useWrapStore } from '../store';

const VIEW_LABELS: Record<ViewKey, string> = {
  front: '前',
  rear: '后',
  left: '左',
  right: '右',
  top: '顶',
};

const STATUS_ICON = { idle: '□', pending: '⏳', done: '✅', error: '❌' } as const;

export function PipelinePanel({
  onRegenerate,
  onExport,
  onBaseline,
  onRebake,
}: {
  onRegenerate: (key: ViewKey) => void;
  onExport: () => void;
  onBaseline: () => void;
  onRebake: () => void;
}) {
  const views = useWrapStore((s) => s.views);
  const phase = useWrapStore((s) => s.phase);
  const phaseDetail = useWrapStore((s) => s.phaseDetail);
  const brief = useWrapStore((s) => s.brief);
  const doorsOpen = useWrapStore((s) => s.doorsOpen);
  const setDoorsOpen = useWrapStore((s) => s.setDoorsOpen);

  const busy = phase === 'planning' || phase === 'generating' || phase === 'baking';

  return (
    <div className="pipeline-panel">
      <div className="pipeline-status">
        <span className={`phase-dot ${phase}`} />
        {phase === 'idle' && '空闲'}
        {phase === 'planning' && `规划中 — ${phaseDetail}`}
        {phase === 'generating' && `生成中 — ${phaseDetail}`}
        {phase === 'baking' && `烘焙中 — ${phaseDetail}`}
        {phase === 'done' && '完成'}
        {phase === 'error' && '出错（可单视角重试）'}
      </div>

      {brief && (
        <div className="brief-summary">
          当前设计：{brief.mode === 'color' ? `改色膜 ${brief.color?.hex}` : '图案拉花'}
        </div>
      )}

      <div className="view-grid">
        {VIEW_KEYS.map((k) => {
          const v = views[k];
          return (
            <div key={k} className={`view-cell ${v.status}`}>
              <div className="view-thumb">
                {v.dataUrl ? (
                  <img src={v.dataUrl} alt={k} />
                ) : (
                  <div className="view-thumb-empty">{STATUS_ICON[v.status]}</div>
                )}
              </div>
              <div className="view-footer">
                <span>
                  {VIEW_LABELS[k]} {STATUS_ICON[v.status]}
                </span>
                <button
                  onClick={() => onRegenerate(k)}
                  disabled={busy || !brief?.views?.[k]}
                  title={v.error ?? '重新生成该视角'}
                >
                  ↻
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="pipeline-actions">
        <button onClick={() => setDoorsOpen(!doorsOpen)}>
          {doorsOpen ? '关门（绑定姿态）' : '开门验证贴合'}
        </button>
        <button onClick={onExport} disabled={busy}>
          导出 GLB
        </button>
        <button onClick={onRebake} disabled={busy} title="不重新调 AI，用现有涂装图重新烘焙">
          重新烘焙
        </button>
        <button onClick={onBaseline} disabled={busy} title="跳过 AI，烘焙基准网格图验证几何对齐">
          基准烘焙
        </button>
      </div>
    </div>
  );
}
