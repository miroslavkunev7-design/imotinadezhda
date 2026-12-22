"""Load local Onyx settings from environment and .env."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _env_files() -> tuple[str, ...]:
    candidates = [
        Path("/opt/onyx/.env"),
        Path(__file__).resolve().parents[1] / ".env",
        Path.cwd() / ".env",
    ]
    return tuple(str(path) for path in candidates if path.is_file())


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_env_files() or (".env",),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    postgres_db: str = "onyx"
    postgres_user: str = "onyx"
    postgres_password: str = "CHANGE_ME"
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5432

    onyx_api_token: str = "CHANGE_ME"
    ollama_url: str = "http://127.0.0.1:11434"
    onyx_core_model: str = "onyx:core"
    onyx_deep_model: str = "onyx:deep"
    onyx_embed_model: str = "bge-m3"
    onyx_memory_dir: Path = Path("/opt/onyx/memory")
    onyx_skills_dir: Path = Path("/opt/onyx/skills")
    onyx_searxng_url: str = "http://127.0.0.1:8888"
    onyx_workspace_dir: Path = Path("/opt/onyx/workspace")
    onyx_computer_shots_dir: Path = Path("/opt/onyx/data/computer-shots")
    onyx_sandbox_image: str = "onyx-sandbox:latest"
    onyx_agent_name: str = "Onyx 7.3"
    onyx_agent_version: str = "7.3"
    onyx_image_backend: str = "sdcpp"
    onyx_sd_bin: str = "/opt/onyx/bin/sd"
    onyx_sd_model: str = "/opt/onyx/models/sdxl-turbo.gguf"
    onyx_image_timeout: int = 180
    onyx_timezone: str = "Europe/Sofia"
    onyx_inbox_dir: Path = Path("/opt/onyx/workspace/inbox")
    onyx_password_hash: str = ""
    onyx_jwt_secret: str = "CHANGE_ME_JWT"
    onyx_cookie_secure: bool = False
    onyx_domain: str = ""
    onyx_voice_dir: Path = Path("/opt/onyx/models/voice")
    onyx_ffmpeg_bin: str = "ffmpeg"
    onyx_whisper_model: str = "small"
    onyx_whisper_compute: str = "int8"
    onyx_whisper_threads: int = 8
    onyx_whisper_language: str = "bg"
    onyx_tts_engine: str = "piper"
    onyx_tts_fallback: str = "espeak"
    onyx_piper_bin: str = "piper"
    onyx_piper_model: Path = Path("/opt/onyx/models/voice/bg_BG-dimitar-medium.onnx")
    onyx_espeak_bin: str = "espeak-ng"
    onyx_xtts_model: str = "tts_models/multilingual/multi-dataset/xtts_v2"
    livekit_api_key: str = ""
    livekit_api_secret: str = ""
    onyx_livekit_url: str = ""
    onyx_livekit_host: str = "127.0.0.1"
    onyx_livekit_port: int = 7880
    onyx_api_host: str = "127.0.0.1"
    onyx_api_port: int = 8000
    onyx_embed_dim: int = 1024
    onyx_history_limit: int = Field(default=16, ge=2, le=64)

    @property
    def database_url(self) -> str:
        return (
            f"postgresql://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def migrations_dir(self) -> Path:
        return Path(__file__).resolve().parent / "migrations"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
