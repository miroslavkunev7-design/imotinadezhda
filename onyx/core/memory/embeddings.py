"""Local bge-m3 embeddings through Ollama."""

from __future__ import annotations

import httpx

from core.config import Settings

# По-кратко от модела на разговора: когато трябва място, първо излиза търсещият модел, той се зарежда за секунда.
EMBED_KEEP_ALIVE = "10m"


class EmbeddingError(RuntimeError):
    pass


class EmbeddingClient:
    def __init__(self, settings: Settings, timeout: float = 60.0) -> None:
        self.settings = settings
        self.timeout = timeout
        self.base_url = settings.ollama_url.rstrip("/")
        self.expected_dim = settings.onyx_embed_dim
        self._cache: dict[str, list[float]] = {}

    async def embed(self, text: str) -> list[float]:
        """One message is looked up in memories and in learned facts, so its vector is computed once."""
        if text not in self._cache:
            vector = await self._compute(text)
            while len(self._cache) >= 128:
                self._cache.pop(next(iter(self._cache)), None)
            self._cache[text] = vector
        return self._cache[text]

    async def _compute(self, text: str) -> list[float]:
        errors: list[str] = []
        for producer in (self._embed_new, self._embed_legacy):
            try:
                vector = await producer(text)
                return self._validate(vector)
            except (httpx.HTTPError, EmbeddingError, KeyError, TypeError, ValueError) as exc:
                errors.append(str(exc))
        raise EmbeddingError("локалното вграждане се провали: " + " | ".join(errors))

    async def _embed_new(self, text: str) -> list[float]:
        payload = {"model": self.settings.onyx_embed_model, "input": text, "keep_alive": EMBED_KEEP_ALIVE}
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(f"{self.base_url}/api/embed", json=payload)
            response.raise_for_status()
            data = response.json()
        embeddings = data.get("embeddings") or []
        if embeddings:
            return [float(value) for value in embeddings[0]]
        if data.get("embedding"):
            return [float(value) for value in data["embedding"]]
        raise EmbeddingError("/api/embed не върна вектор")

    async def _embed_legacy(self, text: str) -> list[float]:
        payload = {"model": self.settings.onyx_embed_model, "prompt": text, "keep_alive": EMBED_KEEP_ALIVE}
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(f"{self.base_url}/api/embeddings", json=payload)
            response.raise_for_status()
            data = response.json()
        vector = data.get("embedding")
        if not vector and data.get("embeddings"):
            vector = data["embeddings"][0]
        if not vector:
            raise EmbeddingError("/api/embeddings не върна вектор")
        return [float(value) for value in vector]

    def _validate(self, vector: list[float]) -> list[float]:
        if len(vector) != self.expected_dim:
            raise EmbeddingError(
                f"очаквана размерност {self.expected_dim}, получена {len(vector)}"
            )
        return vector
