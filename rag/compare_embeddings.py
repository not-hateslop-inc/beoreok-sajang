"""Compare local and OpenAI embeddings against the same searchable corpus."""

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from statistics import mean
from time import perf_counter

import numpy as np

from .index import DEFAULT_DATA, E5_MODEL, SearchIndex, SemanticQuery, indexed_documents
from .openai_embeddings import OPENAI_MODELS, embed_openai, openai_client

CASES_PATH = Path(__file__).with_name("eval_queries.json")


def load_cases(index):
    cases = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    for case in cases:
        for source_id in case["expected"]:
            if index.record(source_id) is None:
                raise ValueError(f"평가용 출처를 찾을 수 없습니다 ({source_id})")
    return cases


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


def compare(index, cases, client=None, model=OPENAI_MODELS[0]):
    questions = [case["question"] for case in cases]
    ids, local_docs = index.vectors
    if index.model_name != E5_MODEL or not len(ids):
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--model", choices=OPENAI_MODELS, default=OPENAI_MODELS[0])
    parser.add_argument("--baseline-only", action="store_true")
    args = parser.parse_args()
    try:
        with SearchIndex(args.data_dir, model=E5_MODEL) as index:
            cases = load_cases(index)
            if args.baseline_only:
                report = compare(index, cases)
                name = "embedding-baseline.json"
            else:
                print(
                    f"{index.stats()['semantic_chunks']:,}개 검색 문단과 {len(cases)}개 평가 질문을 "
                    f"OpenAI의 {args.model}로 임베딩합니다.", flush=True,
                )
                with openai_client() as client:
                    report = compare(index, cases, client=client, model=args.model)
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
