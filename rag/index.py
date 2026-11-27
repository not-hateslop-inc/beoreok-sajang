"""Build and query the local citation-backed RAG index."""

import argparse
import json
import os
import re
import sqlite3
import tempfile
import textwrap
from collections import Counter, defaultdict
from contextlib import closing
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path

import numpy as np

from .kure_embeddings import KURE_MODEL, KureEmbeddings
from .openai_embeddings import OPENAI_MODELS, embed_openai, openai_client
from .sources import ID_PATTERN, all_sources

E5_MODEL = "intfloat/multilingual-e5-small"
DEFAULT_MODEL = KURE_MODEL
LOCAL_MODELS = (KURE_MODEL, E5_MODEL)
SOURCE_CONTEXT_MAX_CHARS = 1800
DEFAULT_DATA = Path(__file__).resolve().parents[1] / ".rag-data"
SCHEMA = """
CREATE TABLE sources (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    provider TEXT NOT NULL,
    department TEXT NOT NULL,
    kind TEXT NOT NULL,
    url TEXT NOT NULL,
    locator TEXT NOT NULL,
    metadata TEXT NOT NULL
);
CREATE TABLE chunks (
    id INTEGER PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES sources(id),
    section TEXT NOT NULL,
    text TEXT NOT NULL,
    vector BLOB
);
CREATE TABLE identifiers (
    identifier TEXT NOT NULL,
    chunk_id INTEGER NOT NULL REFERENCES chunks(id),
    PRIMARY KEY(identifier, chunk_id)
);
CREATE TABLE build_info (model TEXT NOT NULL);
CREATE INDEX chunks_source ON chunks(source_id);
CREATE VIRTUAL TABLE search_words USING fts5(title, text);
CREATE VIRTUAL TABLE search_trigrams USING fts5(title, text, tokenize='trigram');
"""


def e5_embeddings(data_dir):
    from fastembed import TextEmbedding
    from fastembed.common.model_description import ModelSource, PoolingType

    supported = {item["model"] for item in TextEmbedding.list_supported_models()}
    if E5_MODEL not in supported:
        TextEmbedding.add_custom_model(
            model=E5_MODEL, pooling=PoolingType.MEAN, normalization=True,
            sources=ModelSource(hf=E5_MODEL), dim=384, model_file="onnx/model.onnx",
        )
    return TextEmbedding(model_name=E5_MODEL, cache_dir=str(data_dir / "models"), threads=4)


def chunked(text, max_chars=850):
    buffer = ""
    for paragraph in re.split(r"\n\s*\n", text.strip()):
        if len(paragraph) > max_chars:
            pieces = textwrap.wrap(paragraph, width=max_chars, replace_whitespace=False)
        else:
            pieces = [paragraph]
        for piece in pieces:
            merged = f"{buffer}\n\n{piece}" if buffer else piece
            if buffer and len(merged) > max_chars:
                yield buffer
                buffer = piece
            else:
                buffer = merged
    if buffer:
        yield buffer


def build(data_dir: Path, dense=True, *, model=DEFAULT_MODEL):
    if model not in LOCAL_MODELS:
        raise ValueError(f"지원하지 않는 로컬 임베딩 모델입니다 ({model}).")
    db_path = index_path(data_dir, model)
    with tempfile.NamedTemporaryFile(dir=data_dir, prefix="index-", suffix=".tmp", delete=False) as staged:
        staged_path = Path(staged.name)
    try:
        with closing(sqlite3.connect(staged_path)) as db, db:
            db.executescript(SCHEMA)
            db.execute("INSERT INTO build_info VALUES (?)", (model if dense else "",))
            passages = []
            stats = Counter()
            for source in all_sources(data_dir):
                db.execute(
                    "INSERT INTO sources VALUES (?,?,?,?,?,?,?,?)",
                    (source.id, source.title, source.provider, source.department, source.kind,
                     source.url, source.locator, json.dumps(source.metadata, ensure_ascii=False)),
                )
                stats[source.provider] += 1
                source_ids = {value.upper() for value in source.explicit_ids}
                for section, contents in source.sections:
                    for body in chunked(contents):
                        chunk_id = db.execute(
                            "INSERT INTO chunks(source_id, section, text) VALUES (?,?,?)",
                            (source.id, section, body),
                        ).lastrowid
                        label = " ".join(filter(None, (source.title, section, source.locator)))
                        for table in ("search_words", "search_trigrams"):
                            db.execute(f"INSERT INTO {table}(rowid,title,text) VALUES (?,?,?)", (chunk_id, label, body))
                        ids = source_ids | set(ID_PATTERN.findall(body.upper()))
                        db.executemany("INSERT INTO identifiers VALUES (?,?)", ((value, chunk_id) for value in ids))
                        if dense and source.kind == "document":
                            passages.append((chunk_id, f"{label}\n{body}"))
            print("Sources by provider:", dict(stats), flush=True)
            if passages:
                print(f"{model}로 문단 {len(passages):,}개를 인덱싱합니다.", flush=True)
                ids, texts = zip(*passages, strict=True)
                if model == KURE_MODEL:
                    vectors = KureEmbeddings().documents(texts)
                else:
                    vectors = e5_embeddings(data_dir).embed([f"passage: {text}" for text in texts], batch_size=16)
                for number, (chunk_id, vector) in enumerate(zip(ids, vectors, strict=True), 1):
                    packed = np.asarray(vector, dtype="<f4").tobytes()
                    db.execute("UPDATE chunks SET vector=? WHERE id=?", (packed, chunk_id))
                    if number % 128 == 0 or number == len(passages):
                        print(f"Indexed semantic passages: {number}/{len(passages)}", flush=True)
            if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("SQLite integrity check failed")
        os.replace(staged_path, db_path)
    finally:
        staged_path.unlink(missing_ok=True)
    return db_path


def phrase_query(terms):
    return " OR ".join(f'"{term.replace(chr(34), chr(34) * 2)}"' for term in terms)


def index_path(data_dir, model):
    if model == E5_MODEL:
        return Path(data_dir) / "index.sqlite3"
    if model == KURE_MODEL:
        return Path(data_dir) / "index-kure-v3.sqlite3"
    if model not in OPENAI_MODELS:
        raise ValueError(f"지원하지 않는 인덱스 모델입니다 ({model}).")
    return Path(data_dir) / f"index-{model}.sqlite3"


@dataclass(frozen=True)
class SemanticQuery:
    """A query and matching document vectors supplied by an alternate encoder."""

    ids: np.ndarray
    matrix: np.ndarray
    vector: np.ndarray


class SearchIndex:
    """Reusable read-only index. Search results carry citeable source IDs and URLs."""

    def __init__(self, data_dir=DEFAULT_DATA, *, model=DEFAULT_MODEL):
        self.data_dir = Path(data_dir)
        uri = index_path(self.data_dir, model).resolve().as_uri() + "?mode=ro"
        self.db = sqlite3.connect(uri, uri=True)
        self.db.row_factory = sqlite3.Row
        self.model_name = self.db.execute("SELECT model FROM build_info").fetchone()[0]

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.db.close()

    @cached_property
    def model(self):
        return KureEmbeddings() if self.model_name == KURE_MODEL else e5_embeddings(self.data_dir)

    def embed_query(self, query):
        if self.model_name in OPENAI_MODELS:
            with openai_client() as client:
                vectors, _ = embed_openai(client, self.model_name, [query])
            return vectors[0]
        if self.model_name == KURE_MODEL:
            return self.model.query(query)
        return next(self.model.embed([f"query: {query}"]))

    @cached_property
    def vectors(self):
        rows = self.db.execute(
            "SELECT id, vector FROM chunks WHERE vector IS NOT NULL ORDER BY id"
        ).fetchall()
        if not rows:
            return np.array([], dtype=int), np.empty((0, 384), dtype=np.float32)
        return (
            np.array([row["id"] for row in rows]),
            np.stack([np.frombuffer(row["vector"], dtype="<f4") for row in rows]),
        )

    def stats(self):
        return {
            "sources": dict(self.db.execute("SELECT provider, COUNT(*) FROM sources GROUP BY provider")),
            "chunks": self.db.execute("SELECT COUNT(*) FROM chunks").fetchone()[0],
            "semantic_chunks": self.db.execute("SELECT COUNT(vector) FROM chunks").fetchone()[0],
            "model": self.model_name,
        }

    def record(self, source_id):
        row = self.db.execute("SELECT * FROM sources WHERE id=?", (source_id,)).fetchone()
        if row is None:
            return None
        result = dict(row)
        result["metadata"] = json.loads(result["metadata"])
        return result

    def _short_source_context(self, source_id):
        rows = self.db.execute(
            "SELECT id AS chunk_id, section, text FROM chunks WHERE source_id=? ORDER BY id",
            (source_id,),
        )
        context = []
        char_count = 0
        for row in rows:
            char_count += len(row["section"]) + len(row["text"])
            if char_count > SOURCE_CONTEXT_MAX_CHARS:
                return []
            context.append(dict(row))
        return context if len(context) > 1 else []

    def search(
        self, query, *, limit=8, provider=None, department=None, kind=None,
        dense=True, semantic_query: SemanticQuery | None = None,
    ):
        if limit < 1:
            raise ValueError("limit must be at least one")
        query = query.strip()
        if not query:
            return []
        filters = [(key, value) for key, value in {
            "provider": provider, "department": department, "kind": kind,
        }.items() if value is not None]
        where = "".join(f" AND sources.{key}=?" for key, _ in filters)
        params = tuple(value for _, value in filters)
        width = max(limit * 8, 50)
        terms = list(dict.fromkeys(re.findall(r"[\w-]+", query)))[:24]
        scores = defaultdict(float)
        for table, selected in (
            ("search_words", terms),
            ("search_trigrams", [term for term in terms if len(term) >= 3]),
        ):
            if not selected:
                continue
            rows = self.db.execute(
                f"SELECT chunks.id FROM {table} JOIN chunks ON chunks.id={table}.rowid "
                "JOIN sources ON sources.id=chunks.source_id "
                f"WHERE {table} MATCH ?{where} ORDER BY bm25({table}, 2, 1), chunks.id LIMIT ?",
                (phrase_query(selected), *params, width),
            )
            for rank, row in enumerate(rows, 1):
                scores[row[0]] += 1 / (20 + rank)
        if dense and (self.model_name or semantic_query is not None):
            ids, matrix = (
                (semantic_query.ids, semantic_query.matrix) if semantic_query else self.vectors
            )
            if filters:
                allowed = self.db.execute(
                    "SELECT chunks.id FROM chunks JOIN sources ON sources.id=chunks.source_id "
                    f"WHERE chunks.vector IS NOT NULL{where}", params,
                )
                mask = np.isin(ids, [row[0] for row in allowed])
                ids, matrix = ids[mask], matrix[mask]
            if len(ids):
                vector = semantic_query.vector if semantic_query else self.embed_query(query)
                for rank, index in enumerate(np.argsort(-(matrix @ vector))[:width], 1):
                    scores[int(ids[index])] += 2 / (20 + rank)
        exact = set(ID_PATTERN.findall(query.upper()))
        for identifier in exact:
            rows = self.db.execute(
                "SELECT chunks.id, sources.title, chunks.text FROM identifiers "
                "JOIN chunks ON chunks.id=identifiers.chunk_id "
                "JOIN sources ON sources.id=chunks.source_id "
                f"WHERE identifier=?{where}", (identifier, *params),
            )
            for row in rows:
                scores[row["id"]] += 0.19 if identifier in row["text"].upper() else 0.12
        output = []
        seen = Counter()
        for chunk_id in sorted(scores, key=lambda key: (-scores[key], key)):
            row = self.db.execute(
                "SELECT sources.id AS source_id, sources.title, sources.provider, "
                "sources.department, sources.kind, sources.url, sources.locator, "
                "chunks.section, chunks.text FROM chunks JOIN sources ON sources.id=chunks.source_id "
                "WHERE chunks.id=?", (chunk_id,),
            ).fetchone()
            if seen[row["source_id"]] >= 2:
                continue
            seen[row["source_id"]] += 1
            result = {"chunk_id": chunk_id, "score": round(scores[chunk_id], 6), **dict(row)}
            if row["kind"] == "document" and seen[row["source_id"]] == 1:
                context = self._short_source_context(row["source_id"])
                if context:
                    result["source_context"] = context
            output.append(result)
            if len(output) == limit:
                break
        return output


def indexed_documents(index):
    rows = index.db.execute(
        "SELECT chunks.id, sources.title, chunks.section, sources.locator, chunks.text "
        "FROM chunks JOIN sources ON sources.id=chunks.source_id "
        "WHERE sources.kind = 'document' ORDER BY chunks.id"
    )
    ids, texts = [], []
    for row in rows:
        ids.append(row["id"])
        label = " ".join(filter(None, (row["title"], row["section"], row["locator"])))
        texts.append(f"{label}\n{row['text']}")
    return np.array(ids), texts


def build_openai_index(data_dir, model):
    if model not in OPENAI_MODELS:
        raise ValueError(f"지원하지 않는 OpenAI 임베딩 모델입니다 ({model}).")
    destination = index_path(data_dir, model)
    source_model = DEFAULT_MODEL if index_path(data_dir, DEFAULT_MODEL).is_file() else E5_MODEL
    with SearchIndex(data_dir, model=source_model) as source:
        ids, documents = indexed_documents(source)
        if not documents:
            raise ValueError("인덱싱할 문서가 없습니다. 먼저 로컬 인덱스를 만들어 주세요.")
        print(f"{model}로 문단 {len(documents):,}개를 인덱싱합니다.", flush=True)
        with openai_client() as client:
            vectors, usage = embed_openai(client, model, documents, label="OpenAI 문단 임베딩")
        with tempfile.NamedTemporaryFile(dir=data_dir, prefix="index-openai-", suffix=".tmp", delete=False) as file:
            staged_path = Path(file.name)
        try:
            with closing(sqlite3.connect(staged_path)) as staged, staged:
                source.db.backup(staged)
                staged.execute("UPDATE chunks SET vector=NULL")
                staged.executemany(
                    "UPDATE chunks SET vector=? WHERE id=?",
                    (
                        (np.asarray(vector, dtype="<f4").tobytes(), int(chunk_id))
                        for chunk_id, vector in zip(ids, vectors, strict=True)
                    ),
                )
                staged.execute("UPDATE build_info SET model=?", (model,))
                if staged.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise ValueError("OpenAI 인덱스의 SQLite 무결성 검사에 실패했습니다.")
            os.replace(staged_path, destination)
        finally:
            staged_path.unlink(missing_ok=True)
    print(f"OpenAI 입력 토큰: {usage['tokens']:,}", flush=True)
    return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--model", choices=(*LOCAL_MODELS, *OPENAI_MODELS), default=DEFAULT_MODEL)
    commands = parser.add_subparsers(dest="command", required=True)
    build_command = commands.add_parser("build")
    build_command.add_argument("--keyword-only", action="store_true")
    search = commands.add_parser("search")
    search.add_argument("query")
    search.add_argument("--limit", type=int, default=8)
    search.add_argument("--provider")
    search.add_argument("--department")
    search.add_argument("--kind")
    search.add_argument("--keyword-only", action="store_true")
    record = commands.add_parser("record")
    record.add_argument("source_id")
    commands.add_parser("stats")
    args = parser.parse_args()
    try:
        if args.command == "build":
            if args.model in LOCAL_MODELS:
                print(build(args.data_dir, dense=not args.keyword_only, model=args.model))
            else:
                if args.keyword_only:
                    parser.error("OpenAI 인덱스 빌드에서는 --keyword-only를 사용할 수 없습니다.")
                print(build_openai_index(args.data_dir, args.model))
            return
        with SearchIndex(args.data_dir, model=args.model) as index:
            if args.command == "search":
                result = index.search(
                    args.query, limit=args.limit, provider=args.provider, department=args.department,
                    kind=args.kind, dense=not args.keyword_only,
                )
            elif args.command == "record":
                result = index.record(args.source_id)
            else:
                result = index.stats()
    except (ValueError, sqlite3.Error) as error:
        parser.error(str(error))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
