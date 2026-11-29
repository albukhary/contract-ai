from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://contract:contract@db:5432/contract_ai"
    upload_dir: str = "/data/uploads"
    max_upload_mb: int = 25

    jwt_secret: str = "change-me"
    jwt_expire_hours: int = 12

    admin_email: str = "admin@example.com"
    admin_password: str = "admin12345"
    admin_name: str = "Administrator"

    # Claude
    anthropic_api_key: str | None = None
    claude_model: str = "claude-opus-5-5"
    claude_effort: str = "high"  # low | medium | high | xhigh | max
    claude_max_tokens: int = 64000
    # Server-side refusal fallback (re-runs a declined request on Anthropic's recommended model)
    enable_refusal_fallback: bool = True
    # Domains the /LEGAL web research tool may search and cite
    legal_research_domains: str = "lex.uz,gov.uz,minjust.uz,soliq.uz"

    @property
    def legal_domains(self) -> list[str]:
        return [d.strip() for d in self.legal_research_domains.split(",") if d.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
