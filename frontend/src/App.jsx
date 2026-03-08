import { useState } from 'react';
import { useRecorder } from './useRecorder';
import { RecordWave } from './components/RecordWave';
import { ChunkList } from './components/ChunkList';

const CHUNK_OPTIONS = [
  { label: '3 minutes', value: 3 },
  { label: '5 minutes', value: 5 },
  { label: 'Custom', value: 'custom' },
];

const SOURCE_OPTIONS = [
  { label: 'Microphone', value: 'microphone' },
  { label: 'Meeting tab only (others’ audio)', value: 'tab' },
  { label: 'Meeting tab + my mic (others + you)', value: 'tab_mic' },
];

export default function App() {
  const [chunkMinutes, setChunkMinutes] = useState(3);
  const [customMinutes, setCustomMinutes] = useState(10);
  const [source, setSource] = useState('microphone');

  const {
    sessionId,
    isRecording,
    chunks,
    pendingKeys,
    error,
    startRecording,
    stopRecording,
    refreshChunks,
  } = useRecorder();

  const handleStart = () => {
    const minutes = chunkMinutes === 'custom' ? customMinutes : chunkMinutes;
    const num = Number(minutes);
    if (Number.isFinite(num) && num >= 0.5 && num <= 60) {
      startRecording(num, source);
    } else {
      startRecording(3, source);
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: 560 }}>
      <h1 style={{ fontSize: '1.75rem', marginBottom: 8 }}>
        Audio Chunk Recorder
      </h1>
      <p style={{ color: 'var(--text-muted)', marginBottom: 24 }}>
        Record from microphone or share a meeting tab to capture all meeting audio. Chunks upload automatically.
      </p>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
          marginBottom: 16,
        }}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: 'var(--text-muted)' }}>Record from:</span>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            disabled={isRecording}
          >
            {SOURCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        {(source === 'tab' || source === 'tab_mic') && (
          <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Tab: check &quot;Share tab audio&quot;. Entire screen: check &quot;Share system audio&quot;. {source === 'tab_mic' && 'Your mic is mixed in automatically.'}
          </span>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: 'var(--text-muted)' }}>Chunk interval:</span>
          <select
            value={chunkMinutes}
            onChange={(e) =>
              setChunkMinutes(e.target.value === 'custom' ? 'custom' : Number(e.target.value))
            }
            disabled={isRecording}
          >
            {CHUNK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        {chunkMinutes === 'custom' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="number"
              min={0.5}
              max={60}
              step={0.5}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(Number(e.target.value) || 3)}
              disabled={isRecording}
              style={{ width: 72 }}
            />
            <span style={{ color: 'var(--text-muted)' }}>minutes</span>
          </label>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
        <button
          onClick={handleStart}
          disabled={isRecording}
          style={{
            background: 'var(--accent)',
            color: 'white',
            padding: '10px 20px',
          }}
        >
          Start Recording
        </button>
        <button
          onClick={stopRecording}
          disabled={!isRecording}
          style={{
            background: 'var(--surface)',
            color: 'var(--error)',
            border: '1px solid var(--border)',
          }}
        >
          Stop Recording
        </button>
        {isRecording && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RecordWave active={isRecording} />
            <span style={{ color: 'var(--success)', fontSize: '0.9rem' }}>
              Recording…
            </span>
          </span>
        )}
      </div>

      {pendingKeys.size > 0 && (
        <p style={{ color: 'var(--warning)', fontSize: '0.9rem', marginBottom: 8 }}>
          {pendingKeys.size} chunk(s) queued — retrying upload in background.
        </p>
      )}

      {error && (
        <p style={{ color: 'var(--error)', marginBottom: 16 }}>{error}</p>
      )}

      {sessionId && (
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: 8 }}>
          Session: {sessionId}
        </p>
      )}

      <ChunkList
        sessionId={sessionId}
        chunks={chunks}
        pendingKeys={pendingKeys}
        refreshChunks={refreshChunks}
      />
    </div>
  );
}
