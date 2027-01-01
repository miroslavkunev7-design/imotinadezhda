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
    # Нивата на усилие (core/effort.py). UltraCode е моделът на Ultra плюс onyx_coder_model за поправките на код.
    onyx_basic_model: str = "onyx:basic"
    onyx_pro_model: str = "onyx:pro"
    onyx_ultra_model: str = "onyx:ultra"
    # Кратките помощни четения. Празно = моделът на Basic.
    onyx_fast_model: str = ""
    # 0 = всички ядра без две.
    onyx_num_thread: int = Field(default=0, ge=0, le=256)
    # Моделът на разговора стои най-дълго, за да не чете правилата си отначало. Помощните излизат първи.
    onyx_keep_alive: str = "30m"
    onyx_helper_keep_alive: str = "5m"
    # Мислене на глас за Ultra и UltraCode. На процесор добавя минути преди първата дума.
    onyx_thinking: bool = False
    # Секунди до първата дума и за целия отговор. 0 = според нивото.
    onyx_first_token_timeout: int = Field(default=0, ge=0, le=7200)
    onyx_answer_timeout: int = Field(default=0, ge=0, le=14400)
    # Старите имена: core следва нивото на разговора, deep е Ultra. Ползват се и докато новите още ги няма.
    onyx_core_model: str = "onyx:core"
    onyx_deep_model: str = "onyx:deep"
    onyx_coder_model: str = "onyx:coder"
    onyx_vision_model: str = "onyx:vision"
    onyx_vision_timeout: int = Field(default=300, ge=10, le=600)
    onyx_tesseract_bin: str = "tesseract"
    onyx_embed_model: str = "bge-m3"
    # Ключ само за чата на сайта на агенцията. Празно = сайтът ползва главния ключ, което не е препоръчително.
    onyx_site_token: str = ""
    # Нивото за сайта, когато той не поиска друго: light, medium, high, xhigh, max или ultra.
    onyx_site_effort: str = "ultra"
    # Празно = моделът на нивото. Контекстът е и таванът за дължината на разговора на сайта.
    onyx_site_model: str = ""
    onyx_site_context: int = Field(default=16384, ge=4096)
    # Най-ниското ниво, с което Dot върши работа. По-малките модели бъркат формите на инструментите.
    onyx_dot_effort: str = "high"
    # Таван за един ход на Dot в токени. Процесорът чете бавно: по-голям таван помни повече от разговора, но се чака по-дълго.
    onyx_dot_context: int = Field(default=24576, ge=16384)
    # Папката с екрана на Тед. Празно или липсваща папка = адресът /ted не се отваря.
    onyx_ted_dir: Path = Path("/opt/onyx/ted")
    onyx_memory_dir: Path = Path("/opt/onyx/memory")
    onyx_skills_dir: Path = Path("/opt/onyx/skills")
    onyx_searxng_url: str = "http://127.0.0.1:8888"
    onyx_workspace_dir: Path = Path("/opt/onyx/workspace")
    # Дневникът на инструментите пази и личното на отделените агенти, затова не е в общата папка.
    # Празно = data/audit.jsonl до нея.
    onyx_audit_log: Path | None = None
    onyx_upload_max_mb: int = Field(default=100, ge=1)
    # Адрес на плочки за картата в чата, напр. „https://tiles.example.com/{z}/{x}/{y}.png“. Празно = собствена проста основа, без външна услуга.
    onyx_map_tiles_url: str = ""
    onyx_map_attribution: str = ""
    onyx_computer_shots_dir: Path = Path("/opt/onyx/data/computer-shots")
    # Празно = Chromium на Playwright. Попълва се само при собствен binary.
    onyx_chromium_path: str = ""
    # auto = Xvfb, ако е инсталиран, иначе headless; true/false го фиксира.
    onyx_computer_headed: str = "auto"
    onyx_computer_idle_seconds: int = Field(default=600, ge=30)
    onyx_autolearn_enabled: bool = True
    onyx_autolearn_max_pages: int = Field(default=3, ge=1, le=5)
    onyx_recall_min_score: float = Field(default=0.55, ge=0.0, le=1.0)
    # Ден/нощ файл с последните курсове на ЕЦБ; без мрежа се ползва вграденият снимок.
    onyx_fx_cache: Path = Path("/opt/onyx/data/fx-rates.json")
    onyx_fx_live: bool = True
    onyx_sandbox_image: str = "onyx-sandbox:latest"
    onyx_agent_name: str = "Onyx 7.3"
    onyx_agent_version: str = "7.3"
    onyx_image_backend: str = "sdcpp"
    onyx_sd_bin: str = "/opt/onyx/bin/sd"
    onyx_sd_model: str = "/opt/onyx/models/sd_turbo-f16-q8_0.gguf"
    onyx_sd_taesd: str = "/opt/onyx/models/taesd.safetensors"
    onyx_image_threads: int = Field(default=0, ge=0, le=128)
    onyx_image_timeout: int = Field(default=420, ge=10, le=780)
    onyx_cutout_model: str = "/opt/onyx/models/u2netp.onnx"
    onyx_timezone: str = "Europe/Sofia"
    onyx_inbox_dir: Path = Path("/opt/onyx/workspace/inbox")
    onyx_password_hash: str = ""
    onyx_jwt_secret: str = "CHANGE_ME_JWT"
    onyx_cookie_secure: bool = False
    onyx_domain: str = ""
    onyx_voice_dir: Path = Path("/opt/onyx/models/voice")
    onyx_ffmpeg_bin: str = "ffmpeg"
    onyx_whisper_model: str = "small"
    # По-точен модел само за качени записи. Празно: същият като за микрофона.
    onyx_whisper_file_model: str = ""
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
    # Празно = извежда се от JWT/API token. За VPS сложи отделен ключ и не го комитвай.
    onyx_connector_key: str = ""
    onyx_connector_key_file: str = "/opt/onyx/ops/connector.key"
    # Празно = /opt/onyx/data/site_plugin_vault.enc.json на сървъра, иначе data/ до workspace.
    onyx_site_plugin_vault: Path | None = None

    @property
    def database_url(self) -> str:
        return (
            f"postgresql://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def audit_log(self) -> Path:
        return self.onyx_audit_log or self.onyx_workspace_dir.parent / "data" / "audit.jsonl"

    @property
    def migrations_dir(self) -> Path:
        return Path(__file__).resolve().parent / "migrations"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
