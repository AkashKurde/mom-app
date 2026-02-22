"""App configuration: storage path, limits, CORS."""
from pathlib import Path
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Loaded from env; defaults for dev."""

    storage_root: Path = Path("storage")
    database_url: str = "sqlite+aiosqlite:///./audio_recorder.db"
    max_chunk_size_mb: int = 50
    chunk_interval_min_sec: int = 30
    chunk_interval_max_sec: int = 3600  # 60 min
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    class Config:
        env_prefix = "AUDIO_"
        env_file = ".env"

    @property
    def max_chunk_size_bytes(self) -> int:
        return self.max_chunk_size_mb * 1024 * 1024

    def cors_origin_list(self):
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
