<div align="center">
  <img src="../../apps/forge/web/public/brand/forge.svg" alt="Logo Forge" width="92" />
  <h1>Forge</h1>
  <p><strong>Donnez un objectif à Forge. Revenez valider les résultats.</strong></p>
  <p>
    Plan de contrôle auto-hébergé d'orchestration IA pour agents de code et API de modèles.<br />
    Transformez un objectif court en tâches vérifiées, exécutez plus de 10 CLI locaux et fournisseurs LLM en parallèle, et validez vos livrables sur preuves.
  </p>

  <p>
    <a href="https://github.com/jonaxliang/forge/stargazers"><img src="https://img.shields.io/github/stars/jonaxliang/forge?style=flat-square&logo=github&color=ff7b29" alt="GitHub Stars" /></a>
    <a href="https://github.com/jonaxliang/forge/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/jonaxliang/forge/ci.yml?branch=master&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-3b82f6?style=flat-square" alt="Licence Apache-2.0" /></a>
    <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/TypeScript-5.7%2B-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Self--Hosted-SQLite-0f172a?style=flat-square&logo=sqlite&logoColor=white" alt="Self-Hosted SQLite" />
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <strong>Français</strong> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.es.md">Español</a> ·
    <a href="./README.de.md">Deutsch</a>
  </p>
</div>

---

<p align="center">
  <img src="../assets/forge-task-mode-en.webp" alt="Mode Tâche de Forge : vérification en worktree Git isolé et suivi des quotas CLI locaux" width="100%" />
</p>

## Pourquoi Forge ?

Lancer des agents de code dans des onglets de terminal dispersés fonctionne pour une requête ponctuelle, mais atteint vite ses limites dès que vous gérez des exigences multi-étapes, des tâches parallèles, des boucles de vérification, des quotas et des revues de code.

**Forge** se place au-dessus de vos CLI de code locaux et de vos API de modèles comme un **plan de contrôle auto-hébergé sur un seul port** :

- **Objectif → Plan → Livrable vérifié** — Décrivez une exigence courte, ajustez la décomposition proposée, exécutez les tâches sur vos agents et validez les artefacts finaux accompagnés de leurs preuves de tests.
- **Auto-réparation bornée, sans boucles infinies** — Réinjectez les commandes de vérification en échec et les critères de sortie non satisfaits dans la limite stricte des essais et budgets configurés. L'état d'exécution et l'acceptation humaine restent distincts.
- **Isolation par Git Worktree et fusion 3 voies sécurisée** — Exécutez vos tâches en parallèle dans des worktrees Git isolés sans toucher à votre copie de travail. Inspectez les diffs, fusionnez proprement par rapport au snapshot initial, détectez les conflits sans perte et ouvrez automatiquement des PR GitHub lors de la validation.
- **Utilisez tous les agents dont vous disposez déjà** — Orchestrez **plus de 10 CLI d'agents locaux** (Claude Code, Codex CLI, Antigravity CLI, Gemini CLI, OpenCode, Cursor Agent, etc.) et **10 fournisseurs d'API de modèles** dans un seul espace de travail, avec suivi en direct des quotas, reprise de session et pièces jointes images.

## Fonctionnalités clés

### 1. Deux modes, un seul espace de travail
- **Mode Tâche (Task Mode)** — Fils de tâches rapides et conversationnels pour le quotidien : jusqu'à 4 images par message, inspection du dépôt en lecture seule, checklists priorisées persistées entre les tours, changement d'agent en cours de fil et application en un clic des patchs vérifiés.
- **Mode Workflow (Workflow Mode)** — Livraison structurée pour les objectifs d'envergure (`Requirement → Decomposition Result → Tasks → Workflow Runs → Node Runs → Artifacts`). Démarrez avec la planification **Smart workflow** ou figez un modèle **Predefined workflow**, et activez **Auto-Loop** lorsque vous souhaitez une exécution autonome de bout en bout.

<p align="center">
  <img src="../assets/forge-control-room-en.webp" alt="Vue d'ensemble du Mode Workflow de Forge affichant les exigences et tâches liées" width="100%" />
</p>

### 2. Workflows DAG déclaratifs `.wf`
Décrivez des pipelines multi-étapes séquentiels ou parallèles (`∥`) versionnés dans Git, avec liaison de Skills, rôles d'agents, artefacts typés, critères de sortie (`Exit Criteria`), instructions de reprise et portes de revue (modèle ou humaine). Forge inclut **6 modèles système prêts à l'emploi** (modification logicielle, correction de bug, recherche & rédaction, écriture créative, comparaison d'options et notes de version) avec aperçu visuel du DAG.

<p align="center">
  <img src="../assets/forge-workflows-en.webp" alt="Aperçu visuel du DAG Forge pour le modèle Software change" width="100%" />
</p>

<details>
<summary><strong>Voir un exemple de workflow <code>.wf</code></strong></summary>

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

### 3. Skills, Automatisations, Routage intelligent et Observabilité
- **Bibliothèque de Skills auto-découverte** — Importez des Skills via URL ou archive ZIP, ou découvrez automatiquement ceux présents dans `.forge/skills`, `.agents/skills` et `.claude/skills` selon la priorité `Workspace > Project > Global`.
- **Automatisations planifiées** — Exécutez des objectifs récurrents à intervalle régulier avec protection contre les chevauchements, fusion des exécutions manquées, mode proposition en lecture seule par défaut et alertes Feishu optionnelles.
- **Routage intelligent et suivi coût/qualité** — Suivez le taux de validation au premier passage et les tokens consommés par livraison vérifiée (réparations incluses) pour sélectionner le modèle le plus rentable.
- **Quotas CLI locaux en temps réel** — Surveillez les fenêtres de quota restantes de Codex CLI et Antigravity CLI directement dans la barre latérale du Mode Tâche.
- **Reprise fiable après interruption** — Reprenez une tâche séquentielle échouée à l'étape concernée sans rejouer les étapes réussies, et poursuivez un Auto-Loop actif après redémarrage serveur grâce à l'état persisté dans SQLite.

## Agents et fournisseurs pris en charge

| CLI d'agents locaux (10 préréglages + personnalisé) | Fournisseurs d'API de modèles (10 intégrés) |
| --- | --- |
| **Claude Code** (`claude`) — streaming + reprise de session | **OpenAI** |
| **Codex CLI** (`codex`) — streaming + reprise + quota | **Anthropic** |
| **Antigravity CLI** (`agy`) — streaming + reprise + quota | **Google Gemini** |
| **Gemini CLI** (`gemini`) | **DeepSeek** |
| **OpenCode** (`opencode`) | **Mistral** |
| **Cursor Agent** (`cursor`) | **Groq** |
| **DeepSeek Harness** (`dsh`) — streaming + reprise de session | **OpenRouter** |
| **Pi Coding Agent** (`pi`) | **Ollama** (local) |
| **TRAE CLI** (`traecli`) | **LM Studio** (local) |
| **GitHub Copilot CLI** (`copilot`) + **CLI personnalisé** | **Endpoints compatibles OpenAI** |

## Démarrage rapide

### Prérequis
- **Node.js 22+**
- **pnpm 9+**
- **Git** (ainsi que `lsof` sous macOS/Linux pour `./forge.sh`)

### Lancer en local en 60 secondes

```bash
git clone https://github.com/jonaxliang/forge.git
cd forge
pnpm install
./forge.sh doctor
./forge.sh start
```

Ouvrez **[http://localhost:8666](http://localhost:8666)** — la console Web React et l'API Hono partagent le même port (vérification de santé : `http://localhost:8666/api/health`).

Ensuite :
1. Ouvrez **Settings → Model settings** pour connecter un CLI d'agent local déjà installé ou ajouter une clé API de modèle.
2. Créez un Projet (associez un dépôt Git existant ou laissez Forge créer un dossier par défaut sous `~/.forge/workspaces/`).
3. Lancez un fil en **Mode Tâche** ou rédigez une **Exigence** en **Mode Workflow**.

### Commandes `./forge.sh` courantes

```bash
./forge.sh                     # menu interactif de gestion des instances
./forge.sh status              # état de toutes les instances configurées
./forge.sh start main --watch  # démarrage au premier plan en mode watch
./forge.sh restart main        # reconstruire et redémarrer l'instance locale
./forge.sh logs main           # afficher les derniers logs serveur
./forge.sh stop main           # arrêt sécurisé lorsqu'aucune tâche ne tourne
```

Pour la gestion multi-instances (`main` + instance `dev` gérée par `launchd`/`systemd`), la migration vers un espace SQLite partagé, l'export de journaux anonymisés et `forgecli`, consultez le **[Guide d'exploitation et de gestion d'instances](../operations.md)**.

## Architecture

Forge regroupe l'interface React et le serveur HTTP/SSE Hono sur une origine unique auto-hébergée, adossée à SQLite.

```mermaid
flowchart LR
  Web["Console Web React"] --> UI["@forge/ui"]
  Web --> SDK["@forge/sdk"]
  SDK -->|HTTP| Routes["Routes Hono"]
  Routes --> Orchestration["Moteur d'orchestration"]
  Orchestration --> Core["@forge/core (.wf & DAG)"]
  Orchestration --> DB["@forge/db (Drizzle)"]
  DB --> SQLite[(SQLite)]
  Orchestration --> Execution["Plan d'exécution"]
  Execution --> CLI["CLI d'agents locaux"]
  Execution --> API["API de modèles"]
  Orchestration --> Realtime["Flux d'événements"]
  Realtime -->|SSE| Web
```

| Chemin | Rôle |
| --- | --- |
| `apps/forge` | Console Web intégrée, serveur API Hono, orchestration et exécution |
| `apps/forgecli` | CLI autonome de découverte, d'enregistrement et de diagnostic d'agents locaux |
| `packages/core` | Parseur `.wf`, planificateur DAG, préréglages CLI et logique métier |
| `packages/db` | Schéma SQLite, migrations et dépôts Drizzle |
| `packages/sdk` | Client API TypeScript typé |
| `packages/ui` | Composants React partagés du design system |
| `docs` | [Architecture](../../ARCHITECTURE.md) · [Exploitation](../operations.md) · [Benchmark d'efficacité](../efficiency.md) · [ADR](../adr/README.md) |

## Configuration et sécurité

| Variable d'environnement | Description | Par défaut |
| --- | --- | --- |
| `PORT` | Port de l'API et de la console Web intégrée | `8666` |
| `FORGE_HOST` | Adresse d'écoute du serveur (loopback par défaut) | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | Jeton d'authentification (requis hors loopback) | généré dans `~/.forge/auth-token` |
| `FORGE_SQLITE_PATH` | Chemin vers la base SQLite | `apps/forge/.forge/forge.sqlite` |
| `FORGE_WORKFLOWS_ROOT` | Répertoire global des modèles `.wf` | `~/.forge/workflows` |
| `FORGE_WEB_ASSETS_ROOT` | Répertoire des assets Web compilés | assets intégrés |

> **Statut et périmètre de sécurité** : Forge est une plateforme auto-hébergée mono-utilisateur en évolution active reposant sur SQLite local (le stockage d'artefacts cloud et d'autres moteurs SQL ne sont pas encore implémentés ; les API et schémas peuvent évoluer). Placez toujours un reverse proxy TLS avec contrôle d'accès devant tout déploiement hors loopback et protégez votre fichier SQLite ainsi que le compte hôte. Consultez [SECURITY.md](../../SECURITY.md) pour plus de détails et le signalement privé de vulnérabilités.

## Développement

```bash
pnpm test          # tests unitaires et scripts
pnpm typecheck     # vérification TypeScript sur tout le monorepo
pnpm lint          # ESLint et règles de frontières entre modules
pnpm build         # build complet Turborepo
```

Lancer les tests navigateur Playwright de bout en bout :

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

Consultez [CONTRIBUTING.md](../../CONTRIBUTING.md) et [ARCHITECTURE.md](../../ARCHITECTURE.md) pour contribuer.

## Soutenir le projet

Si Forge vous fait gagner du temps sur la supervision de vos agents IA tout en fiabilisant vos livraisons, pensez à laisser une **⭐ Star** sur le dépôt — cela aide d'autres développeurs à découvrir le projet !

Issues, modèles `.wf`, intégrations de Skills et pull requests sont toujours les bienvenus.

## Licence

Forge est un logiciel open-source distribué sous licence [Apache License 2.0](../../LICENSE).
