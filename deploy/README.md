# GPU 컨테이너 배포

Docker 컨테이너 하나에서 FastAPI·정적 파일·KURE-v3·SQLite를 실행한다.
앱 포트는 호스트 loopback에만 공개하고 호스트 Nginx가 HTTPS 요청을 전달한다.
프록시 헤더는 이 로컬 진입점과 프로젝트 전용 Docker 네트워크를 신뢰한다.
인증 없이 공개하며 모든 방문자가 대화를 공유하고 수정·삭제할 수 있다.

## 서버 전용 설정

`runtime.env.example`을 서버의 `ops/runtime.env`로 복사하고 실제 값을 채운다.
서버 IP·도메인·계정 UID/GID·설치 경로는 이 파일에서만 관리한다.
SSH 호스트와 계정은 개인 SSH 설정에서 관리한다. 실제 설정 파일은 Git에서 제외된다.

| 변수 | 용도 |
| --- | --- |
| `BEOREOK_HOME` | 서버의 절대 설치 경로 |
| `BEOREOK_RELEASE` | 배포할 전체 커밋 SHA |
| `BEOREOK_DOMAIN` | 공개 서비스 도메인(프로토콜·경로 제외) |
| `BEOREOK_SERVER_IPV4` | DNS 확인에 사용할 서버 IPv4 |
| `BEOREOK_UID`, `BEOREOK_GID` | 영구 디렉터리를 소유한 서버 계정의 UID/GID |
| `BEOREOK_PORT` | 호스트 loopback 포트, 기본 8780 |
| `BEOREOK_GPU_ID` | 사용할 GPU 번호, 기본 0 |
| `BEOREOK_MEMORY_LIMIT`, `BEOREOK_CPUS` | 컨테이너 RAM·CPU 상한, 기본 10g·4 |

별도 `$BEOREOK_HOME/.env`에 `OPENAI_API_KEY`를 설정한다. 두 설정 파일의 권한은
600으로 유지하며 저장소·이미지·PR에 올리지 않는다. `BEOREOK_CHAT_MODEL`로 답변
모델을 변경할 수 있다. API 키는 컨테이너의 환경변수로 전달한다.

## 파일과 실행

설치 경로 아래에 다음 파일을 준비한다.

- `model/`: 고정 리비전의 KURE-v3 모델. 읽기 전용 마운트.
- `rag-data/index-kure-v3.sqlite3`: 기존 문서 인덱스. 읽기 전용 마운트.
- `data/`: 대화 DB. 설정한 UID/GID가 쓰기 가능해야 하며 컨테이너 교체 후에도 보존.
- `releases/<커밋>/`: 해당 커밋의 소스. 비밀 설정과 데이터는 넣지 않는다.
- `ops/runtime.env`: 서버 전용 설정.

설치 경로에서 실행한다. Compose와 관리자 스크립트가 같은 설정 파일을 사용한다.

```sh
set -a
. ops/runtime.env
set +a
docker compose --env-file ops/runtime.env -p beoreok-sajang \
  -f "releases/$BEOREOK_RELEASE/deploy/compose.gpu.yml" config --quiet
docker compose --env-file ops/runtime.env -p beoreok-sajang \
  -f "releases/$BEOREOK_RELEASE/deploy/compose.gpu.yml" up -d --build --wait
curl --fail "http://127.0.0.1:$BEOREOK_PORT/healthz"
```

Docker에 NVIDIA Container Toolkit이 필요하다. 서버 계정의 UID/GID와 볼륨 소유권을
일치시킨다. 지정한 GPU 메모리는 컨테이너 RAM 상한과 별개다.
시작 시 인덱스를 확인하고 모델을 로딩하며 CUDA 접근이나 준비 실패 시 시작에 실패한다.
`/healthz`는 OpenAI API 가용성을 보장하지 않으므로 실제 검색·답변도 확인한다.
인덱스 갱신 시 모델 리비전을 유지하고 원자적으로 교체한 뒤 앱을 재시작한다.

## 도메인·HTTPS (관리자 실행)

DNS에 `BEOREOK_DOMAIN`의 A 레코드를 `BEOREOK_SERVER_IPV4`로 설정한다.
충돌하는 동일 이름의 CNAME·AAAA는 제거하고 기존의 다른 레코드는 유지한다.
80·443 포트가 접근 가능하고 Nginx·Certbot·Nginx용 Certbot 플러그인이 설치돼 있어야 한다.

`install-proxy.sh`와 `nginx-http.conf.template`을 서버 `ops/`에 복사하고 실행한다.

```sh
sudo bash ops/install-proxy.sh ops/runtime.env
```

스크립트는 도메인·IPv4·포트와 DNS를 확인하고, 템플릿에서 해당 서버의 설정을 생성한다.
기존 사이트는 덮어쓰지 않는다. Nginx 검증 실패 시 추가한 설정을 되돌린다.
Certbot 실패 시 HTTP 설정이 남으므로 원인을 해결한 뒤 다음 명령으로 재시도한다.

```sh
sudo certbot --nginx -d "$BEOREOK_DOMAIN" --redirect
sudo nginx -t
systemctl is-active certbot.timer
curl --fail "https://$BEOREOK_DOMAIN/healthz"
```

## 백업과 복구

설정 환경변수를 불러온 설치 경로에서 실행한다. 실행 중인 DB는 SQLite backup API로
일관된 사본을 만들며 결과를 별도 안전한 저장소로 복사해 보관한다.

```sh
docker compose --env-file ops/runtime.env -p beoreok-sajang \
  -f "releases/$BEOREOK_RELEASE/deploy/compose.gpu.yml" exec -T app python -c \
  'import sqlite3,sys; src=sqlite3.connect("/data/conversations.sqlite3"); dst=sqlite3.connect(sys.argv[1]); src.backup(dst); dst.close(); src.close()' \
  "/data/backup-$(date +%Y%m%d-%H%M%S).sqlite3"
```

업데이트 실패 시 `ops/runtime.env`의 `BEOREOK_RELEASE`를 이전 커밋으로 되돌리고
실행 명령을 `--build` 없이 다시 실행한다. 검증 전 이전 이미지와 소스를 삭제하지 않는다.
대화 DB는 유지하며 DB 자체 복원은 앱을 정지한 상태에서만 수행한다.
