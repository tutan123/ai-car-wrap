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
  const pickMode = useWrapStore((s) => s.pickMode);
  const setPickMode = useWrapStore((s) => s.setPickMode);
  const region = useWrapStore((s) => s.region);
  const editLayer = useWrapStore((s) => s.editLayer);
  const setEditLayer = useWrapStore((s) => s.setEditLayer);
  const editRadius = useWrapStore((s) => s.editRadius);
  const setEditRadius = useWrapStore((s) => s.setEditRadius);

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
      </div>
      <div className="pipeline-actions">
        <button
          onClick={() => setPickMode(!pickMode)}
          disabled={busy}
          className={pickMode ? 'active' : ''}
          title="进入选区模式后点击车身选择要修改的区域"
        >
          {pickMode ? '点击车身选区…' : '区域换皮'}
        </button>
        <button onClick={onRebake} disabled={busy} title="不重新调 AI，用现有涂装图重新投影">
          重新烘焙
        </button>
        <button onClick={onBaseline} disabled={busy} title="跳过 AI，投影基准网格图验证几何对齐">
          基准烘焙
        </button>
      </div>
      {(region || editLayer) && (
        <div className="region-row">
          <label>
            半径 {editRadius.toFixed(2)}m
            <input
              type="range"
              min={0.1}
              max={1.2}
              step={0.05}
              value={editRadius}
              onChange={(e) => setEditRadius(Number(e.target.value))}
            />
          </label>
          {editLayer && (
            <button onClick={() => { setEditLayer(null); onRebake(); }} disabled={busy} title="移除区域修改，恢复整车涂装">
              撤销区域修改
            </button>
          )}
        </div>
      )}
    </div>
  );
}
