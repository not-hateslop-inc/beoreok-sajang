# 버럭사장

가상의 사장 노헤슬에게 업무를 보고하고, 회사 자료를 근거로 검토를 받는 웹 채팅이다. 답변마다 사장의 감정이 표시되며, 회사 기록을 인용하면 지적 아래에서 근거 문장과 원문을 열 수 있다.

## 로컬 실행

저장소 루트에서 실행한다. KURE-v3 검색 인덱스는 기존 `.rag-data/`의 파일을 사용한다. Python 환경은 동기화 폴더 밖에 둔다.

```sh
uv venv --allow-existing ~/.cache/beoreok-sajang/chat-venv
uv pip install --python ~/.cache/beoreok-sajang/chat-venv/bin/python -r requirements.txt
~/.cache/beoreok-sajang/chat-venv/bin/python -m streamlit run app.py --server.address 127.0.0.1
```

[브라우저에서 버럭사장 열기](http://127.0.0.1:8501)

- 검색 인덱스가 없으면 [검색 자료 준비와 빌드](rag/README.md#다시-만들기)를 따른다. 첫 문서 검색에서는 KURE-v3 가중치를 불러온다.
- 응답 생성에는 `OPENAI_API_KEY`가 필요하다. 환경변수 또는 `~/.config/beoreok-sajang/.env`의 기존 설정을 사용한다. 생성 모델의 기본값은 `gpt-4.1`이며 `BEOREOK_CHAT_MODEL`로 변경할 수 있다.
- 문서 검색은 로컬에서 실행한다. 검색 질의를 만들 때는 최근 대화, 답변을 만들 때는 최근 대화와 검색된 근거 문단을 OpenAI API에 전달한다.

## 대화 예시

1. “다음 주에 AI 워크숍 해보면 어때요?”라고 보고한다.
2. “20명이 참가하고, 최소 Agent Loop 실습을 하려고요.”라고 보완한다.
3. 두 답변의 감정과 `근거 보기`를 확인한다. 대화 맥락은 현재 브라우저 세션에서 이어진다.

`rag.chat.BossChat.respond()`는 `ChatTurn`을 반환한다. `answer.emotion`은 아래의 고정 코드 중 하나다.

| 코드 | 화면 표시 |
| --- | --- |
| `neutral` | 차분함 |
| `skeptical` | 의심 |
| `concerned` | 우려 |
| `angry` | 화남 |
| `pleased` | 만족 |
