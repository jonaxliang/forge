<div align="center">
  <img src="../../apps/forge/web/public/brand/forge.svg" alt="Forge 로고" width="92" />
  <h1>Forge</h1>
  <p><strong>Forge에 목표를 맡기고, 돌아와 결과를 검토하세요.</strong></p>
  <p>
    코딩 에이전트와 모델 API를 위한 셀프 호스팅 AI 워크 오케스트레이션 컨트롤 플레인.<br />
    짧은 목표를 검증된 태스크로 분해하고, 10개 이상의 로컬 CLI와 LLM 프로바이더를 병렬 실행하며, 근거와 함께 결과물을 검수할 수 있습니다.
  </p>

  <p>
    <a href="https://github.com/jonaxliang/forge/stargazers"><img src="https://img.shields.io/github/stars/jonaxliang/forge?style=flat-square&logo=github&color=ff7b29" alt="GitHub Stars" /></a>
    <a href="https://github.com/jonaxliang/forge/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/jonaxliang/forge/ci.yml?branch=master&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-3b82f6?style=flat-square" alt="Apache-2.0 License" /></a>
    <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/TypeScript-5.7%2B-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Self--Hosted-SQLite-0f172a?style=flat-square&logo=sqlite&logoColor=white" alt="Self-Hosted SQLite" />
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.fr.md">Français</a> ·
    <strong>한국어</strong> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.de.md">Deutsch</a>
  </p>
</div>

---

<p align="center">
  <img src="../assets/forge-task-mode-en.webp" alt="Forge 태스크 모드: 격리된 Git worktree 검증 결과와 실시간 로컬 CLI 쿼터 표시" width="100%" />
</p>

## 왜 Forge인가요?

여러 터미널 탭에서 코딩 에이전트를 개별 실행하는 방식은 단발성 프롬프트에는 유용하지만, 다단계 요구사항·병렬 태스크·자동 검증 루프·사용량 쿼터·코드 리뷰가 얽히는 순간 빠르게 한계에 부딪힙니다.

**Forge**는 기존 로컬 코딩 CLI와 모델 API 위에 놓이는 **단일 포트 셀프 호스팅 컨트롤 플레인**입니다:

- **목표 → 계획 → 검증된 산출물** — 짧은 요구사항(Requirement)을 작성하면 편집 가능한 분해 결과를 생성하고, 여러 에이전트로 태스크를 실행한 뒤 테스트와 체크 근거에 연결해 최종 산출물을 승인합니다.
- **무한 루프 없는 제한적 자가 복구** — 실패한 검증 명령과 미충족 종료 조건(Exit Criteria)을 명시된 재시도 한도와 예산 내에서 에이전트에 피드백합니다. 실행 완료와 사람의 승인은 엄격히 분리됩니다.
- **Git Worktree 격리 및 안전한 3-way 병합** — 현재 작업 트리를 건드리지 않고 격리된 Git worktree에서 태스크를 실행합니다. Diff를 검토하고 시작 스냅샷 기준으로 안전하게 병합하며, 충돌 시 파일 목록을 명확히 표시하고 승인 시 GitHub PR 생성도 지원합니다.
- **이미 사용 중인 모든 에이전트를 하나로** — **10개 이상의 로컬 Agent CLI**(Claude Code, Codex CLI, Antigravity CLI, Gemini CLI, OpenCode, Cursor Agent 등)와 **10개의 모델 API 프로바이더**를 하나의 워크스페이스에서 통합 관리하며, 실시간 플랜 쿼터, 세션 재개, 멀티모달 이미지 첨부를 지원합니다.

## 주요 기능

### 1. 두 가지 모드, 하나의 워크스페이스
- **태스크 모드 (Task Mode)** — 일상적인 개발에 최적화된 스레드 기반 실행: 메시지당 최대 4장의 이미지 첨부, 읽기 전용 코드베이스 점검, 턴 간 유지되는 우선순위 체크리스트, 스레드 중간 에이전트 전환, 검증된 worktree 패치 원클릭 적용.
- **워크플로우 모드 (Workflow Mode)** — 큰 목표를 위한 구조화된 전달 파이프라인(`Requirement → Decomposition Result → Tasks → Workflow Runs → Node Runs → Artifacts`). **스마트 워크플로우** 자동 계획 또는 재사용 가능한 **사전 정의 템플릿**을 선택하고, 필요 시 **Auto-Loop**로 무인 실행할 수 있습니다.

<p align="center">
  <img src="../assets/forge-control-room-en.webp" alt="Forge 워크플로우 모드 개요 화면: 요구사항 및 연결된 태스크" width="100%" />
</p>

### 2. 선언형 `.wf` DAG 워크플로우
Git으로 버전 관리되는 YAML/JSON으로 순차·병렬(`∥`) 분기, Skill 바인딩, Agent 역할, 타입 지정 산출물, 종료 조건(Exit Criteria), 재시도 지침, 모델/사람 리뷰 게이트를 선언할 수 있습니다. 소프트웨어 변경, 버그 수정, 리서치 & 문서 작성, 창작, 대안 비교, 릴리스 노트를 다루는 **6종의 기본 시스템 템플릿**과 시각적 DAG 프리뷰를 제공합니다.

<p align="center">
  <img src="../assets/forge-workflows-en.webp" alt="Forge 시각적 DAG 워크플로우 프리뷰 (Software change 템플릿)" width="100%" />
</p>

<details>
<summary><strong><code>.wf</code> 워크플로우 정의 예시 보기</strong></summary>

```yaml
name: "Software change"
scope: task
version: "1.1"
inputs:
  - { id: task, type: task, required: true }
skills:
  - { id: planning, ref: "skill:implementation-planning" }
  - { id: coding, ref: "skill:code-change" }
  - { id: verification, ref: "skill:verification" }
  - { id: review, ref: "skill:code-review" }
artifacts:
  - { id: plan, type: markdown, path: plan.md }
  - { id: patch, type: patch, path: diff.patch }
  - { id: verification, type: report, path: verification.md }
  - { id: review, type: markdown, path: review.md }
nodes:
  - id: plan
    type: implementation-plan
    uses: [skill:planning]
    inputs: [task]
    outputs: [{ artifact: plan }]
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Plan names target files, risks, and the narrow verification path.
  - id: implement
    type: code-change
    dependsOn: plan
    uses: [skill:coding]
    inputs: [artifact:plan]
    outputs: [{ artifact: patch }]
    exit:
      maxRetries: 2
      review: model
      criteria:
        - Patch implements the Task without unrelated refactors.
  - id: verify
    type: test-and-typecheck
    dependsOn: implement
    uses: [skill:verification]
    inputs: [artifact:patch]
    outputs: [{ artifact: verification }]
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Verification output lists commands run and any skipped checks.
```

</details>

### 3. Skills, 스케줄 자동화, 스마트 라우팅 및 관측성
- **자동 탐색 Skill 라이브러리** — URL 또는 ZIP으로 Skill을 가져오거나 `.forge/skills`, `.agents/skills`, `.claude/skills`에서 자동 탐색해 `Workspace > Project > Global` 우선순위로 주입합니다.
- **스케줄 자동화 (Automations)** — 주기적인 프로젝트 목표를 중복 실행 방지·누락 병합 기능과 함께 자동 실행하며, 기본 읽기 전용 제안 모드와 선택적 Feishu 알림을 제공합니다.
- **스마트 라우팅 및 비용/품질 분석** — 복구 시도를 포함한 1차 검증 통과율과 검증 통과당 토큰 사용량을 추적해 가장 효율적인 모델 또는 팀을 선택할 수 있습니다.
- **실시간 로컬 CLI 쿼터 모니터링** — 태스크 모드 사이드바에서 Codex CLI와 Antigravity CLI의 잔여 쿼터 윈도우를 바로 확인할 수 있습니다.
- **중단 후 안전한 재개** — 실패한 순차 태스크는 완료된 단계를 다시 실행하지 않고 실패한 단계부터 재개하며, 서버 재시작 후에도 SQLite 영속 상태에서 Auto-Loop를 이어갈 수 있습니다.

## 지원 에이전트 및 모델 프로바이더

| 로컬 Agent CLI (10종 프리셋 + 커스텀) | 모델 API 프로바이더 (10종 기본 지원) |
| --- | --- |
| **Claude Code** (`claude`) — 스트리밍 + 세션 재개 | **OpenAI** |
| **Codex CLI** (`codex`) — 스트리밍 + 세션 재개 + 쿼터 표시 | **Anthropic** |
| **Antigravity CLI** (`agy`) — 스트리밍 + 세션 재개 + 쿼터 표시 | **Google Gemini** |
| **Gemini CLI** (`gemini`) | **DeepSeek** |
| **OpenCode** (`opencode`) | **Mistral** |
| **Cursor Agent** (`cursor`) | **Groq** |
| **DeepSeek Harness** (`dsh`) — 스트리밍 + 세션 재개 | **OpenRouter** |
| **Pi Coding Agent** (`pi`) | **Ollama** (로컬) |
| **TRAE CLI** (`traecli`) | **LM Studio** (로컬) |
| **GitHub Copilot CLI** (`copilot`) + **커스텀 CLI** | **OpenAI 호환 엔드포인트** |

## 빠른 시작

### 사전 요구사항
- **Node.js 22+**
- **pnpm 9+**
- **Git** (macOS/Linux에서 `./forge.sh` 사용 시 `lsof` 필요)

### 60초 만에 로컬 실행

```bash
git clone https://github.com/jonaxliang/forge.git
cd forge
pnpm install
./forge.sh doctor
./forge.sh start
```

브라우저에서 **[http://localhost:8666](http://localhost:8666)** 을 여세요. React 웹 콘솔과 Hono API가 같은 포트에서 실행됩니다(헬스 체크: `http://localhost:8666/api/health`).

다음 단계:
1. **Settings → Model settings**에서 설치된 로컬 Agent CLI를 연결하거나 모델 API 키를 추가합니다.
2. 프로젝트를 생성합니다(기존 Git 저장소 연결 또는 `~/.forge/workspaces/` 아래 기본 폴더 자동 생성).
3. **태스크 모드**에서 대화를 시작하거나 **워크플로우 모드**에서 **요구사항(Requirement)** 을 작성해 보세요.

### 자주 쓰는 `./forge.sh` 명령어

```bash
./forge.sh                     # 대화형 인스턴스 관리 메뉴
./forge.sh status              # 설정된 모든 인스턴스 상태 확인
./forge.sh start main --watch  # 포그라운드 워치 모드 실행
./forge.sh restart main        # 로컬 소스 재빌드 및 재시작
./forge.sh logs main           # 최근 서버 로그 확인
./forge.sh stop main           # 실행 중 태스크가 없을 때 안전하게 중지
```

다중 인스턴스 구성(`main` + `launchd`/`systemd` 관리형 `dev`), 공유 SQLite 워크스페이스 마이그레이션, 진단 로그 내보내기, `forgecli` 사용법은 **[운영 및 인스턴스 관리 가이드](../operations.md)**를 참고하세요.

## 아키텍처

Forge는 React 프론트엔드와 Hono HTTP/SSE 서버를 단일 오리진으로 번들링하고 로컬 SQLite로 상태를 영속화합니다.

```mermaid
flowchart LR
  Web["React Web Console"] --> UI["@forge/ui"]
  Web --> SDK["@forge/sdk"]
  SDK -->|HTTP| Routes["Hono Routes"]
  Routes --> Orchestration["Orchestration Engine"]
  Orchestration --> Core["@forge/core (.wf & DAG)"]
  Orchestration --> DB["@forge/db (Drizzle)"]
  DB --> SQLite[(SQLite)]
  Orchestration --> Execution["Execution Plane"]
  Execution --> CLI["Local Agent CLIs"]
  Execution --> API["Model APIs"]
  Orchestration --> Realtime["Event Stream"]
  Realtime -->|SSE| Web
```

| 경로 | 역할 |
| --- | --- |
| `apps/forge` | 통합 웹 콘솔, Hono API 서버, 오케스트레이션 및 실행 엔진 |
| `apps/forgecli` | 독립형 로컬 Agent 탐색·등록·진단 CLI |
| `packages/core` | `.wf` 파서, DAG 플래너, CLI 프리셋 및 워크플로우 도메인 로직 |
| `packages/db` | SQLite 스키마, 마이그레이션 및 Drizzle 리포지토리 |
| `packages/sdk` | 타입 안전 TypeScript API 클라이언트 |
| `packages/ui` | 공용 React 디자인 시스템 컴포넌트 |
| `docs` | [아키텍처](../../ARCHITECTURE.md) · [운영 가이드](../operations.md) · [효율 벤치마크](../efficiency.md) · [ADR](../adr/README.md) |

## 설정 및 보안

| 환경 변수 | 설명 | 기본값 |
| --- | --- | --- |
| `PORT` | API 및 내장 웹 콘솔 포트 | `8666` |
| `FORGE_HOST` | 서버 리슨 주소 (기본 루프백 전용) | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | 서버 인증 토큰 (비루프백 시 필수) | `~/.forge/auth-token`에 자동 생성 |
| `FORGE_SQLITE_PATH` | SQLite 데이터베이스 파일 경로 | `apps/forge/.forge/forge.sqlite` |
| `FORGE_WORKFLOWS_ROOT` | 전역 `.wf` 워크플로우 템플릿 디렉터리 재정의 | `~/.forge/workflows` |
| `FORGE_WEB_ASSETS_ROOT` | 빌드된 웹 에셋 디렉터리 재정의 | 내장 번들 에셋 |

> **현재 상태 및 보안 경계**: Forge는 신뢰할 수 있는 단일 사용자 셀프 호스팅 환경을 대상으로 활발히 개발 중이며 현재 로컬 SQLite만 지원합니다(클라우드 산출물 스토리지 및 기타 SQL 백엔드는 미구현이며 API/스키마가 변경될 수 있습니다). 비루프백 배포 시 반드시 TLS와 접근 제어를 앞단에 두고 SQLite 파일과 호스트 계정을 보호하세요. 자세한 내용과 보안 취약점 제보는 [SECURITY.md](../../SECURITY.md)를 확인하세요.

## 개발 및 테스트

```bash
pnpm test          # 유닛 및 스크립트 테스트
pnpm typecheck     # 모노레포 전체 TypeScript 타입 검사
pnpm lint          # ESLint 및 모듈 경계 규칙 검사
pnpm build         # Turborepo 전체 빌드
```

Playwright E2E 브라우저 테스트 실행:

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

기여 가이드는 [CONTRIBUTING.md](../../CONTRIBUTING.md)와 [ARCHITECTURE.md](../../ARCHITECTURE.md)를 참고해 주세요.

## Star & 커뮤니티

Forge가 에이전트를 지켜보는 시간을 줄이고 검증된 결과물을 더 빠르게 전달하는 데 도움이 되었다면, 저장소에 **⭐ Star**를 눌러 응원해 주세요! 더 많은 개발자가 프로젝트를 발견하는 데 큰 힘이 됩니다.

이슈 제보, `.wf` 워크플로우 템플릿, Skill 연동, Pull Request 모두 언제든 환영합니다.

## 라이선스

Forge는 [Apache License 2.0](../../LICENSE) 라이선스로 배포되는 오픈소스 소프트웨어입니다.
