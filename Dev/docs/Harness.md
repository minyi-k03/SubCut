# SubCut 하네스 (1인 개발 플레이북)

> SubCut은 기획·구현·리뷰·병합·배포를 **한 사람(본인)** 이 맡고, 팀원 리뷰 대신 **Claude Code와 Antigravity가 서로 교차 검증**합니다. 이 문서는 캡스톤 플레이북(`03-capstone-project.md`)을 1인 기준으로 고친 것이며, 이전 통합본을 대체합니다.
>
> 이 문서는 작업 방식의 참고 기준입니다. 에이전트가 실제로 따르는 규칙은 `AGENTS.md`이고, 둘이 다르면 `AGENTS.md`가 우선합니다. SubCut의 실제 파일 이름과 아직 적용하지 않은 항목은 §0-1에 있습니다.

---

## 0. 한눈에 보기

중장기 프로젝트·캡스톤은 **요구사항 검증, 아키텍처 설계, 테스트, 산출물 문서화**에 집중합니다.

```text
[1~3단계: 데스크톱 앱]   브레인스토밍 → 구체화·실현 가능성 → SPEC.md (+ GLOSSARY.md, ADR)
        ↓ 인계
[하네스 구축 H1~H8]      SPEC 인계 → AGENTS·스킬 → 진단 → 실행 환경 → verify → 규칙·보안 → CI → 실기능 검증
        ↓
[4~8단계: AI 에이전트]   아키텍처·계획 → 기능별 개발(PR) → 리뷰·통합 테스트 → 배포·운영 → 문서화·발표
        ↓
[유지보수]               마일스톤마다 최신성 점검, 분기마다 하네스 덜어내기
```

**프로젝트 문서는 이것만 둡니다.**

| 파일 | 역할 |
| --- | --- |
| `SPEC.md` | 무엇을 만드는가 (맨 위에 기한) |
| `GLOSSARY.md`, `docs/adr/` | 도메인 용어, 주요 결정과 이유 (아이디어 선정 포함) |
| `AGENTS.md`, `CLAUDE.md` | 에이전트 작업 규칙 |
| `README.md` | 설치·실행·`verify`, 사용 에이전트, Skills 표, 테스트 요약, 배포·장애 대응, 회고 지표 |
| `docs/plan.md` | 마일스톤, Task 목록(구현 에이전트, 이슈 번호) |
| `docs/architecture.md` | 시스템 구조와 모듈 경계(Mermaid 구조도·ERD) |
| `api/openapi.yaml` | API 계약 |
| `docs/reviews/` | 위험 "높음" PR의 모델 리뷰 기록만 |

수업에서 기획서·요구사항 명세서·최종 보고서를 따로 제출해야 하면 그때 제출용으로 만듭니다.

**처음 적용할 때:** 전체를 한 번에 만들지 않습니다. 작은 기능 하나로 먼저 돌려 보고, 반복해서 생긴 문제만 규칙·테스트·스킬로 보완합니다.

### 0-1. SubCut에 적용할 때

앱 폴더는 `Dev/`이고, 아래 경로는 모두 `Dev/` 기준입니다(`README.md`만 저장소 루트). 본문의 일반 이름은 이 표로 바꿔 읽습니다(2026-12-29 확인).

| 본문의 이름 | SubCut의 실제 위치 |
| --- | --- |
| `SPEC.md`, `GLOSSARY.md` | `docs/SPEC.md`, `docs/Glossary.md` |
| `docs/plan.md` | `docs/implementation-plan.md`(일정·범위), `docs/tasks.md`(Task `Tnn`과 상태) |
| `verify` | `npm run verify` |
| `frontend/`, `backend/` | `src/web/`, `src/worker/`, 공용 `src/shared/` |
| `database/migrations/` | `migrations/` |
| `.env`, `.env.example` | `.dev.vars`, `.dev.vars.example` |
| `sync_skills.py`, `check_skill_deps.py`, `py.mjs` | 없음. 스킬 파일은 커밋하지 않고 `skills-lock.json`으로 복원(`AGENTS.md` §5) |
| 구현·검증 에이전트 | 구현 Claude Code, 검증 Antigravity(`AGENTS.md` §5) |
| Vercel·Supabase용 스킬 | 쓰지 않음. Cloudflare Workers·D1이므로 `workers-best-practices` 사용(`AGENTS.md` §5) |

**아직 적용하지 않은 항목:** 아래는 이 문서가 권장하지만 저장소에는 없습니다. 적용할 때 `AGENTS.md`도 함께 고칩니다.

- Task별 Issue·PR·squash 병합. 지금은 `docs/tasks.md`와 `docs/progress.md`로 진행 상태를 관리합니다.
- GitHub Actions CI, `gitleaks`, `main` 브랜치 보호, squash 전용 병합 설정
- `.nvmrc`, `guard.py`, `.claude/settings.json`, `docs/reviews/`

---

## 1. 스킬

- **데스크톱 앱(기획):** `brainstorming`, `grill-with-docs`(+ `grilling`, `domain-modeling`), `research`, `to-spec`.
- **개인 전역:** `find-skills` 하나만 (`npx skills add vercel-labs/skills -s find-skills -g -a claude-code`).
- **프로젝트:** 필수 스킬을 먼저 설치하고, 선택·조건부 스킬은 필요할 때만 추가합니다.

| 단계 | 스킬 | 출처 | 구분 |
| --- | --- | --- | --- |
| 4 전 | `setup-matt-pocock-skills` | mattpocock/skills | 필수 (레포당 1회 실행) |
| H2 | `writing-for-agents` | mattpocock/skills | 필수 (하네스 설정 때 `AGENTS.md` 검토, `retro`의 하위 스킬) |
| 4 | Plan 모드 (`/plan`) | Claude Code 내장 (Antigravity는 `/plan`) | 설치 불필요 |
| 5 | `implement`, `tdd`, `codebase-design`, `code-review`, `grilling`, `domain-modeling` | mattpocock/skills | 필수 (하위 스킬 포함) |
| 5·6 | `verification-before-completion` | obra/superpowers | 필수 |
| 6 | `agent-browser` | vercel-labs/agent-browser | 필수 (컴퓨터마다 CLI 설치) |
| 7 | `finishing-a-development-branch` | obra/superpowers | 필수 |
| 8 | `pptx` | anthropics/skills | 필수 |
| 2 | `prototype` | mattpocock/skills | 선택: 위험한 핵심 로직을 미리 시험 (코드 실행 → 에이전트에서) |
| 6 | `diagnosing-bugs` | mattpocock/skills | 선택 |
| 6 | `improve-codebase-architecture` | mattpocock/skills | 선택: 마일스톤 사이, 코드가 쌓인 뒤 |
| 5·6·회고 | `pr`, `retro` | mattpocock/skills | 선택 |
| H5 | `setup-pre-commit` | mattpocock/skills | 조건부: Node |
| 5 | `vercel-react-best-practices` | vercel-labs/agent-skills | 조건부: React·Next.js |
| 5 | `supabase-postgres-best-practices` | supabase/agent-skills | 조건부: Postgres |
| 5 | `design-taste-frontend` | Leonxlnx/taste-skill | 조건부: 랜딩·소개 페이지 (30~45분, Stop hook 포함) |
| 7 | `deploy-to-vercel` | vercel-labs/agent-skills | 조건부: Vercel 배포 |

**선택·조건부 스킬 추가** (프로젝트 루트, `-g` 금지, 설치 전 `SKILL.md` 검토):

```bash
npx skills add mattpocock/skills -s diagnosing-bugs -s prototype -s improve-codebase-architecture -a antigravity --copy -y   # 선택
npx skills add mattpocock/skills -s pr -s retro -a antigravity --copy -y                                                  # 선택
npx skills add mattpocock/skills -s setup-pre-commit -a antigravity --copy -y                                             # Node
npx skills add vercel-labs/agent-skills -s vercel-react-best-practices -s deploy-to-vercel -a antigravity --copy -y
npx skills add supabase/agent-skills -s supabase-postgres-best-practices -a antigravity --copy -y
python scripts/check_skill_deps.py && python scripts/sync_skills.py

# 작업하는 컴퓨터마다 (최초 1회)
npm install -g agent-browser && agent-browser install
```

- 표에 없는 도메인 도구는 Claude Code에서 `/find-skills`로 후보만 받고(설치하지 않음), 본인이 `SKILL.md`와 동봉 파일을 읽은 뒤 설치합니다. 외부로 데이터 전송, `.env`·자격 증명 읽기, 권한 설정 변경, 난독화된 문자열이 있으면 설치하지 않습니다.
- 역할 → 고른 스킬, 원본 저장소, 이유를 `README.md` Skills 표에, 설치 결정은 `docs/adr/`에 남기고 `skills-lock.json`을 커밋합니다.

---

## 2. 디렉터리 구조

```text
project/
├── SPEC.md  GLOSSARY.md  AGENTS.md  CLAUDE.md  README.md
├── .env.example  .gitignore  .nvmrc  .mcp.json
├── frontend/  backend/  database/  tests/    (또는 src/)
├── api/openapi.yaml          # API 계약
├── scripts/
│   ├── verify.*              # 진입점은 OS 무관 명령 하나
│   ├── py.mjs                # Node 스택에서 파이썬 스크립트 실행
│   ├── sync_skills.py
│   └── check_skill_deps.py
├── docs/
│   ├── plan.md               # 마일스톤, Task 목록(이슈 번호)
│   ├── architecture.md       # 구조도, 모듈 경계, ERD (Mermaid)
│   ├── adr/                  # 주요 결정 기록 (아이디어 선정 포함)
│   ├── reviews/              # 위험 "높음" PR의 모델 리뷰만
│   └── agents/               # setup-matt-pocock-skills 설정
├── .agents/
│   ├── rules/                # Antigravity 전용 규칙 (필요할 때만, frontmatter 필수)
│   └── skills/               # Skills 원본
├── .claude/
│   ├── settings.json
│   ├── hooks/guard.py
│   └── skills/               # Skills 사본 (직접 수정 금지)
└── .github/
    ├── dependabot.yml
    └── workflows/ci.yml
```

---

## 3. 하네스 구축 (H1~H8)

워크플로우 1~8단계와 번호가 겹치지 않도록 하네스 구축 단계는 H1~H8로 부릅니다. 이미 있는 파일은 새로 만들지 않고 **확인하고 부족한 부분만** 채웁니다.

| 단계 | 작업 | 완료 기준 |
| --- | --- | --- |
| H1 | `SPEC.md`·`GLOSSARY.md`·ADR 인계 (데스크톱 앱 → 저장소) | 모호한 부분·미확정 사항이 구분됨 |
| H2 | `AGENTS.md` 작성, 스킬 추가, `/setup-matt-pocock-skills`, `/writing-for-agents` 검토 | 본인이 확정한 `AGENTS.md`, 쓰는 에이전트 모두 로딩 확인 |
| H3 | 현재 하네스 진단 | 누락 사항·우선순위 확인 |
| H4 | 실행 환경 안정화 | 새로 clone → README대로 설치 → 같은 `verify` 통과 |
| H5 | 단일 `verify` (Node는 pre-commit 훅) | `verify`가 실패 단계를 정확히 보고 |
| H6 | 규칙 자동화·보안 (브랜치 보호·병합 설정, 권한, MCP) | 고위험 작업이 통제됨 |
| H7 | CI (Evals는 선택) | push·PR마다 같은 `verify`가 실행됨 |
| H8 | 실제 기능으로 검증 | 계획 → 구현 → 검증 → 병합 → 수정 루프가 작동 |

### H1. `SPEC.md` 인계

- `SPEC.md`의 구성과 검수 프롬프트는 부록 B-1에 있습니다.
- 기획 중간 결과는 파일로 남기지 않고 `SPEC.md`·`GLOSSARY.md`·ADR로 옮깁니다. 아이디어 후보 비교와 고른 이유는 ADR 한 건으로 남깁니다.
- 요구사항과 완료 조건은 분리해서 **테스트 가능하게** 씁니다.

### H2. `AGENTS.md` · 스킬

1. 필요한 스킬 추가 → `check_skill_deps.py` → `sync_skills.py` (§1)
2. 아래 `AGENTS.md` 양식에서 `<...>` 자리 채우기 (해당 없으면 줄째 삭제)
3. `/setup-matt-pocock-skills` 실행: **블록은 `AGENTS.md`에**, 이슈 트래커는 **GitHub Issues**(Task 하나 = Issue 하나), 용어집 기본값(루트 `GLOSSARY.md`), ADR `docs/adr/`
4. `CLAUDE.md` 확인 (아래 양식: 첫 줄 `@AGENTS.md`를 코드 블록 없이, 스킬 블록이 들어가지 않음, 샌드박스를 쓰지 않으면 마지막 줄 삭제)
5. `/writing-for-agents`로 `AGENTS.md`·`CLAUDE.md` 검토: 기존 규칙은 유지하고 diff만 받음(커밋하지 않음)
6. 본인이 diff를 "이 줄이 없으면 에이전트가 틀리는가?" 기준으로 확정한 뒤 커밋
7. 로딩 확인: Claude Code `/context all` 실행 후 Memory files 목록, Antigravity Rules 패널. 안 보이면 규칙에 임시 확인 문구를 넣고 새 대화에서 물어본 뒤 바로 지웁니다.

**`AGENTS.md` 양식의 구성:** 1. Project Overview · 2. Source of Truth · 3. Working Procedure · 4. Git and Shared Files · 5. Review and Risk · 6. Skills Usage · 7. Multi-Agent Compatibility · 8. Security · 9. Verification · 10. Completion Report.

- Task 하나 = Issue 하나 = 브랜치 하나 = PR 하나(`Closes #번호`), 진행 메모는 PR 본문, Task 브랜치에서 `docs/plan.md`를 고치지 않음.
- 병합 전 최신 `main`을 merge(rebase·강제 push 금지), PR 병합과 브랜치 삭제는 에이전트가 하지 않음.
- 공통 파일은 본인 승인 후에만 수정, API 계약(`api/openapi.yaml`)을 코드보다 먼저, 위험 "보통" 이상은 구현하지 않은 에이전트가 교차 검증.
- `<...>` 자리: 프로젝트 목적·제약 한 줄, `<VERIFY_COMMAND>`, 레포 고유의 모듈 경계.

아래는 새로 만들 때 쓰는 양식입니다. SubCut에는 이미 `AGENTS.md`가 있으므로 덮어쓰지 않고 빠진 규칙을 비교할 때만 씁니다.

```markdown
# AGENTS.md

## 1. Project Overview
- 목적: <PROJECT_PURPOSE_AND_CONSTRAINTS>
- 기준 문서: 요구사항 `SPEC.md`, 용어 `GLOSSARY.md`, 결정 `docs/adr/`, 구조 `docs/architecture.md`, API 계약 `api/openapi.yaml`, 일정·Task `docs/plan.md`.

## 2. Source of Truth
- 요구사항의 유일한 기준은 `SPEC.md`다. `SPEC.md`와 다른 문서·코드·테스트가 충돌하면 추측하지 말고 멈추고 충돌을 보고한다.
- Task를 지우거나 완료 조건을 바꾸지 않는다. 바꿔야 하면 사용자에게 요청한다.
- 용어는 `GLOSSARY.md`를 따른다. 중요한 결정이 생기면 `docs/adr/` 기록을 제안한다.

## 3. Working Procedure
- 세션 시작: `docs/plan.md`, 지금 Task의 PR 본문, 최근 `git log`를 읽고 `<VERIFY_COMMAND>`를 먼저 실행해 기준 상태를 확인한 뒤 Task 하나만 진행한다.
- 여러 모듈에 걸치거나 설계가 필요한 작업은 구현 전에 계획을 제시하고 승인을 받는다.
- 진행 메모는 지금 Task의 PR 본문에 "한 일 / 마지막 verify 결과 / 다음 할 일"로 적는다.
- Task 브랜치에서는 `docs/plan.md`를 고치지 않는다.

## 4. Git and Shared Files
- Task 하나 = Issue 하나 = 브랜치 하나 = PR 하나. 브랜치는 최신 `main`에서 `feat/<TaskID>-<요약>`(버그는 `fix/<TaskID>-<요약>`)으로 만들고, PR 본문에 `Closes #<이슈 번호>`를 적는다.
- `main`에 직접 커밋·push하지 않는다. 병합 전 `git fetch origin && git merge origin/main`으로 최신 `main`을 반영하고 verify를 다시 실행한다. rebase·강제 push는 하지 않는다.
- PR 병합과 브랜치 삭제는 하지 않는다(사용자가 Squash and merge).
- 공통 파일(`SPEC.md`, `api/openapi.yaml`, `database/migrations/`, 잠금 파일, `.github/`)은 사용자 승인 없이 수정하지 않는다. 수정이 필요하면 멈추고 보고한다.
- 다른 에이전트가 작업 중인 브랜치와 파일은 건드리지 않는다.
- API 형식 변경은 `api/openapi.yaml` → 사용자 승인 → 코드 순서다.
- 모듈 경계: <MODULE_BOUNDARIES>

## 5. Review and Risk
- PR 본문에 변경 위험(낮음·보통·높음)을 적는다. 높음: 인증·결제·개인정보, DB 마이그레이션, 공통 파일, API 계약, 배포 설정.
- 위험 "보통" 이상은 구현하지 않은 에이전트가 1회 교차 검증한다(Claude Code ↔ Antigravity의 Gemini 모델). 자기가 구현한 변경을 스스로 교차 검증하지 않는다.
- 검증하는 에이전트는 코드를 고치지 않고 지적만 보고한다. 수정은 구현한 에이전트가 한다.
- 위험 "높음"이면 구현을 마친 뒤 멈추고 교차 검증을 요청한다. 결과는 `docs/reviews/<PR 번호>.md`에 남긴다.
- 리뷰 지적은 같은 브랜치에 별도 커밋으로 반영한다. 같은 변경을 다시 검토시키지 않는다.

## 6. Skills Usage
- 스킬 원본은 `.agents/skills/`다. `.claude/skills/`는 `scripts/sync_skills.py`가 만드는 사본이므로 직접 수정하지 않는다.
- 새 스킬을 설치하거나 제안하지 않는다.
- 완료를 보고하기 전에 `verification-before-completion`으로 verify를 실제로 실행한다.
- `implement`를 쓸 때는 `code-review` 전에 verify를 통과시키고 먼저 커밋한다. `code-review`는 main 대비 diff를 루트 `SPEC.md` 기준으로 실행한다.

## 7. Multi-Agent Compatibility
- 이 파일이 Antigravity·Claude Code 공통 규칙의 단일 기준이다. `CLAUDE.md`에는 `@AGENTS.md` import와 Claude Code 전용 지침만 둔다.
- `AGENTS.override.md`·`GEMINI.md`를 만들지 않는다.

## 8. Security
- `.env`를 읽거나 수정하지 않는다(`.env.example`만 허용). 비밀값을 코드·문서·커밋에 쓰지 않는다.
- 운영 DB 변경, 운영 배포, 자원 삭제, 외부 유료 서비스·MCP 쓰기 작업은 명시적 승인 없이 하지 않는다.

## 9. Verification
- 검증 명령은 `<VERIFY_COMMAND>` 하나다. 실행하지 않은 검사를 통과로 보고하지 않고, 테스트를 지우거나 무력화하지 않는다.
- 작업 중에는 바꾼 부분의 단일 테스트·린트·typecheck만 실행하고, 커밋·완료 판정은 `<VERIFY_COMMAND>`로 한다.
- 완료 = `SPEC.md` 완료 조건 + verify 실제 통과 + 화면·API 동작 확인 + 변경 위험에 맞는 리뷰.

## 10. Completion Report
작업을 마치면 변경 내용, 실행한 검사와 결과(명령·종료 코드), 공통 파일·API 계약 변경 여부, 남은 위험과 다음 할 일을 보고한다.

<!-- 아래 "## Agent skills" 블록은 /setup-matt-pocock-skills가 추가한다. 지우지 않는다. -->
```

**`CLAUDE.md`:** 새로 만들 때는 아래 양식을 씁니다. 실제 파일에는 코드 블록 표시(```)를 넣지 않고 첫 줄을 `@AGENTS.md`로 둡니다(코드 블록이나 백틱 안의 `@AGENTS.md`는 import되지 않음). `AGENTS.md`에 이미 있는 규칙을 다시 적지 않습니다. 샌드박스를 쓰지 않으면 마지막 줄을 지웁니다.

```markdown
@AGENTS.md

## Claude Code
- `.env`가 들어간 문자열 검색은 셸 `grep`이 아니라 Grep 도구로 한다. guard가 셸에서 `.env` 문자열이 들어간 명령을 막는다.
- 화면·흐름 확인은 `agent-browser` 스킬로 한다. 내장 `/verify`·`/run`은 쓰지 않는다.
- `/code-review`는 프로젝트의 `code-review` 스킬이다. 내장 정확성 리뷰가 필요하면 `/review`를 쓴다.
- 샌드박스가 켜져 있으면 `scripts/sync_skills.py`를 실행하지 말고 사용자에게 실행을 요청한다(샌드박스가 `.claude/skills/` 쓰기를 막음).
```

### H3. 하네스 진단

진단 프롬프트는 부록 B-2에 있습니다. SubCut처럼 이미 진행 중인 저장소는 여기서 시작합니다. 진단 뒤에는 **가장 중요한 문제 하나씩** Task 브랜치에서 고칩니다.

### H4. 재현 가능한 실행 환경

- 런타임 고정(`.nvmrc`, `.python-version`, `engines`), 잠금 파일 커밋
- `README.md`에 설치·실행·`verify`, 사용 에이전트, Skills 표
- `.env.example`(변수 이름만), DB seed·초기화 절차
- Docker·Dev Container는 환경 차이가 반복될 때만 도입하고 ADR에 남깁니다.

### H5. 단일 `verify`

```text
verify
├── lint
├── typecheck
├── unit tests
├── integration tests
├── build
└── harness checks (sync_skills.py --check, check_skill_deps.py)
```

- 진입점은 `npm run verify` 하나로 둡니다. 실패하면 실패 단계와 종료 코드가 드러나야 합니다.
- `SPEC.md` 요구사항이 실제 테스트로 판별되어야 합니다.
- Node 스택은 `setup-pre-commit`으로 pre-commit 훅을 만들고, 훅에서 `verify` 또는 그 일부를 호출합니다. 스킬이 마지막에 커밋까지 하므로 Task 브랜치에서 실행하고, 시크릿 검사는 CI의 `gitleaks` job으로 둡니다.

### H6. 규칙 자동화 · 보안 · MCP

- **규칙 자동화:** 문서에만 적힌 규칙은 위반 영향이 큰 것부터 검사로 옮깁니다. 예: 모듈 경계는 린터, 입력 형식은 스키마 검증, API 계약은 통합 테스트, 비밀값은 시크릿 스캔.
- **권한:** 코드 수정과 테스트 실행은 허용하고, 운영 DB 변경·운영 배포·자원 삭제·유료 서비스 호출은 매번 본인이 승인합니다. 도구마다 권한 설정이 따로이므로 쓰는 에이전트마다 설정합니다.
- **MCP:** 필요한 서버만 연결하고, 비밀값은 환경 변수로 참조하며, DB는 개발용 읽기 전용 계정으로 연결합니다.
- **브랜치 보호**(또는 Rulesets): `main`에 PR 필수, CI 통과 필수, 강제 push 금지. **필수 승인 수는 0으로 둡니다.** GitHub에서는 자기 PR을 승인할 수 없어 1명 이상으로 두면 혼자서는 병합할 수 없습니다. 같은 이유로 `CODEOWNERS` 리뷰 필수도 쓰지 않습니다.
- **병합 설정**(Settings → General → Pull Requests): squash merging만 허용(merge commit·rebase 끔), squash 커밋 메시지 기본값을 "Pull request title and description"으로, "Automatically delete head branches" 켬(§5-3).
- **guard 테스트**: 위험한 명령을 막는 훅을 두면, 막혀야 할 명령과 통과해야 할 명령을 작업하는 컴퓨터마다 한 번씩 실행해 확인합니다.

### H7. CI (Evals는 선택)

- 로컬 `verify`가 안정된 뒤 CI가 같은 명령을 호출합니다. CI 전용 검사 단계는 두지 않습니다(예외: 시크릿 스캔 `gitleaks` job 하나).
- 에이전트 평가(Evals)는 필수가 아닙니다. 에이전트나 모델을 비교할 때만 같은 작업 3~5개로 성공 여부·수정 횟수·시간을 기록합니다.

### H8. 실기능 검증과 피드백 루프

작은 기능 하나를 Task 브랜치에서 구현·리뷰·squash 병합한 뒤, 실패 원인에 맞는 계층을 고칩니다.

| 실패 원인 | 고칠 곳 |
| --- | --- |
| 코드 오류 | 재현 테스트를 먼저 쓰고 코드 수정 |
| 모호한 지침 | `AGENTS.md` (Claude Code 전용이면 `CLAUDE.md`) |
| 반복 절차 누락 | 관련 스킬 |
| 위험한 명령 실행 | 해당 에이전트의 권한 설정 |
| 환경 재현 실패 | 실행 스크립트·환경 설정·README |
| 에이전트끼리 충돌, 계약 불일치 | 브랜치·작업 폴더 분리, API 계약 검사 |

---

## 4. 워크플로우 (8단계)

### 4-0. 시작 전 결정

- **기능 단위로 나눕니다.** 기능 하나를 화면 → API → DB까지 끝낸 뒤 다음으로 넘어갑니다. 동시에 진행하는 Task는 1개가 기본이고, 에이전트를 병렬로 쓸 때도 본인이 검토할 수 있는 2개까지만 둡니다.
- **Task마다 구현 에이전트와 검증 에이전트를 정합니다.** 기본은 구현 Claude Code, 검증 Antigravity(Gemini 모델)이고, Antigravity가 구현하면 Claude Code가 검증합니다(§5-1).
- **전체 기한**은 1단계에서 정해 `SPEC.md` 맨 위에 적습니다. 4단계에서 기한부터 거꾸로 마일스톤·기능 동결일·버퍼를 정해 `docs/plan.md`에 둡니다. 대신해 줄 사람이 없으므로 버퍼를 빼지 않습니다. 기한을 바꾸면 이유를 ADR에 남깁니다.

### 4-1. 단계표

| 단계 (스킬) | 업무 | 담당 모델 · 환경 | 추론 | 교차 검증 | 결과물 |
| --- | --- | --- | --- | --- | --- |
| 1 `brainstorming` | 아이디어 후보 도출·비교 | Gemini T3 · Gemini 앱 | High | — | 대화 결과 (고른 이유는 ADR) |
| 2 `grill-with-docs`, `research`, 선택 `prototype`(에이전트) | 구체화, 실현 가능성 검증 | Gemini T1 · Gemini 앱 (불가 시 Claude T1) | High | — | `GLOSSARY.md`, ADR |
| 3 `to-spec`, `grill-with-docs` | 요구사항 명세, `SPEC.md` 확정 | 초안 Gemini T1 · Gemini 앱 | Medium → High | **1회**: Claude T1 · Claude Code가 `SPEC.md` 검토 | `SPEC.md` |
| — 인계 | `SPEC.md`·`GLOSSARY.md`·ADR 커밋 → 하네스 구축 H1~H8 (§3) | | | | |
| 4 Plan 모드 | 아키텍처 설계, Task 분할·에이전트 배정, 이슈 생성 (§4-3) | Claude T1 · Claude Code (또는 Antigravity `/plan`) | High | 본인 승인 | `docs/architecture.md`, ADR, `api/openapi.yaml`, `docs/plan.md`, GitHub Issues |
| 5 `implement`, `tdd`, `verification-before-completion` | 기능별 개발(화면 → API → DB), Task 브랜치·PR 단위로 작게 병합 | 일반 Claude T2 / 복잡 Claude T1 · Claude Code (단순 작업은 Gemini T3 · Antigravity 가능) | Medium / High / Low | 변경 위험 기준 (§5-1) | 소스 코드, 단위 테스트, PR |
| 6 `code-review`, `agent-browser`, 선택 `improve-codebase-architecture`·`diagnosing-bugs` | 리뷰, 통합·E2E 테스트 | 테스트 Claude T2 · Claude Code / 리뷰 Gemini · Antigravity | Medium | 위험 "보통" 이상 PR마다 **1회**: 구현하지 않은 에이전트 (높음은 T1) | 통합·E2E 테스트, README 테스트 요약, `docs/reviews/`(높음만) |
| 7 `finishing-a-development-branch`, 조건부 `deploy-to-vercel` | 배포·운영 | Claude T2 (장애 시 T1) | Medium / 고위험 High | DB 마이그레이션·인프라 변경은 위험 "높음" → 1회 | CI/CD, README 배포·장애 대응 절 |
| 8 `pptx` | 문서화·발표 | 초안 Gemini T1, 본인 검토 | Medium | — | 최종 `README.md`, 보고서, 발표 자료 |

- Claude Code가 작성한 코드는 Antigravity가, Antigravity가 작성한 코드는 Claude Code가 검증합니다. Antigravity에서 검증할 때는 Gemini 모델을 고릅니다. Claude 모델을 고르면 같은 회사 모델끼리 검토하게 됩니다. 검증은 1회로 끝내고 반영 여부는 본인이 정합니다. 등급(T1~T3)과 모델 이름은 부록 A에 있습니다.
- 5단계 `implement`가 마지막에 `code-review`를 자동으로 돌리므로, 6단계에서는 **PR 전체 diff**를 구현하지 않은 에이전트가 교차 검증합니다(§5-1). `implement` 안의 `code-review`는 자체 점검이며 교차 검증을 대신하지 않습니다.

### 4-2. 스킬 사용 프롬프트

- **`brainstorming`(앱):** "아이디어 후보를 넓게 나열하고 비교까지만 정리해. **설계·구현 계획은 만들지 마.** 마지막에 고른 아이디어와 고르지 않은 후보·이유를 ADR 형식 한 건으로 정리해."
- **`grill-with-docs`(앱):** `brainstorming`과 같은 단계에서 함께 쓰지 않습니다. 앱은 저장소에 쓰지 못하므로 용어집·ADR 결과를 받아 프로젝트로 옮깁니다.
- **`research`(앱):** 기술·API 실현 가능성을 1차 자료로 조사합니다. 앱에서 백그라운드 실행이 안 되면 대화로 진행합니다.
- **`to-spec`(앱):** "이슈 트래커에 게시하지 말고 이 `SPEC.md` 양식대로 마크다운으로만 출력해." 구성(부록 B-1)을 같이 붙여 넣습니다.
- **`SPEC.md` 교차 검증(3단계, 1회):** Gemini로 쓴 초안을 Claude Code(T1)에 주고 부록 B-3의 리뷰 프롬프트로 `SPEC.md`만 검토시킵니다. Claude로 썼다면 Antigravity(Gemini T1)가 검토합니다.
- **`implement`:** 최신 `main`에서 만든 Task 브랜치(예: `feat/T-02-search-api`)에서 시작하고, Task 위치와 커밋 순서를 함께 줍니다.

```text
/implement docs/plan.md의 T-02(이슈 #4)를 구현해. 작업은 지금 브랜치(feat/T-02-...)에서만 해라.
code-review 단계 전에 verify를 실행해 통과시키고, 통과하면 먼저 커밋한 뒤 main 대비로 code-review를 실행해라.
리뷰 지적은 별도 커밋으로 반영해라. 진행 상황과 다음 할 일은 PR 본문에 적어라.
```

- **`code-review`:** "main 대비 diff를 루트 `SPEC.md` 기준으로 검토해. 코드는 고치지 마." Antigravity에서 쓸 때는 표준·spec 두 축이 따로 나오는지 처음 한 번 확인합니다.
- **`improve-codebase-architecture`:** 마일스톤 사이, 코드가 쌓인 뒤에만 씁니다. 후보를 이슈로 등록해 한 번에 하나씩 고칩니다. 보고서는 임시 폴더에 생기므로 저장소 문서를 늘리지 않습니다.
- **`finishing-a-development-branch`:** 2번(push + PR)만 고르고, 테스트는 `verify`로 돌리라고 지시합니다. 1번은 로컬 `main`에 병합하므로 쓰지 않습니다. 병합은 리뷰 뒤 GitHub의 Squash and merge로 하고, 원격 브랜치는 자동 삭제됩니다.

### 4-3. 4단계 작업 분해: Plan 모드

- **들어가기:** `Shift+Tab` 또는 프롬프트 앞에 `/plan`. 계획이 나오면 `Ctrl+G`로 직접 수정 → 본인 승인.

```text
/plan AGENTS.md, SPEC.md, docs/architecture.md, api/openapi.yaml을 먼저 읽고 구현 계획을 세워라.
1. 기능 ID(FR-xxx)별로 화면 → API → DB를 관통하는 작은 Task로 나눠라(수직 분할, 각 Task는 브랜치·PR 하나로 하루~이틀 안에 병합·검증 가능).
2. 각 Task에 ID(T-NN), 제목, 기능 ID, 구현 에이전트, 검증 에이전트, Blocked by, 완료 조건(SPEC.md 기준),
   확인 방법(단위·통합 테스트, verify, 화면·API), 공통 파일 수정 여부, 변경 위험(낮음·보통·높음)을 적어라.
3. 공통 기반 Task를 맨 앞에 두고, 에이전트로 병렬 진행 가능한 Task를 표시하라(동시에 최대 2개).
4. 한 사람이 검토·병합까지 하는 시간을 포함해, 전체 기한에서 거꾸로 계산한 마일스톤·기능 동결일·버퍼를 제안하고 Task를 마일스톤에 배정하라.
5. SPEC.md에 없는 기능을 추가하지 말고, 불명확한 점은 질문하라.
승인 후 docs/plan.md(마일스톤 + Task 목록)를 작성하고, Task마다 GitHub Issue를 하나씩 만들어 이슈 번호를 표에 적어라.
Task마다 별도 파일을 만들지 마라.
```

Task 표 양식은 부록 B-4에 있습니다.

---

## 5. 운영 규칙

### 5-1. 완료 판정과 리뷰

- 완료 = `SPEC.md` 완료 조건 + `verify`(로컬·CI) 통과 + 화면·API 동작 확인 + 변경 위험에 맞는 리뷰.
- 혼자서는 다른 사람의 리뷰를 받을 수 없으므로 Claude Code와 Antigravity가 서로의 결과를 검증합니다. 다른 모델이 "문제없다"고 답한 것은 완료의 증거가 아니며, 증거는 실행 결과입니다.

| 변경 위험 | 예시 | 리뷰 |
| --- | --- | --- |
| 낮음 | 문구·스타일, 기능 내부의 작은 수정 | `verify` + 직접 동작 확인 |
| 보통 | 일반 기능 추가·수정 | `verify` + 구현하지 않은 에이전트가 `code-review` 1회 |
| 높음 | 인증·결제·개인정보, DB 마이그레이션, 공통 파일, API 계약, 배포 설정 | `verify` + 구현하지 않은 에이전트가 T1 모델로 1회 + 본인이 PR diff 확인 |

- **교차 검증 순서:** 구현한 에이전트가 `verify`를 통과시키고 커밋 → 다른 에이전트가 코드를 고치지 않고 지적만 보고 → 구현한 에이전트가 코드로 확인해 맞는 지적만 수정하고 `verify` 재실행 → 본인이 병합. 의견이 갈리면 본인이 정합니다.
- 화면이 바뀌면 검증하는 에이전트가 브라우저에서 동작도 확인합니다.
- 위험 "높음"의 교차 검증만 `docs/reviews/<PR 번호>.md`로 남깁니다(양식은 부록 B-3). 캡스톤 보고서의 "AI 교차 검증 과정" 근거로 그대로 씁니다.

### 5-2. 진행 상태와 PR

- **Task 하나 = GitHub Issue 하나 = 브랜치 하나 = PR 하나.** PR 본문에 `Closes #번호`를 적어 병합 때 이슈가 닫히게 합니다. 상태는 Issue·PR로 판단합니다(열린 PR = 진행, 병합 = 통과).
- **Task 브랜치에서는 `docs/plan.md`를 고치지 않습니다.** 계획이 바뀌면 별도 PR로 고칩니다. 여러 에이전트 브랜치가 같은 파일에서 충돌하는 것을 막기 위해서입니다.
- **작업 중 메모와 인수인계:** Task를 시작할 때 Task 브랜치 → `main` 초안 PR을 열고 본문에 "한 일 / 마지막 `verify` 결과 / 다음 할 일"을 적습니다. 다음 세션이나 다른 에이전트는 `docs/plan.md`, 이 PR 본문, git log로 이어받습니다. squash 커밋 메시지 기본값이 "PR 제목과 본문"이므로 병합 뒤에도 이 내용이 `main` 기록에 남습니다.
- **PR 제목:** `T-02: 검색 화면 → 추천 API`처럼 Task ID로 시작합니다. squash 병합 후 `main`의 커밋 제목이 됩니다.
- **PR 본문:** 변경 내용, 테스트 방법, 실행한 `verify` 결과, 공통 파일·API 계약 변경 여부, 사용한 에이전트와 실제 모델명(`pr` 스킬을 쓰면 형식을 맞춰 줌).

### 5-3. 브랜치·병합·공통 파일

- **Task 하나 = 브랜치 하나:** 최신 `main`에서 `feat/<TaskID>-<요약>`(버그는 `fix/...`)을 만들고(`git switch main && git pull origin main && git switch -c feat/T-02-search-api`), 병합되면 지웁니다. 병합한 브랜치는 다시 쓰지 않습니다. `main`은 PR로만 병합(브랜치 보호)하고, 항상 `verify`를 통과합니다.
- **브랜치는 짧게:** Task는 하루~이틀 안에 병합할 수 있는 크기로 나누고, 길어지면 쪼갭니다. 이틀 넘게 병합하지 않은 브랜치를 두지 않습니다.
- **병합 전:** 최신 `main`을 브랜치에 반영하고(`git fetch origin && git merge origin/main`. rebase는 강제 push가 필요해 guard에 막힘) `verify`를 다시 실행합니다. GitHub PR 화면의 "Update branch" 버튼(merge 방식)을 써도 됩니다.
- **병합 방식은 squash merge:** §5-1의 리뷰와 CI 통과 뒤 본인이 **Squash and merge**로 합칩니다. 에이전트에게 병합을 맡기지 않습니다. Task 하나가 `main`에 커밋 하나로 남습니다. 원격 브랜치는 "Automatically delete head branches"로 자동 삭제됩니다(H6).
- **병합 직후:** 로컬 브랜치를 `git branch -D`로 지우고(squash 병합한 브랜치는 `-d`로 지워지지 않음), 최신 `main`에서 다음 Task 브랜치를 만듭니다.
- **모델 리뷰를 기다리는 동안:** 다음 Task는 `main`에서 새 브랜치로 시작합니다. 리뷰 중인 Task에 의존하는 Task(Blocked by)는 병합 뒤 시작합니다. 리뷰 지적은 같은 브랜치에 커밋을 더해 반영합니다.
- 한 컴퓨터에서 여러 에이전트를 동시에 쓸 때만(Claude Code가 워크트리에서 추적되지 않은 `.claude/skills/`를 메인 체크아웃에서 읽으려면 v2.1.277 이상) Task 브랜치마다 작업 폴더를 나눕니다: `git worktree add -b feat/<TaskID>-<요약> ../<프로젝트>-<TaskID> main`. 병합 뒤 `git worktree remove ../<프로젝트>-<TaskID>`로 폴더를 지웁니다.
- 공통 파일은 한 번에 한 브랜치에서만 고치고, 에이전트는 수정 전에 멈추고 본인 승인을 받습니다. API 변경은 `api/openapi.yaml` → 코드 순서입니다.
- DB 마이그레이션은 동시에 두 브랜치에서 만들지 않습니다(번호 충돌 방지). 잠금 파일 충돌은 재설치로 해결합니다.

### 5-4. 세션

- 독립된 Task를 시작할 때, 다른 에이전트로 넘길 때, 응답 품질이 떨어질 때 새 세션을 엽니다. 압축을 반복하기보다 진행 상태를 남기고 새로 시작합니다. 같은 Task의 후속 수정은 같은 세션에서 합니다.
- 넓은 탐색·조사·로그 분석은 서브에이전트에 맡기고 요약만 가져옵니다.
- 추론 수준은 세션 시작 때 정하고 바꾸지 않습니다. 부족하면 T1으로 바꿉니다.

---

## 6. 하네스 유지보수

| 주기 | 점검 | 방법 |
| --- | --- | --- |
| 마일스톤마다 | 문서 최신성 | 부록 B-5의 최신성 점검 프롬프트 |
| 마일스톤 사이 (선택) | 패턴 이탈·중복·강결합 | `improve-codebase-architecture` → 이슈로 하나씩 |
| 같은 리뷰 지적 2회 반복 | 규칙 자동화 | 린터·테스트로 옮기고 `AGENTS.md`에서 삭제 |
| 분기마다·모델 교체 때 | 하네스 덜어내기 | 안 쓰는 규칙·Skill·MCP·Hook 제거, 결정은 ADR. Claude Code `/doctor prompt-audit` 활용 |
| 마일스톤·프로젝트 회고 (선택) | 개선 후보 | `retro`가 세션을 읽고 후보를 제안, 반영은 본인이 결정 |

---

## 7. 최종 체크리스트

**스킬**
- [ ] 데스크톱 앱에 기획 스킬 등록, 전역에는 `find-skills`만, 개인 설정 `"syncClaudeAiSkills": false`
- [ ] 프로젝트 스킬은 `.agents/skills/`에만, 하위 스킬까지 있음(`check_skill_deps.py` 통과), `sync_skills.py --check` 통과
- [ ] `## Agent skills` 블록이 `AGENTS.md`에만 있음
- [ ] `AGENTS.md`·`CLAUDE.md`를 `/writing-for-agents`로 검토한 뒤 본인이 확정

**하네스**
- [ ] `SPEC.md`가 테스트 가능한 수준이고 유일한 기준, 맨 위에 기한
- [ ] 마일스톤과 Task별 구현 에이전트·검증 에이전트가 `docs/plan.md`에 있고, Task마다 이슈가 있음
- [ ] Task마다 `main`에서 딴 브랜치(`feat/<TaskID>-<요약>`) → PR → Squash and merge → 브랜치 삭제, Task 브랜치에서 `docs/plan.md`를 고치지 않고, 진행 메모는 PR 본문에 있음
- [ ] API 계약 변경이 코드보다 먼저 반영됨
- [ ] `AGENTS.md`는 레포에서 알 수 없는 정보만, `CLAUDE.md`는 import + 전용 지침만(H2 양식)
- [ ] 두 에이전트 모두 규칙·스킬 로딩 확인(Claude Code `/context all` 실행 후 Memory files 목록(안 보이면 확인 문구 테스트))
- [ ] guard 막힘/통과 테스트가 작업하는 모든 컴퓨터에서 통과
- [ ] 단일 `verify`가 모든 OS와 CI에서 동작하고, clone 후 README대로 통과, CI에 `gitleaks` 시크릿 스캔 job이 필수 체크로 있음
- [ ] 완료 판정이 실행 결과 기반, 위험 "보통" 이상은 구현하지 않은 에이전트가 1회 교차 검증
- [ ] 반복 제약은 린터·스키마·테스트로 자동 검사, 브랜치 보호(필수 승인 0)·병합 설정(squash만, squash 커밋 메시지 PR 제목·본문, head 브랜치 자동 삭제 켬) 적용
- [ ] 외부 스킬·MCP는 출처 검토·버전 고정, 비밀값은 설정 파일에 없음
- [ ] 프로젝트 문서가 §0 표의 범위를 넘지 않음

---

## 부록 A. 모델·요금제·추론 설정값 (2026-10-21 기준)

본문과 워크플로우 표는 등급(T1·T2·T3)과 공통 추론 수준만 사용합니다. 모델이나 요금제, 도구의 추론 단계 명칭이 바뀌면 이 부록만 수정합니다. 이전 통합본의 값을 그대로 옮긴 것이므로 쓰기 전에 각 도구의 `/model`에서 확인하고, 실제 사용한 모델명은 PR 본문에 남깁니다.

### A-1. 모델 등급 매핑

| 등급 | 용도 | Gemini (Antigravity) | Claude (Claude Code · Antigravity) |
| --- | --- | --- | --- |
| T1 · 상위 추론 | 설계, 복잡한 버그, 중요 리뷰 | Gemini 4 Argon (High) ※1 | Claude Opus 5.5 (High) |
| T2 · 표준 | 일반 구현, 테스트 작성, 일반 리뷰 | Gemini 3.8 Flash (High) | Claude Sonnet 5.5 (High) |
| T3 · 경량 | 아이디어 초안, 단순·반복 작업 | Gemini 3.8 Flash (Low~Medium) | Claude Haiku 5.5 ※2 |

- ※1 플랜 조건은 A-2 참고.
- ※2 Claude Code 모델 목록(`/model`)에 Haiku 5.5가 없으면 Sonnet 5.5 (`low`)로 대체합니다.
- Gemini T2·T3는 같은 모델(3.8 Flash)을 추론 수준으로 구분합니다.

### A-2. 플랜별 사용 가능 여부

| 모델 / 도구 | 사용 조건 (2026-10-21 기준) |
| --- | --- |
| Gemini 4 Argon | Google AI Pro(유료 구독, 무료 체험 제외)·Ultra·Enterprise에서 사용 가능. Pro는 Gemini 3.8 Flash와 별도인 주간 전용 한도가 적용됨. Free·Google AI Plus·Pro 무료 체험은 불가. Antigravity App·CLI·IDE 확장(VS Code 등)에서 사용 가능하며, 단독 실행형 Antigravity IDE에서는 불가 |
| Gemini 3.8 Flash | 모든 요금제 |
| Claude Code | 유료 Claude 플랜(Pro·Max·Team·Enterprise) 또는 Anthropic API 키 필요 |

**대체 규칙:** Gemini T1을 못 쓰면 Gemini T2를 High로 검증에 씁니다. 한쪽 에이전트의 한도가 끝나 교차 검증을 못 하면 위험 "높음"은 한도가 풀릴 때까지 병합하지 않고, "보통"은 본인이 PR diff와 동작을 직접 확인합니다. 같은 에이전트의 재검토는 교차 검증으로 치지 않습니다.

### A-3. 추론 수준 매핑과 권장값

워크플로우 표의 추론 수준(Low·Medium·High)은 아래 표로 각 도구의 실제 설정값에 대응시킵니다. 도구마다 단계 수와 이름이 다르며, 같은 이름이어도 성능이 1:1로 대응하지는 않습니다.

**① 공통 수준 → 도구별 설정값**

| 공통 수준 | Gemini (Antigravity, 3단계) | Claude Code (`/effort`, 5단계) |
| --- | --- | --- |
| Low | Low | `low` |
| Medium | Medium | `medium` |
| High | High | `high` |
| 예외 상향 | 없음 (High가 최대) | `xhigh` (Opus 5.5만) |
| 기본 사용 안 함 | — | `max` |

- 예외 상향은 High로 2회 이상 실패했거나 아키텍처 결정처럼 판단 비중이 큰 작업에서만 씁니다.
- Claude Sonnet 5.5는 `xhigh`·`max`로 올리지 않습니다. 그 수준이 필요하면 Opus 5.5 `medium`으로 모델을 전환합니다(비용 대비 성능이 더 좋음).

**② 등급별 권장 기본값** (워크플로우 표에 추론 수준이 지정된 단계는 표의 값을 우선합니다)

| 등급 | Gemini | Claude |
| --- | --- | --- |
| T1 | Argon Medium (설계·중요 리뷰는 High) | Opus 5.5 `medium` (설계·대규모 리뷰는 `high`, 필요 시 `xhigh`) |
| T2 | Flash High | Sonnet 5.5 `medium` (여러 파일에 걸친 기능은 `high`) |
| T3 | Flash Low (초안 품질이 부족하면 Medium) | Haiku 5.5 또는 Sonnet 5.5 `low` |

---

## 부록 B. 양식과 프롬프트

### B-1. `SPEC.md` 구성과 검수

구성: 1. Overview · 2. Goals, Non-goals, Mock · 3. User Scenarios · 4. Functional Requirements(ID, 우선순위, 완료 조건, 예외, 확인 방법) · 5. Technology · 6. Data and API Contracts · 7. Non-functional Requirements · 8. Testing and Acceptance · 9. Risks · 10. Open Questions

```text
SPEC.md의 누락과 충돌을 검토하라.
- 확인된 사실과 추정을 분리하고, 확인되지 않은 기술·API 동작을 지어내지 마라.
- 기능마다 ID와 테스트 가능한 완료 조건이 있는지 확인하라.
- 구현할 기능, 구현하지 않을 기능, Mock으로 대체할 부분을 구분하라.
- 미확정 사항은 목록으로 분리하고 임의로 확정하지 마라.
파일을 수정하지 말고 결과만 보고하라.
```

### B-2. 하네스 진단

```text
현재 저장소의 하네스 환경을 진단하라. 파일을 수정하거나 스킬을 설치하지 마라.
조사: 실행 환경 재현, 환경 변수·비밀정보, verify와 실제 실행 결과, SPEC.md 요구사항과 테스트의 연결,
AGENTS.md·CLAUDE.md·스킬의 중복과 로딩, DB 마이그레이션, CI와 브랜치 보호, 위험한 명령·배포·MCP 권한, 진행 상태 기록.
원칙: 실제 파일로 확인하고 사실과 추정을 구분하라. 실행하지 않은 검사를 통과로 보고하지 마라. 운영 자원은 건드리지 마라.
결과: 항목마다 [확인 완료 / 검증 필요 / 미구성 / 불필요 / 판단 불가]와 근거를 적고, 먼저 고칠 것부터 순서대로 제시하라.
```

### B-3. 모델 리뷰

```text
[대상]을 SPEC.md 기준으로 검토하라. 파일은 수정하지 마라.
지적마다 근거(재현 절차, 실패한 테스트·로그, 또는 코드 위치와 구체적 실패 상황)와 심각도(치명·중요·사소)를 적어라.
근거가 없으면 "확인 필요"로 분리하고, 문제가 없으면 없다고 답하라.
```

`docs/reviews/<PR 번호>.md` 양식:

```markdown
# PR <번호> 리뷰
- 구현: (모델명 · 도구)
- 검증: (구현하지 않은 에이전트의 모델명 · 도구)
- 변경 위험: 높음 (이유)

| 지적 사항 | 근거 | 심각도 | 반영 여부 | 반영하지 않은 이유 |
| --- | --- | --- | --- | --- |
```

### B-4. Task 표

```markdown
| ID | Task | 기능 ID | 구현 에이전트 | 검증 에이전트 | Blocked by | 완료 조건 · 확인 방법 | 위험 | 이슈 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-02 | 검색 화면 → 추천 API | FR-001 | Claude Code | Antigravity | T-01 | 검색 결과 표시 · 통합 테스트, 화면 확인 | 보통 | #4 |
```

### B-5. 최신성 점검

```text
AGENTS.md, CLAUDE.md, SPEC.md, docs/, 스킬, MCP 설정을 실제 저장소와 대조하라. 파일은 수정하지 마라.
1. 문서가 가리키는 파일·명령이 실제로 있고 동작하는가
2. 문서와 코드·설정이 다른 곳 (특히 API 계약)
3. 이미 린터·테스트로 강제되어 중복된 규칙
4. 최근 쓰이지 않은 스킬·MCP·Hook
5. Task 상태와 실제 verify 결과가 일치하는가
근거와 우선순위를 함께 보고하라.
```

---

## 출처

- [vercel-labs/skills](https://github.com/vercel-labs/skills) · [mattpocock/skills](https://github.com/mattpocock/skills) · [AI Hero — Skills](https://www.aihero.dev/skills) · [obra/superpowers](https://github.com/obra/superpowers) · [agent-browser](https://agent-browser.dev/installation)
- [Claude Code Docs — Memory](https://code.claude.com/docs/en/memory) · [Permissions](https://code.claude.com/docs/en/permissions) · [Hooks](https://code.claude.com/docs/en/hooks) · [Skills](https://code.claude.com/docs/en/skills)
- [OpenAI — Harness engineering](https://openai.com/index/harness-engineering/)
- [GitHub Docs — GitHub flow](https://docs.github.com/en/get-started/using-github/github-flow) · [Configuring commit squashing for pull requests](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/configuring-commit-squashing-for-pull-requests)
