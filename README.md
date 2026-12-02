# 버럭사장

가상의 사장 노헤슬에게 업무를 보고하고, 회사 자료를 근거로 검토를 받는 웹 채팅이다. 팔짱을 낀 사장은 대기 중에 숨을 쉬고, 답변이 나오면 감정에 맞춰 움직인다. 오른쪽의 기록과 근거 패널에서 보고, 답변, 지적별 근거 문장과 원문을 열 수 있다.

## 로컬 실행

저장소 루트에서 실행한다. KURE-v3 검색 인덱스는 기존 `.rag-data/`의 파일을 사용한다. Python 환경은 동기화 폴더 밖에 둔다.

```sh
uv venv --allow-existing ~/.cache/beoreok-sajang/chat-venv
uv pip install --python ~/.cache/beoreok-sajang/chat-venv/bin/python -r requirements.txt
~/.cache/beoreok-sajang/chat-venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8780
```

[브라우저에서 버럭사장 열기](http://127.0.0.1:8780/)

- 검색 인덱스가 없으면 [검색 자료 준비와 빌드](rag/README.md#다시-만들기)를 따른다. 첫 문서 검색에서는 KURE-v3 가중치를 불러온다.
- 응답 생성에는 `OPENAI_API_KEY`가 필요하다. 환경변수 또는 `~/.config/beoreok-sajang/.env`의 기존 설정을 사용한다. 기본 모델은 `gpt-6.1-terra`이며 `BEOREOK_CHAT_MODEL`로 변경할 수 있다.
- 문서 검색은 로컬에서 실행한다. 검색 질의를 만들 때는 최근 대화, 답변을 만들 때는 최근 대화와 검색된 근거 문단을 OpenAI API에 전달한다.
- 완료된 대화와 인용 자료는 `~/.local/share/beoreok-sajang/conversations.sqlite3`에 저장된다. `BEOREOK_CHAT_DB_PATH`를 지정해 다른 파일을 사용할 수 있다. 같은 로컬 서버에 접속한 브라우저는 대화 목록을 공유한다.

배포 시 `BEOREOK_PUBLIC_URL`에 공개 서비스의 HTTPS 주소를 지정하면 canonical과 공유 이미지의 절대 URL에 반영된다. 미지정 시 접속한 서버 주소를 사용한다.

## 대화 예시

1. “다음 주에 AI 워크숍 해보면 어때요?”라고 보고한다.
2. “20명이 참가하고, 최소 Agent Loop 실습을 하려고요.”라고 보완한다.
3. 말풍선의 `근거 보기`로 오른쪽 패널을 연다. 각 답변의 감정, 지적 사항, 출처를 확인한다.
4. 왼쪽에서 새 대화를 시작하거나 기존 대화를 열어 이어서 보고한다. 활성 대화의 이름과 삭제는 목록에서 관리하고, 효과음은 같은 사이드바의 설정에서 켤 수 있다.

## 감정과 모션 코드

성격, 말투, 세계관과 감정별 대사 예시는 [캐릭터 설정](config/persona.json)에 있다.

`rag.chat.BossChat.respond()`는 `ChatTurn`을 반환한다. 웹 채팅은 답변과 인용을 표시하고, `answer.emotion`을 상반신 모션에 연결한다. 캐릭터 이미지와 메시 데이터는 `web/assets/upper-body/`에 있다.

| 코드 | 화면 표시 | 선택 기준 |
| --- | --- | --- |
| `hearts` | 하트뿅뿅 | 핵심 조건과 실패 대비까지 갖춘 보고를 크게 칭찬 |
| `gentle_smile` | 온화한 미소 | 앞서 지적한 사항을 보완했거나 의미 있는 진전이 있음 |
| `neutral` | 무표정 | 인사, 사실 확인, 평범한 보고 |
| `growl` | 으르렁 | 보고에서 핵심 조건이 처음 빠졌거나 면전에서 처음 욕을 들음 |
| `roar` | 포효 | 자기 제안의 핵심을 모름, 보고가 알아듣기 어려움, 보류 결정을 무시함, 경고받은 위험을 감수하고 당장 실행하려 함 |
