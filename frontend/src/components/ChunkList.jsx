import { useEffect } from 'react';

// Load chunks only when list is shown or when queue uploads (see useRecorder). No polling.
export function ChunkList({ sessionId, chunks, pendingKeys, refreshChunks }) {
  useEffect(() => {
    if (!sessionId) return;
    refreshChunks();
  }, [sessionId, refreshChunks]);

  if (!sessionId) return null;

  const allChunkIndices = new Set([
    ...chunks.map((c) => c.chunk_index),
    ...Array.from(pendingKeys).map((k) => parseInt(k.split(':')[1], 10)),
  ]);
  const sortedIndices = Array.from(allChunkIndices).sort((a, b) => a - b);

  return (
    <section style={{ width: '100%', maxWidth: 560, marginTop: 24 }}>
      <h2 style={{ fontSize: '1rem', color: 'var(--text-muted)', marginBottom: 12 }}>
        Chunks
      </h2>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {sortedIndices.map((idx) => (
          <li
            key={idx}
            style={{
              padding: '10px 12px',
              marginBottom: 6,
              background: 'var(--surface)',
              borderRadius: 8,
              border: '1px solid var(--border)',
            }}
          >
            <span style={{ fontWeight: 600 }}>#{idx}</span>
          </li>
        ))}
      </ul>
      {sortedIndices.length === 0 && (
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          No chunks yet. Start recording to create chunks.
        </p>
      )}
    </section>
  );
}
