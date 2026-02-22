"""Session CRUD: create, stop, get."""
import logging
import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import RecordingSession

logger = logging.getLogger(__name__)


class SessionService:
    async def create(
        self, db: AsyncSession, chunk_interval_sec: int | None = None
    ) -> RecordingSession:
        session_id = str(uuid.uuid4())
        session = RecordingSession(
            id=session_id,
            chunk_interval_sec=chunk_interval_sec,
        )
        db.add(session)
        await db.flush()
        logger.info("Created session %s", session_id)
        return session

    async def get(self, db: AsyncSession, session_id: str) -> RecordingSession | None:
        result = await db.execute(
            select(RecordingSession).where(RecordingSession.id == session_id)
        )
        return result.scalar_one_or_none()

    async def stop(self, db: AsyncSession, session_id: str) -> datetime | None:
        session = await self.get(db, session_id)
        if not session:
            return None
        session.end_time = datetime.utcnow()
        await db.flush()
        logger.info("Stopped session %s", session_id)
        return session.end_time


session_service = SessionService()
