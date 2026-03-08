/**
 * useRecorder: MediaRecorder chunking without gaps.
 *
 * Important: We use a single MediaRecorder with start(timeslice). The browser
 * will fire ondataavailable every timeslice ms with that interval of audio.
 * When user clicks Stop we must call requestData() first to flush the final
 * partial chunk, then stop(). Otherwise the last few seconds can be lost.
 *
 * Chunk interval is applied only at start(); changing it mid-recording would
 * require stopping and restarting, so we only use the value when Start is clicked.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from './api';
import * as uploadQueue from './uploadQueue';

const MIME = 'audio/webm;codecs=opus';

/**
 * Get microphone stream. Tries default first; if that fails (e.g. default is
 * headset and unplugged), tries each available audio input so built-in mic works.
 */
async function getMicrophoneStream() {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (_) {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId);
    for (const device of audioInputs) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: { exact: device.deviceId } },
        });
        return stream;
      } catch (_) {
        continue;
      }
    }
    throw new Error(
      'Could not access microphone. Plug in a mic or set built-in microphone as default in system sound settings, then try again.'
    );
  }
}

/**
 * Get tab/window audio stream via getDisplayMedia. User picks a tab (e.g. Webex);
 * we capture that tab's audio (meeting mix). Returns { audioStream, displayStream };
 * caller must stop displayStream.getTracks() when done to release the share.
 */
async function getTabAudioStream() {
  const displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: true,
  });
  const audioTracks = displayStream.getAudioTracks();
  if (!audioTracks.length) {
    displayStream.getTracks().forEach((t) => t.stop());
    throw new Error(
      'No tab audio. When sharing, check "Share tab audio" (or equivalent) so meeting sound is captured.'
    );
  }
  return { audioStream: new MediaStream(audioTracks), displayStream };
}

/**
 * Mix meeting tab audio + user microphone into one stream so both are recorded.
 * Uses Web Audio API. Caller must close audioContext and stop all streams when done.
 */
async function getTabAndMicMixedStream() {
  const { audioStream: tabAudioStream, displayStream } = await getTabAudioStream();
  const micStream = await getMicrophoneStream();

  const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
  const tabSource = ctx.createMediaStreamSource(tabAudioStream);
  const micSource = ctx.createMediaStreamSource(micStream);
  const destination = ctx.createMediaStreamDestination();

  tabSource.connect(destination);
  micSource.connect(destination);

  return {
    mixedStream: destination.stream,
    audioContext: ctx,
    displayStream,
    micStream,
  };
}

export function useRecorder() {
  const [sessionId, setSessionId] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [chunks, setChunks] = useState([]);
  const [pendingKeys, setPendingKeys] = useState(new Set()); // 'sessionId:index' for UI
  const [error, setError] = useState(null);

  const streamRef = useRef(null);
  const displayStreamRef = useRef(null);
  const audioContextRef = useRef(null);
  const micStreamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunkIndexRef = useRef(0);
  const chunkIntervalMsRef = useRef(3 * 60 * 1000); // default 3 min
  const refreshChunksRef = useRef(() => {});

  const processQueue = useCallback(async () => {
    const pending = await uploadQueue.getAllPending();
    for (const entry of pending) {
      const blob = new Blob([entry.buffer], { type: entry.mimeType || MIME });
      const file = new File([blob], `chunk-${entry.chunkIndex}.webm`, {
        type: blob.type,
      });
      try {
        await api.uploadChunk(entry.sessionId, {
          chunkIndex: entry.chunkIndex,
          startTs: entry.startTs,
          endTs: entry.endTs,
          durationSec: entry.durationSec,
          mimeType: entry.mimeType || MIME,
          file,
        });
        await uploadQueue.remove(entry.sessionId, entry.chunkIndex);
        setPendingKeys((prev) => {
          const next = new Set(prev);
          next.delete(uploadQueue.idempotencyKey(entry.sessionId, entry.chunkIndex));
          return next;
        });
        // Refresh list so this chunk appears (no repeated poll elsewhere)
        refreshChunksRef.current();
      } catch (err) {
        const retryCount = (entry.retryCount || 0) + 1;
        if (retryCount <= uploadQueue.MAX_RETRIES) {
          await uploadQueue.updateRetry(entry.sessionId, entry.chunkIndex, retryCount);
          const delay = uploadQueue.backoffMs(retryCount);
          setTimeout(processQueue, delay);
        }
        break; // one at a time with backoff
      }
    }
  }, []);

  // Single upload worker: process queue when new items or on interval
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      while (!cancelled) {
        await processQueue();
        await new Promise((r) => setTimeout(r, 2000));
      }
    };
    run();
    return () => { cancelled = true; };
  }, [processQueue]);

  // On mount: resume uploading any persisted pending chunks
  useEffect(() => {
    uploadQueue.getAllPending().then((entries) => {
      const keys = new Set(entries.map((e) => uploadQueue.idempotencyKey(e.sessionId, e.chunkIndex)));
      setPendingKeys(keys);
    });
  }, []);

  const startRecording = useCallback(
    async (chunkIntervalMinutes = 3, source = 'microphone') => {
      setError(null);
      const intervalSec = Math.max(30, Math.min(3600, chunkIntervalMinutes * 60));
      const intervalMs = intervalSec * 1000;
      chunkIntervalMsRef.current = intervalMs;

      try {
        let stream;
        if (source === 'tab') {
          const { audioStream, displayStream } = await getTabAudioStream();
          stream = audioStream;
          displayStreamRef.current = displayStream;
        } else if (source === 'tab_mic') {
          const { mixedStream, audioContext, displayStream, micStream } =
            await getTabAndMicMixedStream();
          stream = mixedStream;
          displayStreamRef.current = displayStream;
          audioContextRef.current = audioContext;
          micStreamRef.current = micStream;
        } else {
          stream = await getMicrophoneStream();
        }
        streamRef.current = stream;

        const session = await api.createSession(intervalSec);
        const sid = session.session_id;
        setSessionId(sid);
        chunkIndexRef.current = 0;
        setChunks([]);

        const recorder = new MediaRecorder(stream, {
          mimeType: MIME,
          audioBitsPerSecond: 128000,
        });

        recorder.ondataavailable = async (e) => {
          if (!e.data || e.data.size === 0) return;
          const idx = chunkIndexRef.current++;
          const startTs = new Date(Date.now() - e.data.size / (128000 / 8)).toISOString();
          const endTs = new Date().toISOString();
          const durationSec = e.data.size / (128000 / 8);

          try {
            const file = new File([e.data], `chunk-${idx}.webm`, { type: e.data.type });
            await api.uploadChunk(sid, {
              chunkIndex: idx,
              startTs,
              endTs,
              durationSec,
              mimeType: e.data.type || MIME,
              file,
            });
            setChunks((prev) => [
              ...prev,
              {
                chunk_index: idx,
                start_ts: startTs,
                end_ts: endTs,
                duration_sec: durationSec,
                uploaded_at: new Date().toISOString(),
                file_path: `storage/${sid}/${idx}.webm`,
              },
            ]);
          } catch (err) {
            await uploadQueue.enqueue(sid, idx, startTs, endTs, durationSec, e.data.type || MIME, e.data);
            setPendingKeys((prev) => new Set(prev).add(uploadQueue.idempotencyKey(sid, idx)));
          }
        };

        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          displayStreamRef.current?.getTracks().forEach((t) => t.stop());
          displayStreamRef.current = null;
          micStreamRef.current?.getTracks().forEach((t) => t.stop());
          micStreamRef.current = null;
          if (audioContextRef.current?.state !== 'closed') {
            audioContextRef.current?.close();
          }
          audioContextRef.current = null;
          streamRef.current = null;
          recorderRef.current = null;
          setIsRecording(false);
        };

        recorder.start(chunkIntervalMsRef.current);
        recorderRef.current = recorder;
        setIsRecording(true);
      } catch (err) {
        setError(err.message || 'Failed to start recording');
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        displayStreamRef.current?.getTracks().forEach((t) => t.stop());
        displayStreamRef.current = null;
        micStreamRef.current?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        if (audioContextRef.current?.state !== 'closed') {
          audioContextRef.current?.close();
        }
        audioContextRef.current = null;
      }
    },
    []
  );

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;

    // Critical: requestData() flushes the final partial chunk so we don't lose audio.
    recorder.requestData();
    recorder.stop();

    if (sessionId) {
      try {
        await api.stopSession(sessionId);
      } catch (_) {}
    }
  }, [sessionId]);

  // Page Visibility API: keep recording when tab is hidden (no pause)
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden && recorderRef.current?.state === 'recording') {
        // Optional: some browsers may throttle; we do nothing special, recording continues.
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  const refreshChunks = useCallback(async () => {
    if (!sessionId) return;
    try {
      const list = await api.listChunks(sessionId);
      setChunks(list);
    } catch (_) {}
  }, [sessionId]);

  refreshChunksRef.current = refreshChunks;

  return {
    sessionId,
    isRecording,
    chunks,
    pendingKeys,
    error,
    startRecording,
    stopRecording,
    refreshChunks,
  };
}
