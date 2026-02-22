"""Session and chunk endpoints."""
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas import (
    ChunkListResponse,
    ChunkResponse,
    ChunkUploadResponse,
    SessionCreate,
    SessionResponse,
    SessionStopResponse,
)
from app.services.chunk import chunk_service
from app.services.session import session_service
from app.config import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/sessions", tags=["sessions"])


@router.post("", response_model=SessionResponse)
async def create_session(
    body: SessionCreate | None = Body(None),
    db: AsyncSession = Depends(get_db),
):
    """Create a new recording session. Optional chunk_interval_sec (30–3600)."""
    interval = None
    if body is not None and body.chunk_interval_sec is not None:
        if not (settings.chunk_interval_min_sec <= body.chunk_interval_sec <= settings.chunk_interval_max_sec):
            raise HTTPException(
                400,
                detail=f"chunk_interval_sec must be between {settings.chunk_interval_min_sec} and {settings.chunk_interval_max_sec}",
            )
        interval = body.chunk_interval_sec
    session = await session_service.create(db, chunk_interval_sec=interval)
    return SessionResponse(session_id=session.id, created_at=session.created_at)


@router.patch("/{session_id}/stop", response_model=SessionStopResponse)
async def stop_session(
    session_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Mark session as stopped (set end_time)."""
    end_time = await session_service.stop(db, session_id)
    if end_time is None:
        raise HTTPException(404, detail="Session not found")
    return SessionStopResponse(session_id=session_id, end_time=end_time)


@router.post("/{session_id}/chunks", response_model=ChunkUploadResponse)
async def upload_chunk(
    session_id: str,
    chunk_index: int = Form(...),
    start_ts: str = Form(...),
    end_ts: str = Form(...),
    duration_sec: float = Form(...),
    mime_type: str = Form("audio/webm;codecs=opus"),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """
    Upload a chunk. Idempotent: same (session_id, chunk_index) overwrites file
    and updates DB row. Multipart form with metadata + file.
    """
    # Ensure session exists
    session = await session_service.get(db, session_id)
    if not session:
        raise HTTPException(404, detail="Session not found")

    try:
        start_dt = datetime.fromisoformat(start_ts.replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(end_ts.replace("Z", "+00:00"))
        if start_dt.tzinfo:
            start_dt = start_dt.astimezone(timezone.utc).replace(tzinfo=None)
        if end_dt.tzinfo:
            end_dt = end_dt.astimezone(timezone.utc).replace(tzinfo=None)
    except ValueError as e:
        raise HTTPException(400, detail=f"Invalid timestamps: {e}") from e

    if chunk_index < 0:
        raise HTTPException(400, detail="chunk_index must be >= 0")

    content = await file.read()
    if len(content) > settings.max_chunk_size_bytes:
        raise HTTPException(
            413,
            detail=f"Chunk size exceeds max {settings.max_chunk_size_mb} MB",
        )

    chunk, _ = await chunk_service.upload_chunk(
        db=db,
        session_id=session_id,
        chunk_index=chunk_index,
        start_ts=start_dt,
        end_ts=end_dt,
        duration_sec=duration_sec,
        mime_type=mime_type or "audio/webm;codecs=opus",
        file_content=content,
    )
    return ChunkUploadResponse(
        chunk_index=chunk.chunk_index,
        file_path=chunk.file_path,
        uploaded_at=chunk.uploaded_at,
    )


@router.get("/{session_id}/chunks", response_model=ChunkListResponse)
async def list_chunks(
    session_id: str,
    db: AsyncSession = Depends(get_db),
):
    """List all chunks for a session, ordered by chunk_index."""
    session = await session_service.get(db, session_id)
    if not session:
        raise HTTPException(404, detail="Session not found")
    chunks = await chunk_service.list_chunks(db, session_id)
    return ChunkListResponse(
        chunks=[
            ChunkResponse(
                chunk_index=c.chunk_index,
                start_ts=c.start_ts,
                end_ts=c.end_ts,
                duration_sec=c.duration_sec,
                uploaded_at=c.uploaded_at,
                file_path=c.file_path,
            )
            for c in chunks
        ]
    )


@router.get("/{session_id}/chunks/{chunk_index}/download")
async def download_chunk(
    session_id: str,
    chunk_index: int,
    db: AsyncSession = Depends(get_db),
):
    """Stream chunk file. Returns 404 if session/chunk missing or file not on disk."""
    session = await session_service.get(db, session_id)
    if not session:
        raise HTTPException(404, detail="Session not found")
    path = chunk_service.get_chunk_file_path(session_id, chunk_index)
    if not path or not path.exists():
        raise HTTPException(404, detail="Chunk file not found")
    return FileResponse(
        path,
        media_type="audio/webm",
        filename=f"chunk_{chunk_index}.webm",
    )
