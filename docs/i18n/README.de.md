<div align="center">
  <img src="../../apps/forge/web/public/brand/forge.svg" alt="Forge Logo" width="92" />
  <h1>Forge</h1>
  <p><strong>Gib Forge ein Ziel. Komm zurück, um die Ergebnisse abzunehmen.</strong></p>
  <p>
    Self-hosted Control Plane für KI-Arbeitsorchestrierung mit Coding-Agents und Modell-APIs.<br />
    Zerlege kurze Ziele in verifizierte Tasks, betreibe über 10 lokale CLIs &amp; LLM-Anbieter parallel und nimm Ergebnisse auf Basis echter Prüfbelege ab.
  </p>

  <p>
    <a href="https://github.com/jonaxliang/forge/stargazers"><img src="https://img.shields.io/github/stars/jonaxliang/forge?style=flat-square&logo=github&color=ff7b29" alt="GitHub Stars" /></a>
    <a href="https://github.com/jonaxliang/forge/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/jonaxliang/forge/ci.yml?branch=master&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-3b82f6?style=flat-square" alt="Apache-2.0 Lizenz" /></a>
    <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/TypeScript-5.7%2B-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Self--Hosted-SQLite-0f172a?style=flat-square&logo=sqlite&logoColor=white" alt="Self-Hosted SQLite" />
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.fr.md">Français</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <strong>Deutsch</strong>
  </p>
</div>

---

<p align="center">
  <img src="../assets/forge-task-mode-en.webp" alt="Forge Task-Modus mit isolierter Git-Worktree-Verifikation und Live-CLI-Kontingenten" width="100%" />
</p>

## Warum Forge?

Coding-Agents in verstreuten Terminal-Tabs auszuführen funktioniert für einzelne Prompts, stößt aber sofort an Grenzen, sobald mehrstufige Anforderungen, parallele Tasks, Verifikationsschleifen, Kontingentlimits und Code-Reviews zusammenkommen.

**Forge** legt sich als **Single-Port Self-Hosted Control Plane** über deine bestehenden lokalen Coding-CLIs und Modell-APIs:

- **Ziel → Plan → Verifiziertes Ergebnis** — Beschreibe ein kurzes Requirement, passe die generierte Aufgabenzerlegung an, führe Tasks über verschiedene Agents aus und nimm finale Artefakte anhand realer Test- und Prüfbelege ab.
- **Begrenzte Selbstreparatur statt Endlosschleifen** — Fehlgeschlagene Prüfkommandos und unerfüllte Abnahmekriterien (`Exit Criteria`) fließen innerhalb klarer Retry- und Budgetgrenzen an den Agent zurück. Ausführung und menschliche Abnahme bleiben strikt getrennt.
- **Git-Worktree-Isolation & sicherer 3-Wege-Merge** — Tasks laufen parallel in isolierten Git-Worktrees, ohne deinen Arbeitsbaum zu verschmutzen. Prüfe Diffs, merge sauber gegen den Start-Snapshot, erkenne Konflikte verlustfrei und erstelle bei Abnahme optional direkt GitHub-PRs.
- **Nutze alle Agents, die du bereits hast** — Orchestriere **über 10 lokale Agent-CLIs** (Claude Code, Codex CLI, Antigravity CLI, Gemini CLI, OpenCode, Cursor Agent u. v. m.) sowie **10 Modell-API-Anbieter** in einem Workspace – inklusive Live-Kontingentanzeige, Session-Fortsetzung und multimodalen Bildanhängen.

## Kernfunktionen

### 1. Zwei Modi, ein Workspace
- **Task Mode** — Schnelle, threadbasierte Ausführung für den Entwickleralltag: bis zu 4 Bilder pro Nachricht, schreibgeschützte Codebase-Inspektion, priorisierte Checklisten über mehrere Runden, Agent-Wechsel mitten im Thread und Ein-Klick-Übernahme verifizierter Worktree-Patches.
- **Workflow Mode** — Strukturierte Lieferung für größere Ziele (`Requirement → Decomposition Result → Tasks → Workflow Runs → Node Runs → Artifacts`). Nutze **Smart workflow** für dynamische Planung oder pinne ein wiederverwendbares **Predefined workflow**-Template; aktiviere bei Bedarf **Auto-Loop** für unbeaufsichtigte Ende-zu-Ende-Ausführung.

<p align="center">
  <img src="../assets/forge-control-room-en.webp" alt="Forge Workflow-Übersicht mit Anforderungen und verknüpften Tasks" width="100%" />
</p>

### 2. Deklarative `.wf`-DAG-Workflows
Definiere sequenzielle oder parallele (`∥`) Pipelines als Git-versionierbare YAML/JSON-Dateien mit Skill-Bindungen, Agent-Rollen, typisierten Artefakten, Abnahmekriterien, Retry-Anweisungen sowie Modell- oder Review-Gates. Forge bringt **6 fertige System-Templates** mit (Software-Änderung, Bugfix, Recherche & Schreiben, Kreatives Schreiben, Variantenvergleich und Release Notes) samt visueller DAG-Vorschau.

<p align="center">
  <img src="../assets/forge-workflows-en.webp" alt="Visuelle DAG-Workflow-Vorschau in Forge für das Template Software change" width="100%" />
</p>

<details>
<summary><strong>Beispiel einer <code>.wf</code>-Workflow-Definition anzeigen</strong></summary>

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

### 3. Skills, Automatisierungen, Smart Routing & Observability
- **Automatisch erkannte Skill-Bibliothek** — Importiere Skills per URL oder ZIP-Archiv oder lass Workspace-Skills aus `.forge/skills`, `.agents/skills` und `.claude/skills` in der Rangfolge `Workspace > Project > Global` automatisch erkennen.
- **Zeitgesteuerte Automatisierungen** — Führe wiederkehrende Projektziele im Intervall aus – mit Überlappungsschutz, Zusammenfassung verpasster Läufe, sicherem Read-Only-Vorschlagsmodus als Standard und optionalen Feishu-Benachrichtigungen.
- **Smart Routing & Kosten-/Qualitätsanalyse** — Verfolge First-Pass-Verifikationsraten und gemeldete Tokens pro verifiziertem Lauf (inklusive Reparaturversuchen), um das effizienteste Modell auszuwählen.
- **Live-Kontingente lokaler CLIs** — Behalte verbleibende Kontingentfenster von Codex CLI und Antigravity CLI direkt in der Task-Mode-Seitenleiste im Blick.
- **Sicheres Fortsetzen nach Unterbrechungen** — Setze fehlgeschlagene sequenzielle Tasks ab dem fehlgeschlagenen Schritt fort, ohne erfolgreiche Schritte zu wiederholen, und führe aktive Auto-Loops nach Server-Neustarts aus dem persistierten SQLite-Zustand weiter.

## Unterstützte Agents & Modellanbieter

| Lokale Agent-CLIs (10 Presets + Custom) | Modell-API-Anbieter (10 integriert) |
| --- | --- |
| **Claude Code** (`claude`) — Streaming + Session-Resume | **OpenAI** |
| **Codex CLI** (`codex`) — Streaming + Resume + Kontingente | **Anthropic** |
| **Antigravity CLI** (`agy`) — Streaming + Resume + Kontingente | **Google Gemini** |
| **Gemini CLI** (`gemini`) | **DeepSeek** |
| **OpenCode** (`opencode`) | **Mistral** |
| **Cursor Agent** (`cursor`) | **Groq** |
| **DeepSeek Harness** (`dsh`) — Streaming + Session-Resume | **OpenRouter** |
| **Pi Coding Agent** (`pi`) | **Ollama** (lokal) |
| **TRAE CLI** (`traecli`) | **LM Studio** (lokal) |
| **GitHub Copilot CLI** (`copilot`) + **Custom CLI** | **OpenAI-kompatible Endpunkte** |

## Schnellstart

### Voraussetzungen
- **Node.js 22+**
- **pnpm 9+**
- **Git** (sowie `lsof` unter macOS/Linux für `./forge.sh`)

### In 60 Sekunden lokal starten

```bash
git clone https://github.com/jonaxliang/forge.git
cd forge
pnpm install
./forge.sh doctor
./forge.sh start
```

Öffne **[http://localhost:8666](http://localhost:8666)** — die React-Webkonsole und die Hono-API laufen auf demselben Port (Health-Check: `http://localhost:8666/api/health`).

Nächste Schritte:
1. Verbinde unter **Settings → Model settings** eine installierte lokale Agent-CLI oder hinterlege einen Modell-API-Key.
2. Erstelle ein Projekt (binde ein bestehendes Git-Repository ein oder lass Forge einen Standardordner unter `~/.forge/workspaces/` anlegen).
3. Starte einen Thread im **Task Mode** oder formuliere ein **Requirement** im **Workflow Mode**.

### Wichtige `./forge.sh`-Befehle

```bash
./forge.sh                     # interaktives Instanz-Verwaltungsmenü
./forge.sh status              # Status aller konfigurierten Instanzen
./forge.sh start main --watch  # im Vordergrund im Watch-Modus starten
./forge.sh restart main        # lokalen Checkout neu bauen und neu starten
./forge.sh logs main           # aktuelle Server-Logs anzeigen
./forge.sh stop main           # sicher stoppen, sobald keine Tasks laufen
```

Details zu Multi-Instanz-Setups (`main` + über `launchd`/`systemd` verwaltete `dev`-Instanz), geteilter SQLite-Migration, anonymisiertem Diagnose-Log-Export und `forgecli` findest du im **[Betriebs- und Instanzhandbuch](../operations.md)**.

## Architektur

Forge bündelt das React-Frontend und den Hono-HTTP/SSE-Server unter einer einzigen Self-Hosted-Origin mit lokalem SQLite-Backend.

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
  Execution --> CLI["Lokale Agent-CLIs"]
  Execution --> API["Modell-APIs"]
  Orchestration --> Realtime["Event-Stream"]
  Realtime -->|SSE| Web
```

| Pfad | Verantwortung |
| --- | --- |
| `apps/forge` | Integrierte Webkonsole, Hono-API-Server, Orchestrierung & Ausführung |
| `apps/forgecli` | Eigenständige CLI zur Erkennung, Registrierung und Diagnose lokaler Agents |
| `packages/core` | `.wf`-Parser, DAG-Planer, CLI-Presets und Workflow-Domänenlogik |
| `packages/db` | SQLite-Schema, Migrationen und Drizzle-Repositories |
| `packages/sdk` | Typisierter TypeScript-API-Client |
| `packages/ui` | Gemeinsame React-Komponenten des Designsystems |
| `docs` | [Architektur](../../ARCHITECTURE.md) · [Betrieb](../operations.md) · [Effizienz-Benchmark](../efficiency.md) · [ADRs](../adr/README.md) |

## Konfiguration & Sicherheit

| Umgebungsvariable | Beschreibung | Standardwert |
| --- | --- | --- |
| `PORT` | Port für API und integrierte Webkonsole | `8666` |
| `FORGE_HOST` | Listen-Adresse (standardmäßig nur Loopback) | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | Server-Auth-Token (außerhalb von Loopback erforderlich) | automatisch in `~/.forge/auth-token` |
| `FORGE_SQLITE_PATH` | Pfad zur SQLite-Datenbankdatei | `apps/forge/.forge/forge.sqlite` |
| `FORGE_WORKFLOWS_ROOT` | Globales Verzeichnis für `.wf`-Templates | `~/.forge/workflows` |
| `FORGE_WEB_ASSETS_ROOT` | Verzeichnis für gebaute Web-Assets | integrierte App-Assets |

> **Aktueller Stand & Sicherheitsgrenze**: Forge ist eine aktiv weiterentwickelte Self-Hosted-Plattform für vertrauenswürdige Einzelbenutzer-Umgebungen auf Basis von lokalem SQLite (Cloud-Artefaktspeicher und weitere SQL-Backends sind noch nicht implementiert; APIs und Schemata können sich weiterentwickeln). Schalte vor jedem Nicht-Loopback-Deployment zwingend TLS sowie Zugriffskontrollen vor und schütze deine SQLite-Datei sowie den Host-Account. Siehe [SECURITY.md](../../SECURITY.md) für Details und private Schwachstellenmeldungen.

## Entwicklung

```bash
pnpm test          # Unit- und Skript-Tests
pnpm typecheck     # TypeScript-Typprüfung im gesamten Monorepo
pnpm lint          # ESLint und Modulgrenzen-Regeln
pnpm build         # vollständiger Turborepo-Build
```

Playwright-E2E-Browsertests gegen einen frischen Build ausführen:

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

Hinweise zum Mitwirken findest du in [CONTRIBUTING.md](../../CONTRIBUTING.md) und [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Star & Community

Wenn Forge dir hilft, weniger Zeit mit dem Beaufsichtigen von Agents zu verbringen und mehr verifizierte Ergebnisse auszuliefern, freuen wir uns sehr über einen **⭐ Star** für das Repository — das hilft anderen Entwicklerinnen und Entwicklern, das Projekt zu entdecken!

Issues, `.wf`-Workflow-Templates, Skill-Integrationen und Pull Requests sind jederzeit willkommen.

## Lizenz

Forge ist Open-Source-Software unter der [Apache License 2.0](../../LICENSE).
