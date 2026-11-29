# 주식회사 헤이트슬롭 데이터 소스와 연결 방법

- 확인일 · 2026-11-26 (한국시간)
- 범위 · 제1회 홍철톤 공지와 부서 자료함에서 확인할 수 있는 참가자 제공 자료. Notion DB 행과 운영 문서 개별 링크는 각 원본 자료함에서 찾을 수 있다.
- 버럭사장 기획 기준 · [plan.md](./plan.md)

## 권장 방식

**첫 MVP는 접근이 허용된 세 부서의 참가자 제공 문서 전반을 한 번 수집해 검색 인덱스를 만든다.** 복제한 Notion DB의 페이지·본문·관계와 연결된 Google Docs 및 GitHub 실습 자료를 검색 대상으로 삼는다. 시트와 캘린더는 원래 구조를 유지한 레코드로 조회한다. 워크숍 제안은 이 공통 자료로 검증하는 대표 시연이다.

검색에 쓰는 문단이나 행에는 원본 URL, 탭·섹션·셀·파일 등 근거 위치, 수집일을 붙인다. MVP는 초기 1회 수집으로 운영하고, 다른 자료가 필요해질 때 해당 자료를 직접 추가한다.

RAG는 공통 인덱스에서 현재 제안과 관련된 문단만 골라 모델에 전달한다. `EDU-ID`·`EVT-ID` 또는 Notion 관계로 연결된 자료도 검색에 활용한다. 인덱스는 로컬이나 앱 서버에 둘 수 있고, 각 검색 결과에서 원문으로 돌아갈 수 있도록 위치와 링크를 보관한다.

## 원본 목록과 접근 확인

| 범위 | 원본 | 데이터 및 접근 상태 |
| --- | --- | --- |
| 공통 | [홍철톤 공지·가상 기업 소개](https://app.notion.com/p/1-42375c7c556281e5bed0e853c0abf636) | 노헤슬 CEO 소개와 세 부서의 역할, 미션, 자료 링크. 브라우저에서 열람했다. 사장봇에는 회사와 역할 설명을 설정 자료로 활용한다. |
| 공통 | [사내 Google Calendar](https://calendar.google.com/calendar/embed?src=d8f7f014139209acc9ed34555c676340231dc96aa8491f1c2c62078b8cbe3f18%40group.calendar.google.com&ctz=Asia%2FSeoul) · [공개 ICS](https://calendar.google.com/calendar/ical/d8f7f014139209acc9ed34555c676340231dc96aa8491f1c2c62078b8cbe3f18%40group.calendar.google.com/public/basic.ics) | 교육 및 운영 일정. 브라우저 표시와 토큰 없는 ICS 응답을 확인했다. 확인 당시 ICS에는 종일 일정 67건이 있었고 `EDU-ID`·`EVT-ID`는 발견되지 않았다. |
| 교육·지식관리 | [부서 자료함](https://app.notion.com/p/84d75c7c556282498ed30197762ede99) · [정기 교육 세션 DB](https://app.notion.com/p/40e75c7c556282c195b9016a14acd2af?v=c6375c7c556282cc92c008052e41ed18) · [교육·지식 문서 DB](https://app.notion.com/p/97775c7c55628370a5d101a867072369?v=9e975c7c55628257a92d8895d0380da5) | 강의, 과제, 사전 준비, 커리큘럼, 회의록, 회고와 피드백. 세션에는 `EDU-ID`, 실습 저장소, 이전·다음 버전 관계가 있다. 브라우저에서 DB와 개별 문서를 열람했고, 현재 Notion 커넥터의 부서 페이지 조회는 `404`였다. |
| 교육·지식관리 | [GitHub `not-hateslop-inc`](https://github.com/not-hateslop-inc) · [조직 저장소 API](https://api.github.com/orgs/not-hateslop-inc/repos?per_page=100) | 강의 실습 코드, README, 노트북. 비인증 GitHub REST API에서 공개 `edu-*` 저장소 24개를 확인했다. |
| 재무·회계 | [재무·회계부 문제 상황](https://docs.google.com/document/d/13Hv-Rv2ownQALG-Ghic29ueuAlj4OV8oTm_fFSMbzSY/edit) | 2026년 하반기 결산, 2027년 상반기 예산, 접근 범위와 근거 추적 요구사항. 연결된 Google Docs 도구에서 본문 조회를 확인했다. |
| 재무·회계 | [회계 데이터](https://docs.google.com/spreadsheets/d/1Adfyu2guK1JCacHwyz3zZoWtpF5fx_lFcVGc3zjfkOw/edit) | 2025년 하반기~2026년 하반기 데이터. `예산`, `거래내역`, `정산요청`, `지급예정`, `권한기준` 5개 탭을 Sheets 메타데이터에서 확인했다. |
| 운영·기획 | [부서 자료함 사본](https://app.notion.com/p/26da0048876b82fbb09c01aee32feb01) · [문제 상황과 참가자 미션 사본](https://app.notion.com/p/caaa0048876b83a7a338812844d07de7) · [전체 자료 목록 사본](https://app.notion.com/p/85fa0048876b82d59b83816f3cce9bd6) · [외부 원본](https://app.notion.com/p/1-bf7e2be5abd18381afcf8125f0ab5547) | 복제한 홍철톤 공지에서 내 워크스페이스의 부서 자료함 사본으로 연결된다. 자료함 사본 본문을 현재 Notion 연결에서 읽었다. |
| 운영·기획 | [운영 행사·업무 DB 사본](https://app.notion.com/p/fa2a0048876b82a6888e01d1975269b9) · [운영 문서 DB 사본](https://app.notion.com/p/399a0048876b832ab3788121423049a3) | 사본에서 행사·업무 9건과 운영 문서 36건을 조회했다. `EVT-ID`로 행사를, `OPS-`로 시작하는 문서 ID로 기획서·당일 기록·회고·규정을 찾는다. |
| 운영·기획 | [공지의 채용 파일](https://docs.google.com/spreadsheets/d/1SvY1T8lI2o0y9kKcX9pIl3CHLfHVvpg9/edit) · [채용 데이터 안내와 첨부 CSV](https://app.notion.com/p/a3ae2be5abd183d4a05c81b7a1c1af68) · [부서 안내의 Google Sheets 링크](https://docs.google.com/spreadsheets/d/1RQ9ZOT4qFbq2kKrKOjp3JUi15210zQviRaOg8JZXcp4/edit) | 공지 파일은 브라우저에서 `채용 현황`과 `지원자 기록` 탭을 확인했다. Sheets API는 이 파일을 Office 형식으로 판별했다. 부서 안내의 별도 Sheets 링크는 현재 연결 계정으로 `403`이다. 첨부 `hateslop_recruitment_60.csv`는 안내 기준으로 지원자 60행·17개 컬럼이다. 세 경로의 데이터가 일치하는지 검증한 뒤 하나를 기준으로 선택한다. |

공지에 삽입된 [노헤슬](https://drive.google.com/file/d/19D4BD9izWA0_92MNt2_OtmyuCxiq0o2j/preview), [김헤슬](https://drive.google.com/file/d/1dqiekdHgALbhPSc5oIVd9VB0keY2XyUF/preview), [이헤슬](https://drive.google.com/file/d/1jXs5fQ-BMsKFfMG7w_BpGRN_U-n1PZhx/preview), [박헤슬](https://drive.google.com/file/d/1nja7gr_boPy10G_pNpne81JqaU-8DIY-/preview) 이미지는 캐릭터 자료다. 업무 판단용 검색에는 위 표의 문서, 시트, 일정, 저장소를 사용한다.

## 소스별 연결 방법

### Notion 페이지와 자료 DB

**복제본 확인 · 2026-11-26.** 현재 연결로 [복제한 홍철톤 페이지](https://app.notion.com/p/ajy720/1-8aaa0048876b83a68cc081aef1f55018)와 하위의 교육·지식관리부 및 운영·기획부 사본을 읽었다. 사장봇에서 사용할 별도 API 자격 증명은 아직 검증하지 않았다.

- **교육·지식관리부** · [정기 교육 세션 DB 사본](https://app.notion.com/p/80aa0048876b82eca2128159211fd455)과 [교육·지식 문서 DB 사본](https://app.notion.com/p/749a0048876b83d09bf4814ee9c55b59)의 행을 조회했다. 교육 문서의 `관련 세션`이 가리키는 사본 페이지의 본문까지 확인했다.
- **운영·기획부** · 운영 행사·업무 DB에서 9건, 운영 문서 DB에서 36건을 조회했다. `OPS-022`·`OPS-023`·`OPS-024`의 `관련 행사`가 모두 복제된 `EVT-011`을 가리킨다. 행사와 회고의 본문을 확인했다. [EVT-011 사내 워크숍 사본](https://app.notion.com/p/d46a0048876b823fb4bc8128360fb8a3) · [OPS-024 회고 사본](https://app.notion.com/p/eb3a0048876b836cbba5013bc9ac147e)
- **채용 자료** · 사본 페이지에서 첨부 CSV가 있는 파일 블록을 확인했다. [채용 관리 데이터와 사용 안내 사본](https://app.notion.com/p/f6ba0048876b83418e8c01a754b69010)

1. **워크스페이스 복제.** 복제가 허용된 페이지와 관계로 연결된 DB를 함께 복제한다. 교육 세션과 교육·지식 문서, 운영 행사와 운영 문서는 각각 관계 필드가 사본 DB의 실제 행을 가리키는지 확인한다. 원본 링크와 사본 ID를 함께 기록한다. Markdown·CSV 내보내기는 로컬 열람과 검색에 활용한다. [Notion 관계와 롤업](https://www.notion.com/help/relations-and-rollups) · [Notion 내보내기](https://www.notion.com/help/export-your-content)
2. **API 인증.** 내 워크스페이스의 사본에는 발급 정책이 허용하는 PAT나, 사본 DB에 공유한 읽기 전용 내부 연결을 사용한다. 원본을 API로 직접 읽으려면 원본 워크스페이스의 권한이 필요하다. 게스트와 제한 멤버는 PAT를 발급할 수 없다. [Notion PAT](https://developers.notion.com/guides/connections-and-tokens/personal-access-tokens) · [내부 연결 설정](https://developers.notion.com/guides/authorization/overview)
3. **DB와 본문 조회.** 접근할 DB의 `data_sources[].id`를 확인하고 `POST /v1/data_sources/{data_source_id}/query`로 행과 속성을 읽는다. 각 행의 본문과 하위 블록은 `GET /v1/blocks/{block_id}/children`으로 읽는다. URL의 `v=` 값은 화면의 뷰 ID다. 기존 커넥터에서 원본을 조회했을 때 `404`가 나왔다. 사본에 연결한 뒤 DB 행과 본문, 관계 대상 행을 각각 확인한다. [DB 객체](https://developers.notion.com/reference/database) · [데이터 소스 쿼리](https://developers.notion.com/reference/query-a-data-source) · [하위 블록 읽기](https://developers.notion.com/reference/get-block-children)
4. **인용.** 페이지 URL, 블록 ID, 섹션, 작성일·수정일, 문서에 명시된 적용 범위나 개정 관계를 보관한다. 기존 회고와 이후 정해진 정책을 각각 인용한다.

### Google Docs·Sheets·Drive 파일

1. **Google Docs.** 사람은 공유된 원본 문서를 열어 탭·제목·표·링크를 확인한다. 챗봇용 사본이 필요하면 `documents.get(includeTabsContent=true)`로 문서를 한 번 읽고 하위 탭, 제목과 문단 순서, 표의 행·열, 링크를 보존한다. DOCX는 로컬 열람용으로 함께 보관할 수 있다. [Docs 전체 탭 조회](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get) · [Drive 내보내기](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
2. **네이티브 Sheets.** 회계 원본에서 전체 탭을 그대로 확인한다. 로컬 열람용은 통합문서 전체 XLSX를 저장한다. 셀 구조가 필요한 API 수집에서는 `spreadsheets.get`으로 탭 ID, 셀 위치, 수식과 값 정보를 가져온다. 범위 값만 필요할 때는 `spreadsheets.values.batchGet`을 사용한다. [Sheets 구조·셀 조회](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get) · [범위 일괄 조회](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet)
3. **Office 파일과 첨부 CSV.** 공지의 채용 Excel은 내려받기가 허용되면 Drive `files.get?alt=media` 또는 화면의 다운로드로 원본 XLSX를 읽는다. Notion에 첨부된 채용 CSV는 데이터 안내 페이지를 출처로 남긴다. 채용 분석을 추가할 때 `지원자 ID`를 문자열로 보존하고, 파일 간 중복은 ID로 확인한다. 첨부 CSV만으로 시작하면 추가 Sheets 권한에 대한 의존을 줄일 수 있다. [Drive 파일 다운로드](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
4. **권한과 값.** 자동 연결에는 원본 열람 권한이 있는 Google 계정과 필요한 읽기 전용 OAuth 범위를 사용한다. 회계의 빈 셀, 통화, 지급 상태를 원본 의미대로 유지한다. 거래내역과 정산·지급예정에 같은 건이 나타날 수 있으므로 관계와 상태를 확인한 뒤 집계한다.

### GitHub

1. `GET /orgs/not-hateslop-inc/repos`로 공개 저장소를 열거한다. MVP에서는 세션의 실습 저장소 링크에서 시작해, 관련 `README.md`와 실습 지시문을 가져온다. REST Contents API로 파일을 읽거나 Git으로 가져온 뒤 사용할 커밋을 기록한다. 참가팀 제출 저장소와 교육 원본을 구분하려면 교육 DB 링크와 `edu-*` 이름을 사용한다. [조직 저장소 목록 API](https://docs.github.com/en/rest/repos/repos#list-organization-repositories) · [파일 내용 API](https://docs.github.com/en/rest/repos/contents#get-repository-content)
2. README에 있는 `EDU-ID`와 Notion의 `실습 저장소` 링크로 세션에 연결한다. 인용할 때 `저장소 + 커밋 SHA + 파일 경로`를 보존하면 원본 파일의 특정 버전으로 연결할 수 있다. 추후 접근이 제한된 저장소를 포함할 때는 해당 저장소에 읽기 권한이 부여된 연결을 사용한다.

### Google Calendar

1. **로컬 사본.** 표의 공개 ICS URL을 읽기 전용으로 수집한다. `UID`, 제목, 시작·종료, 종일 여부를 보존한다. 종일 일정은 날짜로 처리하고, 시각이 있는 일정은 시간대를 함께 보존한다.
2. **상세 구조 조회.** 공개 캘린더 화면에서 일정을 보고, 권한이 있는 계정으로 `events.list`를 호출할 수 있으면 이벤트 ID, 상태, 반복 규칙, 시간대, 원본 이벤트 링크를 함께 보관한다. 앱의 Calendar API 접근은 공개 피드 성공과 별도로 확인한다. [일정 조회 API](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) · [이벤트 필드](https://developers.google.com/workspace/calendar/api/v3/reference/events)
3. **문서 연결.** 데이터에 `EDU-ID`나 `EVT-ID`가 있으면 그대로 연결한다. 공개 ICS처럼 ID가 없으면 제목과 날짜가 모두 일치하는 후보를 확인한 뒤 연결한다. 제목·날짜가 겹치거나 피드에 행사 시각이 없으면 근거를 더 찾을 때까지 미확인으로 남긴다.

## 원본 구조를 보존하는 로컬 저장 방식

원본 파일과 계층은 `raw/`에, 검색에 맞게 변환한 문단·행은 `records/`에, 둘을 연결하는 수집 기록은 `manifest.json`에 둔다. `records/`는 같은 원본 사본에서 다시 만들 수 있게 한다. 파일명이나 로컬 경로가 바뀌어도 원본 ID로 같은 자료를 찾는다.

```text
snapshot/<수집시각>/
  manifest.json                 # 원본 ID, 버전, 로컬 경로, 수집 범위와 결과
  raw/                          # 내보내기 ZIP, XLSX, DOCX, ICS, API 응답 등
  records/                     # 출처 ID가 붙은 문서·표·일정 검색 레코드
git/<owner>/<repo>/             # 같은 저장소를 한 번 복제하고 커밋으로 버전 고정
```

| 자료 | 보존용 사본 | 챗봇 검색용 레코드 |
| --- | --- | --- |
| **Notion 페이지·자료 DB** | **Markdown & CSV ZIP**을 하위 페이지 포함으로 받아 ZIP 원본과 내부 폴더·첨부 구조를 보존한다. 각 DB의 CSV와 행 페이지 Markdown을 함께 저장한다. API 접근이 되면 DB·데이터 소스 스키마, 행 속성, 관계 ID, 페이지 블록 JSON도 같이 저장한다. 필요한 필터 뷰는 뷰 ID나 설정을 별도로 기록한다. [Notion 내보내기](https://www.notion.com/help/export-your-content) · [DB 구조](https://developers.notion.com/reference/database) | 페이지의 상하 관계와 `page_id`, 문단의 `block_id`, `EDU-ID`·`EVT-ID`·`OPS-ID`를 보존해 제목·섹션별로 나눈다. 같은 DB가 여러 뷰에 나타나면 원본 데이터 소스와 페이지 ID를 기준으로 한 번만 인덱싱한다. ID를 확인할 수 없는 수동 사본은 원본 URL과 함께 확인 상태를 기록한다. |
| **Google Docs** | **DOCX 전체**를 보존한다. API가 가능하면 `documents.get(includeTabsContent=true)` 응답 JSON도 함께 저장해 탭·문단·표·링크 구조를 비교한다. 원본 `documentId`와 확인 가능한 수정 정보를 기록한다. [Drive 내보내기 형식](https://developers.google.com/workspace/drive/api/guides/ref-export-formats) · [Docs 전체 탭 조회](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get) | 문서·탭·섹션별 본문과 표를 추출한다. 제목이 바뀌어도 동일 `documentId`면 같은 문서의 후속 사본으로 연결한다. |
| **네이티브 Google Sheets** | **통합문서 전체 XLSX**를 저장해 탭, 셀 위치, 수식과 서식을 함께 남긴다. API 접근이 되면 탭 ID·이름·순서, 시트 시간대와 필요한 범위의 셀 JSON도 저장한다. Google 전용 기능의 보존 여부는 XLSX 사본을 열어 확인한다. [Drive 내보내기 형식](https://developers.google.com/workspace/drive/api/guides/ref-export-formats) · [Sheets 구조·셀 조회](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get) | `spreadsheetId`·`sheetId`·행 위치와 업무 ID를 함께 저장한다. 셀의 수식, 계산된 값, 표시값을 구분하고 빈 셀과 숫자 `0`을 유지한다. CSV는 탭별 검색용 파생본으로 활용할 수 있다. |
| **채용 XLSX·첨부 CSV·Drive 파일** | 다운로드한 **원래 파일과 확장자**를 유지한다. XLSX와 첨부 CSV처럼 서로 다른 경로의 파일은 원본 ID·URL과 함께 별개로 보존한다. 이미지나 기타 첨부도 원본 파일명과 부모 문서를 같이 기록한다. [Drive 파일 다운로드](https://developers.google.com/workspace/drive/api/guides/manage-downloads) | 채용 자료는 두 사본의 `지원자 ID`와 각 필드를 비교한 후 집계에 쓸 데이터셋 하나를 지정한다. `채용 현황`과 `지원자 기록`은 집계와 상세 기록으로 연결한다. |
| **GitHub** | 저장소별로 **Git 복제본**을 한 번 만들어 디렉터리, README, 코드, 노트북의 상대 경로를 유지한다. 원본 URL과 읽은 커밋 SHA를 기록한다. [Git clone](https://git-scm.com/docs/git-clone) | 해당 커밋에서 README와 필요한 실습 자료를 추출한다. 인용은 `저장소 + 커밋 SHA + 경로`를 사용한다. |
| **공통 캘린더** | 받은 **`.ics` 원본 파일**을 수집 시각과 함께 보관한다. API를 쓰면 응답 JSON과 조회 기간도 남긴다. [Calendar 일정 조회](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) | `캘린더 ID + UID`를 일정 식별자로 사용하고 반복 일정의 예외가 있으면 `RECURRENCE-ID`도 보존한다. 종일 여부와 시간대, 시작·종료 값을 별도로 유지한다. |

### 구조 확인 기준

- **Notion** · 대표 행을 열어 본문과 관계 대상 페이지까지 이동할 수 있는지 확인한다. 같은 페이지가 여러 뷰에 보이면 페이지 ID로 한 번만 인덱싱한다.
- **Google Docs·Sheets** · 문서의 탭·표·링크, 시트의 탭·셀·수식을 원본에서 대조한다. 동일한 지원자 ID가 XLSX와 CSV 양쪽에 있으면 한 데이터셋을 집계 기준으로 고른다.
- **GitHub·Calendar** · 저장소 내부 링크가 가리키는 파일 경로, 일정의 시작·종료·종일 여부를 확인한다. 행사일·반기·정책 적용일과 수집일은 각 필드의 의미대로 저장한다.

## 챗봇에서 자료를 합치는 기준

| 데이터 | 연결 기준과 출처 표시 |
| --- | --- |
| 운영 행사 ↔ 운영 문서 | 운영 DB의 관계와 `EVT-ID`를 먼저 본다. `OPS-022`~`OPS-024`는 `EVT-011` 워크숍의 기획서·운영 기록·회고다. `OPS-035`는 `EVT-015`에 연결된 이후 규정이므로 현재 기획에 참고할 때 그 적용 범위를 함께 표시한다. |
| 교육 세션 ↔ 교육 문서·GitHub | `EDU-ID`, Notion의 관련 세션 속성, 실습 저장소 링크를 사용한다. 개정판 참조는 이전·다음 버전 관계와 날짜를 함께 본다. |
| 운영 행사 ↔ 회계 기록 | 원본의 명시적인 행사·프로젝트 참조를 우선한다. 명시 참조가 없을 때는 행사명·시기·거래 설명으로 후보를 제시하고, 확인 전에는 행사 비용에 포함하지 않는다. |
| 채용 기록 ↔ 운영 문서 | `지원자 ID`로 파일 간 중복을 확인하고 `EVT-ID`와 반기로 운영 계획·공고·회고에 연결한다. |

공통으로 `source_id`, 부서, 제목, 원본 URL, 근거 위치, 수집 시각을 보관한다. 가능한 경우 원본 수정일, 커밋 SHA 또는 사본 해시도 남긴다. 챗봇은 검색한 `source_id`를 반환하고 앱이 원본 링크를 붙인다. 시트 집계는 구조화된 값으로 코드에서 계산하고, 모델에는 답변에 필요한 결과와 근거만 넘긴다.

## MVP 수집 순서

1. **운영.** 내 워크스페이스의 행사·업무 데이터 소스(`214a0048-876b-83db-b42c-072bf754cfc9`)와 운영 문서 데이터 소스(`99aa0048-876b-8330-9d12-87509b06651b`)의 행과 본문을 수집하고 관계를 보존한다. [운영 전체 자료 목록 사본](https://app.notion.com/p/85fa0048876b82d59b83816f3cce9bd6)
2. **교육.** 정기 교육 세션과 교육·지식 문서 DB의 행·본문, 세션에서 연결된 공개 실습 자료를 수집한다. `EDU-ID`와 관계 속성으로 연결한다. [정기 교육 세션 DB 사본](https://app.notion.com/p/80aa0048876b82eca2128159211fd455) · [교육·지식 문서 DB 사본](https://app.notion.com/p/749a0048876b83d09bf4814ee9c55b59)
3. **구조화 자료.** 재무 문제 상황 문서를 본문 검색에 넣고, 회계·채용 시트와 공통 일정은 별도 레코드로 읽는다. 비용은 원본 행과 행사 연결을 확인해 계산한다. [재무 문제 상황](https://docs.google.com/document/d/13Hv-Rv2ownQALG-Ghic29ueuAlj4OV8oTm_fFSMbzSY/edit) · [회계 시트](https://docs.google.com/spreadsheets/d/1Adfyu2guK1JCacHwyz3zZoWtpF5fx_lFcVGc3zjfkOw/edit)
4. **검증.** 공통 인덱스에서 `EVT-011`과 `OPS-022`~`OPS-024`, `OPS-035`를 찾아 워크숍을 검토한다. 별도로 Reranker 실습 재사용 질문에서도 관련 세션과 10월 중간 피드백을 찾는지 확인한다. 두 질문 모두 원문 링크로 돌아갈 수 있어야 한다.

팀 제출 저장소는 공개 예정이므로 코드와 원본 자료 사본의 배포 범위를 구분한다. 원본 재배포 범위가 확인되기 전까지 참가자 자료 사본과 생성된 인덱스는 시연 환경에 둔다. 이 문서는 그 자료를 수집하는 방법과 확인한 접근 상태를 기록한다.
