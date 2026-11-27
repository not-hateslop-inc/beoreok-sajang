"""Compare local and OpenAI embeddings against the same searchable corpus."""

import argparse
import getpass
import json
import os
import sys
import tempfile
import warnings
from pathlib import Path
from statistics import mean
from time import perf_counter

import numpy as np

from .index import DEFAULT_DATA, MODEL, SearchIndex, SemanticQuery

OPENAI_MODELS = ("text-embedding-3-large", "text-embedding-3-small")
CASES_PATH = Path(__file__).with_name("eval_queries.json")


def load_cases(index):
    cases = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    for case in cases:
        for source_id in case["expected"]:
            if index.record(source_id) is None:
                raise ValueError(f"평가용 출처를 찾을 수 없습니다 ({source_id})")
    return cases


def indexed_documents(index):
    rows = index.db.execute(
        "SELECT chunks.id, sources.title, chunks.section, sources.locator, chunks.text "
        "FROM chunks JOIN sources ON sources.id=chunks.source_id "
        "WHERE chunks.vector IS NOT NULL ORDER BY chunks.id"
    )
    ids, texts = [], []
    for row in rows:
        ids.append(row["id"])
        label = " ".join(filter(None, (row["title"], row["section"], row["locator"])))
        texts.append(f"{label}\n{row['text']}")
    return np.array(ids), texts


def measure(index, cases, ids, matrix, questions):
    details = []
    for case, query_vector in zip(cases, questions, strict=True):
        results = index.search(
            case["question"], provider=case.get("provider"), limit=10,
            semantic_query=SemanticQuery(ids, matrix, query_vector),
        )
        first_ranks = {}
        for rank, result in enumerate(results, 1):
            first_ranks.setdefault(result["source_id"], rank)
        expected_ranks = {source: first_ranks.get(source) for source in case["expected"]}
        found = [rank for rank in expected_ranks.values() if rank is not None]
        details.append({
            "question": case["question"],
            "expected_ranks": expected_ranks,
            "hit_at_5": any(rank <= 5 for rank in found),
            "recall_at_5": sum(rank <= 5 for rank in found) / len(expected_ranks),
            "recall_at_10": len(found) / len(expected_ranks),
            "reciprocal_rank_at_10": 1 / min(found) if found else 0,
            "results": [
                {key: result[key] for key in ("source_id", "title", "section", "locator", "url")}
                for result in results
            ],
        })
    summary = {
        key: round(mean(row[key] for row in details), 4)
        for key in ("hit_at_5", "recall_at_5", "recall_at_10", "reciprocal_rank_at_10")
    }
    return {"metrics": summary, "queries": details}


def embed_openai(client, model, texts, *, label, batch_size=48):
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
        print(f"{label} {len(vectors)}/{len(texts)}", flush=True)
    matrix = np.asarray(vectors, dtype=np.float32)
    if matrix.ndim != 2 or not np.isfinite(matrix).all():
        raise ValueError("OpenAI API가 유효한 임베딩 배열을 반환하지 않았습니다.")
    return matrix, {"seconds": round(perf_counter() - started, 2), "tokens": tokens}


def compare(index, cases, client=None, model=OPENAI_MODELS[0]):
    questions = [case["question"] for case in cases]
    ids, local_docs = index.vectors
    if index.model_name != MODEL or not len(ids):
        raise ValueError("비교하려면 현재 로컬 E5 인덱스가 필요합니다.")
    started = perf_counter()
    local_queries = np.stack(list(index.model.embed([f"query: {question}" for question in questions])))
    local_seconds = round(perf_counter() - started, 2)
    result = {
        "index": index.stats(),
        "question_count": len(questions),
        "local": {
            "model": index.model_name,
            "question_embedding_seconds": local_seconds,
            **measure(index, cases, ids, local_docs, local_queries),
        },
    }
    if client is not None:
        remote_ids, texts = indexed_documents(index)
        if not np.array_equal(ids, remote_ids):
            raise ValueError("두 모델이 비교할 문단 ID가 일치하지 않습니다.")
        remote_docs, doc_usage = embed_openai(client, model, texts, label="OpenAI 문단 임베딩")
        remote_queries, query_usage = embed_openai(client, model, questions, label="OpenAI 질문 임베딩")
        result["openai"] = {
            "model": model,
            "document_embedding": doc_usage,
            "question_embedding": query_usage,
            **measure(index, cases, remote_ids, remote_docs, remote_queries),
        }
    return result


def save_report(data_dir, name, report):
    target = data_dir / name
    file = tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=data_dir, prefix="embedding-eval-", delete=False,
    )
    staged = Path(file.name)
    try:
        with file:
            json.dump(report, file, ensure_ascii=False, indent=2)
            file.write("\n")
        os.replace(staged, target)
    finally:
        staged.unlink(missing_ok=True)
    return target


def prompt_key():
    if not sys.stdin.isatty():
        raise ValueError("키를 입력하려면 일반 터미널에서 실행해 주세요.")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            key = getpass.getpass("OpenAI API 키 (화면에 표시되지 않음): ").strip()
        except getpass.GetPassWarning:
            raise ValueError("숨김 입력을 지원하는 터미널에서 실행해 주세요.") from None
    if not key:
        raise ValueError("API 키가 입력되지 않았습니다.")
    return key


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--model", choices=OPENAI_MODELS, default=OPENAI_MODELS[0])
    parser.add_argument("--baseline-only", action="store_true")
    args = parser.parse_args()
    try:
        with SearchIndex(args.data_dir) as index:
            cases = load_cases(index)
            if args.baseline_only:
                report = compare(index, cases)
                name = "embedding-baseline.json"
            else:
                from openai import APIConnectionError, APIStatusError, OpenAI

                print(
                    f"{index.stats()['semantic_chunks']:,}개 검색 문단과 {len(cases)}개 평가 질문을 "
                    f"OpenAI의 {args.model}로 임베딩합니다.", flush=True,
                )
                with OpenAI(
                    api_key=prompt_key(), base_url="https://api.openai.com/v1", timeout=60, max_retries=2,
                ) as client:
                    try:
                        report = compare(index, cases, client=client, model=args.model)
                    except APIStatusError as error:
                        raise ValueError(f"OpenAI API 요청 실패 (HTTP {error.status_code})") from None
                    except APIConnectionError:
                        raise ValueError("OpenAI API에 연결할 수 없습니다.") from None
                name = "embedding-comparison.json"
        path = save_report(args.data_dir, name, report)
        for variant in ("local", "openai"):
            if variant in report:
                print(report[variant]["model"], json.dumps(report[variant]["metrics"], ensure_ascii=False))
        print(f"비교 결과: {path}", flush=True)
        return 0
    except (ValueError, EOFError, KeyboardInterrupt) as error:
        print(error if str(error) else "비교를 취소했습니다.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
