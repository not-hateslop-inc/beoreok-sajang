# 임베딩 모델 비교 작업 기록

2026-11-27 · 버럭사장 RAG

로컬 시연에서 사용할 검색 모델을 고르기 위해 `multilingual-e5-small`, OpenAI `text-embedding-3-large`, `KURE-v3`를 비교했다.

## 자료와 평가 기준

- 수집 사본의 출처는 Notion 페이지 154개, Google Docs 1개, GitHub 파일 241개, Google Sheets 행 299개, 일정 67개다. 검색 단위 2,099개 중 문서 문단 1,570개를 임베딩했다. 코드·시트 행·일정은 키워드와 식별자 검색에 포함했다.
- 세 모델 모두 같은 문단을 사용했다. SQLite FTS5 키워드 검색, 벡터 검색 결과 합산, 식별자 가점, 문서당 결과 두 개 제한을 동일하게 적용했다.
- [출처 평가 질문 16개](eval_queries.json)는 문서 ID를 기준으로 채점했다. Hit@5는 상위 5개에 정답 출처가 한 건 이상 나온 질문 수다. Recall@5·10은 질문별 정답 출처 회수율의 평균이고, MRR@10은 각 질문의 첫 정답 순위 역수의 평균이다.
- 업무 예시 5개에서는 답에 필요한 문단, 표, 시트 행을 각각 확인했다. 질문에 근거가 둘 이상 필요하면 모두 가져온 경우를 성공으로 셌다. 짧은 문서를 펼쳐서 돌려주는 `source_context`도 평가에 포함했다. 일부 주제는 16개 문항과 겹친다.

## 진행 과정

1. **E5 색인을 기준으로 OpenAI를 비교.** 같은 문단 1,570개와 질문 16개를 `text-embedding-3-large`로 임베딩했다. 비교에는 문단 242,607토큰과 질문 639토큰을 사용했다. 이후 OpenAI의 문서 임베딩을 별도 SQLite 인덱스에 저장했다.
2. **업무 예시에서 검색 실패를 재현.** 채용 홍보 채널 질문은 두 모델 모두 올바른 문서를 찾았지만, 인원수가 담긴 집계표는 통합 순위에서 E5 22위, OpenAI 33위였다. 같은 문서에서 앞선 두 문단이 먼저 선택되면서 표가 결과에서 빠졌다.
3. **짧은 문서의 출처 본문을 함께 반환.** 여러 문단을 가진 문서의 섹션명과 본문이 합계 1,800자 이내면, 그 출처의 첫 결과에 모든 문단을 원문 순서로 포함했다. 채용 표가 E5 3위, OpenAI 5위 결과에 포함됐다. 정산·지급 예정 질문은 시트로 범위를 좁히면 두 모델 모두 해당 행이 2위와 4위에 나왔다. [채용 홍보 채널 기록](https://app.notion.com/p/78fa0048876b83749b7201ab1ed68e0f)
4. **KURE-v3를 Mac에서 실행해 비교.** 공개 가중치의 리비전 `5b0494e801cd5cc21234012df1b83cfdb42b2065`를 내려받았다. Apple M5 Pro의 GPU에서 MPS와 bfloat16으로 문서 1,570개를 2,048차원 벡터로 만들었다. SDPA가 패딩 없는 입력에서 마스크를 생략할 때도 체크포인트의 양방향 설정을 따르도록 적용했고, 모델 카드 예제의 유사도와 배치 여부에 따른 결과 일치를 확인했다. 문서와 질문의 KURE 임베딩은 로컬에서 계산했다. [KURE-v3 모델 카드](https://huggingface.co/nlpai-lab/KURE-v3)

## 비교 결과

| 모델 | Hit@5 | Recall@5 | Recall@10 | MRR@10 |
| --- | ---: | ---: | ---: | ---: |
| E5-small | 11/16 | 56.3% | 75.0% | 0.555 |
| OpenAI 3-large | 13/16 | 65.6% | 68.8% | 0.580 |
| KURE-v3 | 13/16 | 62.5% | 81.3% | 0.657 |

짧은 문서의 본문을 함께 반환한 뒤, 세 모델 모두 업무 예시에서 필요한 근거를 상위 5개 기준 **4/5문항**, 상위 10개 기준 **5/5문항**에서 확보했다. 본문을 함께 반환하기 전에는 E5와 OpenAI 모두 상위 5개 기준 **3/5문항**, 상위 10개 기준 **4/5문항**이었다.

| 업무 예시 | E5-small | KURE-v3 |
| --- | --- | --- |
| 워크숍 사고 원인과 예방법 | 1위 · 1위 | 1위 · 2위 |
| 하반기 채용 채널별 지원자 집계표 | 3위 | 3위 |
| Reranker 실습 속도 피드백과 캐시 위치 | 1위 · 3위 | 2위 · 1위 |
| 다음 반기 예산에 필요한 결산 기록 | 1위 | 1위 |
| EVT-011 정산 요청 행과 지급 예정 행 | 6위 · 9위 | 8위 · 10위 |

KURE-v3는 16문항 출처 평가에서 사내 워크숍 회고를 6위에서 3위로 올렸고, E5에서 상위 10개 밖이던 에이전트 평가 수업 자료를 5위에 올렸다. 워밍업 뒤 질문 한 건을 임베딩하는 데 걸린 시간의 중앙값은 이 Mac에서 E5가 CPU로 2.8ms, KURE-v3가 GPU로 14.7ms였다. 챗봇 답변 생성 시간은 이 평가 범위에 포함하지 않았다.

## 결정과 재현

로컬 시연의 기본 모델은 **KURE-v3**로 선택했다. 예시 5개의 근거 확보율은 동률이었고, 16문항에서 KURE-v3의 상위 10개 출처 재현율이 가장 높았다. 정산·지급 예정 행을 함께 찾는 질문에서는 시트 필터가 유효했다.

기본 인덱스를 다시 빌드한 후 오프라인에서 16문항 지표와 업무 예시 5개의 근거 순위를 재현했다. 새 인덱스의 문단과 출처 정보는 E5 인덱스와 일치했다.

기본 인덱스 빌드와 모델 선택 명령은 [자료 검색 README](README.md)에 있다. 두 로컬 인덱스를 준비한 뒤 아래 명령으로 16문항의 출처 검색 결과를 비교할 수 있다. 질문별 순위와 출처는 로컬 `.rag-data/embedding-comparison.json`과 `.rag-data/kure-v3-comparison.json`에 저장했다.

```sh
HF_HUB_OFFLINE=1 .rag-data/venv/bin/python - <<'PY'
import numpy as np
from rag.compare_embeddings import load_cases, measure
from rag.index import E5_MODEL, KURE_MODEL, SearchIndex

for model in (E5_MODEL, KURE_MODEL):
    with SearchIndex(model=model) as index:
        cases = load_cases(index)
        questions = np.stack([index.embed_query(case["question"]) for case in cases])
        print(model, measure(index, cases, *index.vectors, questions)["metrics"])
PY
```
