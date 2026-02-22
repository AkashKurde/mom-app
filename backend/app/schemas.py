"""Pydantic request/response schemas."""
from datetime import datetime
from pydantic import BaseModel, Field


class SessionCreate(BaseModel):
    chunk_interval_sec: int | None = Field(None, ge=30, le=3600)


class SessionResponse(BaseModel):
    session_id: str
    created_at: datetime

    class Config:
        from_attributes = True


class SessionStopResponse(BaseModel):
    session_id: str
    end_time: datetime


class ChunkResponse(BaseModel):
    chunk_index: int
    start_ts: datetime
    end_ts: datetime
    duration_sec: float
    uploaded_at: datetime
    file_path: str

    class Config:
        from_attributes = True


class ChunkListResponse(BaseModel):
    chunks: list[ChunkResponse]


class ChunkUploadResponse(BaseModel):
    chunk_index: int
    file_path: str
    uploaded_at: datetime
