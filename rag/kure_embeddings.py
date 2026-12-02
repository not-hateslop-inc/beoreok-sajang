"""KURE-v3 document and query embeddings for local search."""

import os
from pathlib import Path

import numpy as np

KURE_MODEL = "nlpai-lab/KURE-v3"
KURE_REVISION = "5b0494e801cd5cc21234012df1b83cfdb42b2065"
KURE_MODEL_DIR = Path.home() / ".cache" / "beoreok-sajang" / "kure-v3" / "model"


class KureEmbeddings:
    def __init__(self):
        import torch
        from sentence_transformers import SentenceTransformer

        device = os.getenv("BEOREOK_EMBEDDING_DEVICE") or (
            "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
        )
        if device not in {"cuda", "mps", "cpu"}:
            raise ValueError("BEOREOK_EMBEDDING_DEVICE는 cuda, mps, cpu 중 하나여야 합니다.")
        if device == "cuda" and not torch.cuda.is_available():
            raise RuntimeError("CUDA GPU에 접근할 수 없습니다.")
        dtype = torch.float32
        if device == "mps" or (device == "cuda" and torch.cuda.is_bf16_supported()):
            dtype = torch.bfloat16
        elif device == "cuda":
            dtype = torch.float16
        model_path = str(KURE_MODEL_DIR) if (KURE_MODEL_DIR / "model.safetensors").is_file() else KURE_MODEL
        self.encoder = SentenceTransformer(
            model_path,
            revision=KURE_REVISION,
            device=device,
            model_kwargs={
                "attn_implementation": "sdpa",
                "torch_dtype": dtype,
            },
        )

        encoder = self.encoder[0].auto_model
        # SDPA may omit the mask for unpadded input. Use the bidirectional
        # checkpoint setting on each attention layer even in that case.
        for layer in encoder.layers:
            layer.self_attn.is_causal = encoder.config.is_causal

    def documents(self, texts):
        values = self.encoder.encode_document(list(texts), batch_size=16, convert_to_tensor=True)
        return self._normalize(values)

    def query(self, text):
        return self._normalize(self.encoder.encode_query(text, convert_to_tensor=True))

    @staticmethod
    def _normalize(values):
        vectors = values.float().cpu().numpy()
        norms = np.linalg.norm(vectors, axis=-1, keepdims=True)
        if not np.isfinite(norms).all() or np.any(norms == 0):
            raise ValueError("KURE-v3가 유효한 임베딩을 반환하지 않았습니다.")
        return vectors / norms
