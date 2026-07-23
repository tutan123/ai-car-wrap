import React, { useEffect, useRef, useState } from 'react';
import { useWrapStore } from '../store';

export function ChatPanel({ onSend }: { onSend: (text: string) => void }) {
  const messages = useWrapStore((s) => s.messages);
  const phase = useWrapStore((s) => s.phase);
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const busy = phase === 'planning' || phase === 'generating' || phase === 'baking';

  const send = () => {
    const t = input.trim();
    if (!t || busy) return;
    setInput('');
    onSend(t);
  };

  return (
    <div className="chat-panel">
      <div className="chat-title">💬 车衣设计师</div>
      <div className="chat-list" ref={listRef}>
        {messages.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role}`}>
            {m.text}
          </div>
        ))}
        {busy && <div className="chat-msg agent thinking">正在处理…</div>}
      </div>
      <div className="chat-input-row">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          placeholder="描述你想要的车衣…"
          disabled={busy}
        />
        <button onClick={send} disabled={busy || !input.trim()}>
          发送
        </button>
      </div>
    </div>
  );
}
