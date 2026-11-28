"""OpenAI embedding access shared by index builds, search, and evaluation."""

import os
from contextlib import contextmanager
from pathlib import Path
from time import perf_counter

import numpy as np

OPENAI_MODELS = ("text-embedding-3-large", "text-embedding-3-small")
OPENAI_ENV_FILE = Path.home() / ".config" / "beoreok-sajang" / ".env"


def load_api_key(env_file=OPENAI_ENV_FILE):
    from dotenv import dotenv_values

    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not key:
        key = (dotenv_values(env_file, interpolate=False).get("OPENAI_API_KEY") or "").strip()
    if not key:
        raise ValueError(f"OPENAI_API_KEY를 환경변수 또는 {env_file}에 설정해 주세요.")
    return key


@contextmanager
def openai_client():
    from openai import APIConnectionError, APIStatusError, OpenAI

    with OpenAI(
        api_key=load_api_key(), base_url="https://api.openai.com/v1", timeout=60, max_retries=2,
    ) as client:
        try:
            yield client
        except APIStatusError as error:
            raise ValueError(f"OpenAI API 요청 실패 (HTTP {error.status_code})") from None
        except APIConnectionError:
            raise ValueError("OpenAI API에 연결할 수 없습니다.") from None


def embed_openai(client, model, texts, *, label=None, batch_size=48):
    vectors, tokens = [], 0
    started = perf_counter()
    for offset in range(0, len(texts), batch_size):
        batch = texts[offset:offset + batch_size]
        response = client.embeddings.create(model=model, input=batch)
        ordered = sorted(response.data, key=lambda item: item.index)
        if [item.index for item in ordered] != list(range(len(batch))):
            raise ValueError("OpenAI API가 반환한 임베딩의 순서나 개수가 예상과 다릅니다.")
        vectors.extend(item.embedding for item in ordered)
        tokens += response.usage.total_tokens
        if label:
            print(f"{label} {len(vectors)}/{len(texts)}", flush=True)
    matrix = np.asarray(vectors, dtype=np.float32)
    if matrix.ndim != 2 or not matrix.shape[1] or not np.isfinite(matrix).all():
        raise ValueError("OpenAI API가 유효한 임베딩 배열을 반환하지 않았습니다.")
    return matrix, {"seconds": round(perf_counter() - started, 2), "tokens": tokens}
