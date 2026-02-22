"""
Chunk upload with idempotency: (session_id, chunk_index) unique.
If same chunk is re-uploaded (retry), we overwrite the file and update metadata;
no duplicate DB row thanks to UNIQUE(session_id, chunk_index).
"""
import logging
from datetime import datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import AudioChunk, RecordingSession

logger = logging.getLogger(__name__)


def _session_storage_dir(session_id: str) -> Path:
    d = settings.storage_root / session_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def _extension_for_mime(mime_type: str) -> str:
    if "webm" in (mime_type or "").lower():
        return "webm"
    if "ogg" in (mime_type or "").lower():
        return "ogg"
    return "webm"


class ChunkService:
    async def upload_chunk(
        self,
        db: AsyncSession,
        session_id: str,
        chunk_index: int,
        start_ts: datetime,
        end_ts: datetime,
        duration_sec: float,
        mime_type: str,
        file_content: bytes,
    ) -> tuple[AudioChunk, bool]:
        """
        Idempotent upload: if (session_id, chunk_index) exists, overwrite file
        and update row; otherwise insert. Returns (chunk, created).
        """
        ext = _extension_for_mime(mime_type)
        storage_dir = _session_storage_dir(session_id)
        file_path = storage_dir / f"{chunk_index}.{ext}"
        rel_path = f"{session_id}/{chunk_index}.{ext}"

        # Check existing for idempotency
        result = await db.execute(
            select(AudioChunk).where(
                AudioChunk.session_id == session_id,
                AudioChunk.chunk_index == chunk_index,
            )
        )
        existing = result.scalar_one_or_none()

        # Always write/overwrite file (retry may send same chunk again)
        file_path.write_bytes(file_content)

        if existing:
            existing.start_ts = start_ts
            existing.end_ts = end_ts
            existing.duration_sec = duration_sec
            existing.mime_type = mime_type
            existing.file_path = str(rel_path)
            existing.uploaded_at = datetime.utcnow()
            await db.flush()
            logger.info("Idempotent update chunk session=%s index=%s", session_id, chunk_index)
            return existing, False

        chunk = AudioChunk(
            session_id=session_id,
            chunk_index=chunk_index,
            start_ts=start_ts,
            end_ts=end_ts,
            duration_sec=duration_sec,
            mime_type=mime_type,
            file_path=str(rel_path),
        )
        db.add(chunk)
        await db.flush()
        logger.info("Inserted chunk session=%s index=%s", session_id, chunk_index)
        return chunk, True

    async def list_chunks(
        self, db: AsyncSession, session_id: str
    ) -> list[AudioChunk]:
        result = await db.execute(
            select(AudioChunk)
            .where(AudioChunk.session_id == session_id)
            .order_by(AudioChunk.chunk_index)
        )
        return list(result.scalars().all())

    def get_chunk_file_path(self, session_id: str, chunk_index: int) -> Path | None:
        """Resolve path for streaming; returns None if not found on disk."""
        d = settings.storage_root / session_id
        if not d.exists():
            return None
        for ext in ("webm", "ogg"):
            p = d / f"{chunk_index}.{ext}"
            if p.exists():
                return p
        return None


chunk_service = ChunkService()
