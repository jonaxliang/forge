<div align="center">
  <img src="../../apps/forge/web/public/brand/forge.svg" alt="Forge ロゴ" width="92" />
  <h1>Forge</h1>
  <p><strong>目標を Forge に渡して、あとは結果をレビューするだけ。</strong></p>
  <p>
    コーディングエージェントとモデル API のためのセルフホスト型 AI ワークオーケストレーション制御プレーン。<br />
    短い要件を検証済みタスクへと変換し、10 以上のローカル CLI と LLM プロバイダーを並列実行して、根拠付きで成果物を検収できます。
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
    <strong>日本語</strong> ·
    <a href="./README.fr.md">Français</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.de.md">Deutsch</a>
  </p>
</div>

---

<p align="center">
  <img src="../assets/forge-task-mode-en.webp" alt="Forge タスクモード：独立した Git worktree での検証結果とローカル CLI クォータ表示" width="100%" />
</p>

## なぜ Forge なのか？

複数のターミナルタブでコーディングエージェントを個別に動かす方法は単発のプロンプトには便利ですが、複数ステップの要件、並列タスク、検証と修正のループ、利用クォータの管理、そしてコードレビューが絡むとすぐに破綻します。

**Forge** は既存のローカルコーディング CLI やモデル API の上に配置される、**単一ポート・セルフホスト型の制御プレーン**です：

- **目標 → 計画 → 検証済み成果物** — 短い要件（Requirement）から編集可能な分解計画を作成し、各エージェントでタスクを実行。テスト結果とチェック根拠に紐づけて最終成果物を検収します。
- **暴走しない有界な自己修復** — 失敗した検証コマンドや未達の完了条件（Exit Criteria）を、明示されたリトライ上限と予算の範囲内でエージェントへフィードバック。実行完了と人間による検収は厳密に分離されます。
- **Git Worktree による隔離と安全な 3-way マージ** — 現在の作業ツリーを汚さずに独立した Git worktree でタスクを実行。差分を確認し、開始スナップショット基準で安全にマージ（コンフリクトも明示）、検収時に GitHub PR を作成することも可能です。
- **手元のエージェントをすべて統合** — **10 以上のローカル Agent CLI**（Claude Code、Codex CLI、Antigravity CLI、Gemini CLI、OpenCode、Cursor Agent など）と **10 種類のモデル API プロバイダー**をひとつの画面で一元管理。リアルタイムのプランクォータ表示、セッション再開、マルチモーダル画像添付にも対応します。

## 主な機能

### 1. 2 つのモードを 1 つのワークスペースで
- **タスクモード（Task Mode）** — 日常の開発に最適なスレッド型実行 UI。1 メッセージあたり最大 4 枚の画像添付、読み取り専用でのリポジトリ調査、ターンをまたぐ優先度チェックリスト、スレッド途中でのエージェント切替、検証済み worktree パッチのワンクリック適用に対応します。
- **ワークフローモード（Workflow Mode）** — 規模の大きな目標向けの構造化デリバリー（`Requirement → Decomposition Result → Tasks → Workflow Runs → Node Runs → Artifacts`）。**スマートワークフロー**による自動計画と再利用可能な**定義済みテンプレート**の両方に対応し、必要に応じて **Auto-Loop** で無人実行できます。

<p align="center">
  <img src="../assets/forge-control-room-en.webp" alt="Forge ワークフロー概要画面：要件と紐づくタスク一覧" width="100%" />
</p>

### 2. 宣言的な `.wf` DAG ワークフロー
Git でバージョン管理できる YAML/JSON 形式で、直列・並列（`∥`）分岐、Skill バインディング、Agent ロール、型付き成果物、完了条件、リトライ指示、モデル／人間レビューゲートを記述できます。ソフトウェア変更・バグ修正・調査と執筆・クリエイティブライティング・案の比較・リリースノートを網羅する **6 つの組み込みテンプレート**とビジュアル DAG プレビューを同梱しています。

<p align="center">
  <img src="../assets/forge-workflows-en.webp" alt="Forge ビジュアル DAG ワークフロープレビュー（Software change テンプレート）" width="100%" />
</p>

<details>
<summary><strong><code>.wf</code> ワークフロー定義の例を見る</strong></summary>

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

### 3. Skills・定期オートメーション・スマートルーティング・可観測性
- **Skill の自動検出とライブラリ管理** — URL や ZIP から Skill をインポートできるほか、`.forge/skills`・`.agents/skills`・`.claude/skills` を自動検出し、`Workspace > Project > Global` の優先順で適用します。
- **スケジュール自動化（Automations）** — プロジェクト目標を一定間隔で自動実行。重複実行の防止や取りこぼし実行の集約、安全な読み取り専用提案モード（デフォルト）、Feishu 通知に対応します。
- **スマートルーティングとコスト／品質分析** — 修復試行を含む初回検証通過率と検証済み実行あたりの消費トークンを可視化し、コスト効率の高いモデルやチーム選定を支援します。
- **ローカル CLI クォータのリアルタイム監視** — タスクモードのサイドバーで Codex CLI や Antigravity CLI の残りクォータ枠をひと目で確認できます。
- **中断からの安全な再開** — 失敗した直列タスクは完了済みステップを再実行せず失敗ステップから再開可能。サーバー再起動後も SQLite の永続状態から Auto-Loop を継続できます。

## 対応エージェント・モデルプロバイダー

| ローカル Agent CLI（10 プリセット + カスタム） | モデル API プロバイダー（10 種組み込み） |
| --- | --- |
| **Claude Code** (`claude`) — ストリーミング + セッション再開 | **OpenAI** |
| **Codex CLI** (`codex`) — ストリーミング + セッション再開 + クォータ表示 | **Anthropic** |
| **Antigravity CLI** (`agy`) — ストリーミング + セッション再開 + クォータ表示 | **Google Gemini** |
| **Gemini CLI** (`gemini`) | **DeepSeek** |
| **OpenCode** (`opencode`) | **Mistral** |
| **Cursor Agent** (`cursor`) | **Groq** |
| **DeepSeek Harness** (`dsh`) — ストリーミング + セッション再開 | **OpenRouter** |
| **Pi Coding Agent** (`pi`) | **Ollama**（ローカル） |
| **TRAE CLI** (`traecli`) | **LM Studio**（ローカル） |
| **GitHub Copilot CLI** (`copilot`) + **カスタム CLI** | **OpenAI 互換エンドポイント** |

## クイックスタート

### 動作要件
- **Node.js 22 以上**
- **pnpm 9 以上**
- **Git**（macOS / Linux で `./forge.sh` を使う場合は `lsof`）

### 60 秒でローカル起動

```bash
git clone https://github.com/jonaxliang/forge.git
cd forge
pnpm install
./forge.sh doctor
./forge.sh start
```

ブラウザで **[http://localhost:8666](http://localhost:8666)** を開いてください。React Web コンソールと Hono API は同一ポートで動作します（ヘルスチェック：`http://localhost:8666/api/health`）。

次のステップ：
1. **Settings → Model settings** でインストール済みのローカル Agent CLI またはモデル API キーを設定します。
2. プロジェクトを作成します（既存の Git リポジトリを紐づけるか、`~/.forge/workspaces/` 配下に新規フォルダを自動作成）。
3. **タスクモード**でスレッドを開始するか、**ワークフローモード**で要件（Requirement）を作成します。

### よく使う `./forge.sh` コマンド

```bash
./forge.sh                     # インタラクティブなインスタンス管理メニュー
./forge.sh status              # 全インスタンスの状態を確認
./forge.sh start main --watch  # フォアグラウンドのウォッチモードで起動
./forge.sh restart main        # ローカルソースを再ビルドして再起動
./forge.sh logs main           # 最新のサーバーログを表示
./forge.sh stop main           # アイドル時に安全に停止
```

複数インスタンス構成（`main` + macOS `launchd` / Linux `systemd` 管理の `dev`）、共有 SQLite ワークスペース移行、診断ログ出力、`forgecli` の詳細は **[運用・インスタンス管理ガイド](../operations.md)** をご覧ください。

## アーキテクチャ

Forge は React フロントエンドと Hono HTTP/SSE サーバーを単一オリジンに統合し、ローカル SQLite で永続化します。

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

| パス | 役割 |
| --- | --- |
| `apps/forge` | 統合 Web コンソール、Hono API サーバー、オーケストレーション＆実行基盤 |
| `apps/forgecli` | ローカル Agent の検出・登録・診断用スタンドアロン CLI |
| `packages/core` | `.wf` パーサー、DAG プランナー、CLI プリセット、ワークフロードメインロジック |
| `packages/db` | SQLite スキーマ、マイグレーション、Drizzle リポジトリ |
| `packages/sdk` | 型安全な TypeScript API クライアント |
| `packages/ui` | 共通 React デザインシステムコンポーネント |
| `docs` | [アーキテクチャ](../../ARCHITECTURE.md) · [運用ガイド](../operations.md) · [効率ベンチマーク](../efficiency.md) · [ADR](../adr/README.md) |

## 設定とセキュリティ

| 環境変数 | 説明 | デフォルト |
| --- | --- | --- |
| `PORT` | API およびバンドル済み Web サーバーのポート | `8666` |
| `FORGE_HOST` | リッスンアドレス（既定はループバックのみ） | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | サーバー認証トークン（非ループバック時は必須） | `~/.forge/auth-token` に自動生成 |
| `FORGE_SQLITE_PATH` | SQLite データベースファイルのパス | `apps/forge/.forge/forge.sqlite` |
| `FORGE_WORKFLOWS_ROOT` | グローバル `.wf` テンプレート保存先の上書き | `~/.forge/workflows` |
| `FORGE_WEB_ASSETS_ROOT` | ビルド済み Web アセットディレクトリの上書き | バンドル済みアセット |

> **現在のステータスとセキュリティ境界**：Forge は信頼されたシングルユーザー環境向けのセルフホスト型プラットフォームとして活発に開発中であり、現在はローカル SQLite のみをサポートしています（クラウド成果物ストレージや他 SQL バックエンドは未実装で、API やスキーマは今後変更される可能性があります）。非ループバック環境で公開する場合は必ずリバースプロキシで TLS とアクセス制御を設定し、SQLite ファイルとホストアカウントを保護してください。詳細は [SECURITY.md](../../SECURITY.md) を参照してください。

## 開発とテスト

```bash
pnpm test          # ユニットテストおよびスクリプトテスト
pnpm typecheck     # モノレポ全体の TypeScript 型チェック
pnpm lint          # ESLint およびモジュール境界ルール検査
pnpm build         # Turborepo フルビルド
```

Playwright による E2E ブラウザテストの実行：

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

コントリビューションの手順は [CONTRIBUTING.md](../../CONTRIBUTING.md) と [ARCHITECTURE.md](../../ARCHITECTURE.md) をご覧ください。

## Star とコミュニティ

エージェントの見守り時間を減らし、検証済みの成果を届けるのに Forge が役立ったら、ぜひリポジトリに **⭐ Star** を付けてください！より多くの開発者にプロジェクトが届く力になります。

Issue の報告、`.wf` ワークフローテンプレートや Skill の共有、Pull Request もいつでも歓迎します。

## ライセンス

Forge は [Apache License 2.0](../../LICENSE) のもとで公開されているオープンソースソフトウェアです。
