# Audio Chunk Recorder – MVP

Production-ready MVP: browser records audio, splits into configurable N-minute chunks, uploads each chunk to the backend with retry and idempotency.

---

## Summary: What’s in place and how to run

### What’s in place

- **Frontend (React + Vite):** Start/Stop recording, chunk interval (3 / 5 / custom minutes), recording wave, chunk list with download links. Failed uploads go to IndexedDB and retry with exponential backoff; on app load, queued chunks resume uploading. Recording continues when the tab is hidden.
- **Backend (FastAPI + SQLite):** Create session, upload chunks (idempotent by `session_id` + `chunk_index`), stop session, list chunks, download chunk. Audio files under `storage/{session_id}/{chunk_index}.webm`; metadata in SQLite.
- **Reliability:** MediaRecorder `start(timeslice)` for gap-free chunks; `requestData()` before `stop()` so the final partial chunk is uploaded; idempotency and retry queue to avoid duplicates and handle network failures.

### How to run

1. **Backend** (first terminal):
   ```bash
   cd backend
   pip install -r requirements.txt
   python -m uvicorn app.main:app --reload
   ```
   API: **http://localhost:8000**

2. **Frontend** (second terminal):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   App: **http://localhost:5173**

3. In the browser: allow microphone → choose chunk interval → **Start Recording** → **Stop Recording** when done. Chunks appear in the list with download links.

**Note:** Default Vite proxy forwards `/api` to the backend; no `VITE_API_BASE` needed for local dev. Set it (e.g. `http://localhost:8000`) if you need to call the API from another origin.

---

## Commands (all in one place)

All commands assume you are in the project root `mom-app/` unless stated.

| What | Command |
|------|--------|
| **Install backend deps** | `cd backend` then `pip install -r requirements.txt` |
| **Run backend** | `cd backend` then `python -m uvicorn app.main:app --reload` |
| **Install frontend deps** | `cd frontend` then `npm install` |
| **Run frontend (dev)** | `cd frontend` then `npm run dev` |
| **Build frontend** | `cd frontend` then `npm run build` |
| **Preview frontend build** | `cd frontend` then `npm run preview` |
| **Clear DB only** | `cd backend` then `python scripts/clear_db.py` |
| **Clear DB + storage** | `cd backend` then `python scripts/clear_db.py --storage` |

From repo root you can also run the clear script as: `python backend/scripts/clear_db.py` or `python backend/scripts/clear_db.py --storage`.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Browser (React + Vite)                                                 │
│  ┌──────────────┐  ┌─────────────────┐  ┌─────────────────────────────┐ │
│  │ MediaRecorder│  │ Upload Queue    │  │ IndexedDB (pending chunks)  │ │
│  │ timeslice=N  │──│ + retry +       │──│ persist across refresh       │ │
│  │ min          │  │ idempotency key │  │ resume on load               │ │
│  └──────────────┘  └────────┬────────┘  └─────────────────────────────┘ │
│         │                   │                                            │
│  Page Visibility API: keep recording when tab hidden                     │
└─────────┼───────────────────┼──────────────────────────────────────────┘
          │                   │ HTTP POST multipart
          ▼                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  Backend (FastAPI)                                                      │
│  ┌─────────────┐  ┌──────────────┐  ┌─────────────────────────────────┐│
│  │ POST        │  │ Chunk upload  │  │ storage/{session_id}/           ││
│  │ /sessions   │  │ idempotent    │  │   {chunk_index}.webm            ││
│  │ PATCH stop  │  │ (session_id  │  │ SQLite: sessions + audio_chunks ││
│  │ GET chunks  │  │  + chunk_idx) │  │                                 ││
│  └─────────────┘  └──────────────┘  └─────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────────────┘
```

### Data flow

1. **Start**: Frontend calls `POST /sessions` → backend creates `RecordingSession`, returns `session_id`. Frontend starts `MediaRecorder` with `start(timeslice)` where `timeslice = chunk_interval_ms`.
2. **Chunk**: Every N minutes (and on Stop), `ondataavailable` fires with a Blob. Frontend assigns `chunk_index` (monotonic), builds idempotency key `{session_id}:{chunk_index}`, adds to upload queue. Queue worker POSTs to `POST /sessions/{id}/chunks`; on failure, stores in IndexedDB and retries with exponential backoff.
3. **Stop**: User clicks Stop → `recorder.requestData()` to flush final chunk → `recorder.stop()`. Final blob is queued and uploaded. Frontend calls `PATCH /sessions/{id}/stop`.
4. **Resume**: On app load, frontend reads pending chunks from IndexedDB and resumes uploads.

## DB schema

| Table: `recording_sessions` | |
|-----------------------------|---|
| id | TEXT PK (UUID) |
| created_at | DATETIME |
| end_time | DATETIME NULL |
| chunk_interval_sec | INT NULL |

| Table: `audio_chunks` | |
|------------------------|---|
| id | INTEGER PK |
| session_id | TEXT FK → recording_sessions.id |
| chunk_index | INT (0-based) |
| start_ts | DATETIME |
| end_ts | DATETIME |
| duration_sec | FLOAT |
| mime_type | TEXT |
| file_path | TEXT |
| uploaded_at | DATETIME |
| UNIQUE(session_id, chunk_index) for idempotency |

## API contract

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | /sessions | Create session. Body: `{}` or `{"chunk_interval_sec": 180}`. Returns `{ "session_id": "uuid", "created_at": "..." }`. |
| POST | /sessions/{session_id}/chunks | Upload chunk. Multipart: `chunk_index`, `start_ts`, `end_ts`, `duration_sec`, `mime_type`, `file`. Idempotent by (session_id, chunk_index). Returns `{ "chunk_index": 0, "file_path": "...", "uploaded_at": "..." }`. |
| PATCH | /sessions/{session_id}/stop | Set session end_time. Returns `{ "session_id": "...", "end_time": "..." }`. |
| GET | /sessions/{session_id}/chunks | List chunks ordered by chunk_index. Returns `{ "chunks": [ { "chunk_index", "start_ts", "end_ts", "duration_sec", "uploaded_at", "file_path" }, ... ] }`. |
| GET | /sessions/{session_id}/chunks/{chunk_index}/download | Stream chunk file. |

## API request/response examples

**POST /sessions**
```json
Request:  {}  or  { "chunk_interval_sec": 300 }
Response: { "session_id": "550e8400-e29b-41d4-a716-446655440000", "created_at": "2025-02-20T12:00:00Z" }
```

**POST /sessions/{session_id}/chunks** (multipart/form-data)
- `chunk_index`: 0
- `start_ts`, `end_ts`: ISO8601
- `duration_sec`: 180.5
- `mime_type`: audio/webm;codecs=opus
- `file`: audio file
Response: `{ "chunk_index": 0, "file_path": "session-uuid/0.webm", "uploaded_at": "..." }`

**GET /sessions/{session_id}/chunks**
```json
Response: { "chunks": [ { "chunk_index": 0, "start_ts": "...", "end_ts": "...", "duration_sec": 180.5, "uploaded_at": "...", "file_path": "..." } ] }
```

## Configuration

- Chunk interval: 30s–3600s (validated backend). Default 180 (3 min). UI: 3 min, 5 min, or custom.
- Max chunk upload size: 50 MB (backend).
- Supported mime: `audio/webm;codecs=opus` (Chrome).

## Browser notes

- **MediaRecorder timeslice**: Chunks are emitted every N ms without gaps when using a single `start(timeslice)`. Calling `requestData()` before `stop()` ensures the final partial chunk is delivered.
- **Tab hidden**: Recording continues when the tab is in the background (Page Visibility API does not pause; we do not stop the recorder).
- **Meeting / screen capture**: Use “Record from: Meeting tab” or **Meeting tab + my mic**. Tab-only captures others' audio; **Meeting tab + my mic** mixes tab audio and your microphone so the recording includes everyone including you. Check **Share tab audio** or **Share system audio** when sharing.
- **Safari**: May use a different mime type (e.g. audio/mp4); backend accepts and stores any provided mime and extension.
