# 버럭사장 자료 검색

복제한 Notion 교육·운영 자료, Google Docs, 공개 실습 저장소 파일, 회계·채용 시트, 사내 일정을 한 인덱스에서 검색한다. 결과에는 근거 본문, 부서, 출처 ID, 원문 URL과 섹션 또는 행 위치가 포함된다.

## 검색

이미 인덱스가 있는 이 체크아웃의 저장소 루트에서 실행한다.

```sh
.rag-data/venv/bin/python -m rag.index stats
.rag-data/venv/bin/python -m rag.index search '다음 주에 AI 워크숍을 하면 어떤 위험을 점검해야 할까?'
.rag-data/venv/bin/python -m rag.index search 'Reranker 실습 노트북이 느렸다는 교육 피드백' --provider notion
.rag-data/venv/bin/python -m rag.index search 'EVT-011 워크숍 비용' --provider google_sheets
```

앱에서는 한 실행 흐름에서 `SearchIndex`를 재사용할 수 있다.

```python
from rag.index import SearchIndex

with SearchIndex() as index:
    evidence = index.search("Reranker 실습을 다음 반기에 다시 써도 될까?", limit=6)
    source = index.record(evidence[0]["source_id"]) if evidence else None
```

시트 검색 결과의 `source_id`를 `record`에 전달하면 단순 문자열 외에 셀 값, 수식, 행 위치를 확인할 수 있다. 재무 계산에는 이 구조화된 값을 사용한다.

검색에 걸린 문서가 여러 문단으로 되어 있고 섹션명과 본문이 합계 1,800자 이내라면, 그 문서의 첫 결과에 `source_context`가 포함된다. 이 배열에는 각 문단의 `chunk_id`, `section`, `text`가 원문 순서로 들어 있다. 답변 모델에 근거를 넘길 때는 `source_context`를 함께 전달하고, 인용에는 바깥 결과의 `url`과 근거 문단의 `section`을 사용한다.

## 임베딩 비교

같은 문단과 검색 설정으로 로컬 E5와 OpenAI `text-embedding-3-large`를 비교한다. 평가에는 등록한 질문 16개와 각 질문의 근거 문서 ID를 쓴다. 지표는 상위 5개에 정답 출처가 한 건 이상 들어온 질문 비율, 상위 5·10개에서 찾은 정답 출처의 평균 비율, 첫 정답 순위의 역수 평균이다.

```sh
.rag-data/venv/bin/python -m rag.compare_embeddings --baseline-only
.rag-data/venv/bin/python -m rag.compare_embeddings
```

두 번째 명령은 `OPENAI_API_KEY` 환경변수를 읽는다. 터미널 밖에서 설정할 때는 `~/.config/beoreok-sajang/.env`에 같은 이름으로 저장한다. 환경변수가 있으면 그 값을 우선한다. OpenAI에는 비교 대상 문단과 질문만 보내고, 결과는 `.rag-data/embedding-comparison.json`에 기록한다. 기존 벡터와 SQLite 인덱스를 그대로 사용할 수 있다. [OpenAI 임베딩 API](https://developers.openai.com/api/reference/resources/embeddings/methods/create/)

## 다시 만들기

입력은 `.rag-data/raw/`와 `.rag-data/git/`의 수집 사본이다. 검색 코드는 SQLite FTS5와 로컬 다국어 임베딩을 결합한다. 임베딩은 문서 본문에 적용하며 코드·시트 행·일정은 키워드와 식별자로도 조회할 수 있다. [다국어 E5 모델](https://huggingface.co/intfloat/multilingual-e5-small)

```sh
uv venv .rag-data/venv
uv pip install --python .rag-data/venv/bin/python -r rag/requirements.txt
.rag-data/venv/bin/python -m rag.index build
```

첫 실행은 모델 파일을 내려받는다. 모델이 캐시에 있으면 `HF_HUB_OFFLINE=1`로 로컬에서 검색할 수 있다. 자료 사본, 인덱스, 모델, 가상환경은 `.rag-data/`에 둔다.

### OpenAI 임베딩 인덱스

수집한 자료가 바뀌면 먼저 위의 기본 인덱스를 다시 만든다. OpenAI 빌드는 기본 인덱스의 문단과 출처를 복사하고, 문서 임베딩을 API로 다시 계산해 `.rag-data/index-text-embedding-3-large.sqlite3`에 저장한다. 키 설정은 위 임베딩 비교와 같다.

```sh
.rag-data/venv/bin/python -m rag.index --model text-embedding-3-large build
.rag-data/venv/bin/python -m rag.index --model text-embedding-3-large stats
.rag-data/venv/bin/python -m rag.index --model text-embedding-3-large search '다음 주에 AI 워크숍을 하면 어떤 위험을 점검해야 할까?'
```

`--model`을 생략하면 기본 E5 인덱스를 연다. OpenAI 인덱스에서는 검색 질문도 같은 모델로 임베딩한다. 앱에서는 `SearchIndex(model="text-embedding-3-large")`로 선택한다.
