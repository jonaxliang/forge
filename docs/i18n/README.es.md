<div align="center">
  <img src="../../apps/forge/web/public/brand/forge.svg" alt="Logo de Forge" width="92" />
  <h1>Forge</h1>
  <p><strong>Dale un objetivo a Forge. Vuelve para revisar los resultados.</strong></p>
  <p>
    Plano de control autoalojado de orquestación de trabajo con IA para agentes de código y APIs de modelos.<br />
    Convierte objetivos cortos en tareas verificadas, ejecuta más de 10 CLI locales y proveedores LLM en paralelo y aprueba entregables respaldados por evidencia.
  </p>

  <p>
    <a href="https://github.com/jonaxliang/forge/stargazers"><img src="https://img.shields.io/github/stars/jonaxliang/forge?style=flat-square&logo=github&color=ff7b29" alt="GitHub Stars" /></a>
    <a href="https://github.com/jonaxliang/forge/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/jonaxliang/forge/ci.yml?branch=master&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-3b82f6?style=flat-square" alt="Licencia Apache-2.0" /></a>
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
    <strong>Español</strong> ·
    <a href="./README.de.md">Deutsch</a>
  </p>
</div>

---

<p align="center">
  <img src="../assets/forge-task-mode-en.webp" alt="Modo Tarea de Forge con verificación en Git worktree aislado y cuotas de CLI locales en tiempo real" width="100%" />
</p>

## ¿Por qué Forge?

Ejecutar agentes de código en pestañas sueltas de terminal funciona para prompts puntuales, pero se desmorona en cuanto gestionas requisitos de varios pasos, tareas en paralelo, bucles de verificación, límites de cuota y revisiones de código.

**Forge** se sitúa por encima de tus CLI locales y APIs de modelos como un **plano de control autoalojado en un solo puerto**:

- **Objetivo → Plan → Entregable verificado** — Describe un requisito breve, ajusta la descomposición editable, ejecuta tareas con tus agentes y acepta los artefactos finales respaldados por evidencia real de pruebas.
- **Autorreparación acotada, sin bucles descontrolados** — Realimenta los comandos de verificación fallidos y los criterios de salida (`Exit Criteria`) incumplidos dentro de límites estrictos de reintentos y presupuesto. La ejecución y la aceptación humana se mantienen separadas.
- **Aislamiento con Git Worktree y fusión de 3 vías segura** — Ejecuta tareas en paralelo en worktrees Git aislados sin tocar tu árbol de trabajo. Revisa diffs, fusiona limpiamente contra la instantánea inicial, detecta conflictos con seguridad y publica PRs en GitHub al aprobar.
- **Aprovecha todos los agentes que ya utilizas** — Orquesta **más de 10 CLI locales** (Claude Code, Codex CLI, Antigravity CLI, Gemini CLI, OpenCode, Cursor Agent y más) junto con **10 proveedores de API de modelos** desde un único espacio de trabajo, con barras de cuota en vivo, reanudación de sesiones y adjuntos de imágenes.

## Capacidades principales

### 1. Dos modos, un solo espacio de trabajo
- **Modo Tarea (Task Mode)** — Hilos conversacionales rápidos para el desarrollo diario: adjunta hasta 4 imágenes por mensaje, inspecciona repositorios en modo solo lectura, mantén listas de verificación priorizadas entre turnos, cambia de agente en mitad del hilo y aplica parches verificados en un clic.
- **Modo Flujo de Trabajo (Workflow Mode)** — Entrega estructurada para objetivos amplios (`Requirement → Decomposition Result → Tasks → Workflow Runs → Node Runs → Artifacts`). Planifica con **Smart workflow** o fija una plantilla reutilizable (**Predefined workflow**), y activa **Auto-Loop** cuando quieras ejecución autónoma de extremo a extremo.

<p align="center">
  <img src="../assets/forge-control-room-en.webp" alt="Vista general del Modo Flujo de Trabajo de Forge mostrando requisitos y tareas vinculadas" width="100%" />
</p>

### 2. Flujos DAG declarativos `.wf`
Define pipelines secuenciales o paralelos (`∥`) versionables en Git con enlaces a Skills, roles de agentes, artefactos tipados, criterios de salida, instrucciones de reintento y compuertas de revisión (por modelo o humanas). Incluye **6 plantillas del sistema listas para usar** (cambios de software, corrección de errores, investigación y redacción, escritura creativa, comparación de opciones y notas de lanzamiento) con vista previa visual del DAG.

<p align="center">
  <img src="../assets/forge-workflows-en.webp" alt="Vista previa visual de DAG de Forge para la plantilla Software change" width="100%" />
</p>

<details>
<summary><strong>Ver ejemplo de definición de flujo <code>.wf</code></strong></summary>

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

### 3. Skills, Automatizaciones, Enrutamiento inteligente y Observabilidad
- **Biblioteca de Skills con autodescubrimiento** — Importa Skills desde URL o archivos ZIP, o descúbrelos automáticamente en `.forge/skills`, `.agents/skills` y `.claude/skills` con prioridad `Workspace > Project > Global`.
- **Automatizaciones programadas** — Ejecuta objetivos recurrentes a intervalos configurables con prevención de solapamientos, fusión de ejecuciones perdidas, modo propuesta solo lectura por defecto y alertas opcionales en Feishu.
- **Enrutamiento inteligente y analítica de coste/calidad** — Mide la tasa de verificación al primer intento y los tokens consumidos por ejecución verificada (incluidas las reparaciones) para elegir el modelo más eficiente.
- **Cuotas de CLI locales en tiempo real** — Supervisa las ventanas de cuota disponibles de Codex CLI y Antigravity CLI directamente desde la barra lateral del Modo Tarea.
- **Reanudación segura tras interrupciones** — Retoma tareas secuenciales fallidas desde el paso que falló sin repetir los pasos completados, y continúa Auto-Loops activos tras reiniciar el servidor gracias al estado persistido en SQLite.

## Agentes y proveedores compatibles

| CLI de agentes locales (10 preajustes + personalizado) | Proveedores de API de modelos (10 integrados) |
| --- | --- |
| **Claude Code** (`claude`) — streaming + reanudación de sesión | **OpenAI** |
| **Codex CLI** (`codex`) — streaming + reanudación + cuotas | **Anthropic** |
| **Antigravity CLI** (`agy`) — streaming + reanudación + cuotas | **Google Gemini** |
| **Gemini CLI** (`gemini`) | **DeepSeek** |
| **OpenCode** (`opencode`) | **Mistral** |
| **Cursor Agent** (`cursor`) | **Groq** |
| **DeepSeek Harness** (`dsh`) — streaming + reanudación de sesión | **OpenRouter** |
| **Pi Coding Agent** (`pi`) | **Ollama** (local) |
| **TRAE CLI** (`traecli`) | **LM Studio** (local) |
| **GitHub Copilot CLI** (`copilot`) + **CLI personalizado** | **Endpoints compatibles con OpenAI** |

## Inicio rápido

### Requisitos previos
- **Node.js 22+**
- **pnpm 9+**
- **Git** (y `lsof` en macOS/Linux para `./forge.sh`)

### En marcha en 60 segundos

```bash
git clone https://github.com/jonaxliang/forge.git
cd forge
pnpm install
./forge.sh doctor
./forge.sh start
```

Abre **[http://localhost:8666](http://localhost:8666)** — la consola web React y la API Hono comparten el mismo puerto (comprobación de salud: `http://localhost:8666/api/health`).

Siguientes pasos:
1. Ve a **Settings → Model settings** para conectar un CLI local instalado o añadir una clave de API de modelo.
2. Crea un Proyecto (vincula un repositorio Git existente o deja que Forge cree una carpeta predeterminada en `~/.forge/workspaces/`).
3. Inicia un hilo en **Task Mode** o redacta un **Requisito** en **Workflow Mode**.

### Comandos habituales de `./forge.sh`

```bash
./forge.sh                     # menú interactivo de gestión de instancias
./forge.sh status              # estado de todas las instancias configuradas
./forge.sh start main --watch  # ejecutar en primer plano con recarga
./forge.sh restart main        # recompilar y reiniciar la instancia local
./forge.sh logs main           # ver los registros recientes del servidor
./forge.sh stop main           # detener de forma segura cuando no haya tareas activas
```

Para configuraciones multi-instancia (`main` + instancia `dev` gestionada por `launchd`/`systemd`), migración a espacio SQLite compartido, exportación de logs de diagnóstico y `forgecli`, consulta la **[Guía de operaciones y gestión de instancias](../operations.md)**.

## Arquitectura

Forge empaqueta el frontend React y el servidor HTTP/SSE Hono en un único origen autoalojado respaldado por SQLite local.

```mermaid
flowchart LR
  Web["Consola Web React"] --> UI["@forge/ui"]
  Web --> SDK["@forge/sdk"]
  SDK -->|HTTP| Routes["Rutas Hono"]
  Routes --> Orchestration["Motor de orquestación"]
  Orchestration --> Core["@forge/core (.wf & DAG)"]
  Orchestration --> DB["@forge/db (Drizzle)"]
  DB --> SQLite[(SQLite)]
  Orchestration --> Execution["Plano de ejecución"]
  Execution --> CLI["CLI de agentes locales"]
  Execution --> API["APIs de modelos"]
  Orchestration --> Realtime["Flujo de eventos"]
  Realtime -->|SSE| Web
```

| Ruta | Responsabilidad |
| --- | --- |
| `apps/forge` | Consola web integrada, servidor API Hono, orquestación y ejecución |
| `apps/forgecli` | CLI independiente para descubrimiento, registro y diagnóstico de agentes locales |
| `packages/core` | Analizador `.wf`, planificador DAG, preajustes CLI y lógica de dominio |
| `packages/db` | Esquema SQLite, migraciones y repositorios Drizzle |
| `packages/sdk` | Cliente API TypeScript tipado |
| `packages/ui` | Componentes React compartidos del sistema de diseño |
| `docs` | [Arquitectura](../../ARCHITECTURE.md) · [Operaciones](../operations.md) · [Benchmark de eficiencia](../efficiency.md) · [ADR](../adr/README.md) |

## Configuración y seguridad

| Variable de entorno | Descripción | Valor por defecto |
| --- | --- | --- |
| `PORT` | Puerto de la API y la consola web integrada | `8666` |
| `FORGE_HOST` | Dirección de escucha (solo loopback por defecto) | `127.0.0.1` |
| `FORGE_AUTH_TOKEN` | Token de autenticación (obligatorio fuera de loopback) | autogenerado en `~/.forge/auth-token` |
| `FORGE_SQLITE_PATH` | Ruta al archivo de base de datos SQLite | `apps/forge/.forge/forge.sqlite` |
| `FORGE_WORKFLOWS_ROOT` | Directorio global de plantillas `.wf` | `~/.forge/workflows` |
| `FORGE_WEB_ASSETS_ROOT` | Directorio de activos web compilados | activos integrados |

> **Estado actual y límite de seguridad**: Forge es una plataforma autoalojada monousuario en evolución activa respaldada por SQLite local (el almacenamiento de artefactos en la nube y otros motores SQL aún no están implementados y las APIs/esquemas pueden cambiar). Coloca siempre TLS y controles de acceso delante de cualquier despliegue fuera de loopback y protege tu archivo SQLite y la cuenta del host. Consulta [SECURITY.md](../../SECURITY.md) para más detalles y reporte privado de vulnerabilidades.

## Desarrollo

```bash
pnpm test          # pruebas unitarias y de scripts
pnpm typecheck     # comprobación de tipos TypeScript en todo el monorepo
pnpm lint          # ESLint y reglas de límites entre módulos
pnpm build         # compilación completa con Turborepo
```

Ejecutar pruebas de extremo a extremo con Playwright:

```bash
pnpm --filter @forge/forge exec playwright install chromium
pnpm --filter @forge/forge... build
pnpm --filter @forge/forge test:e2e
```

Consulta [CONTRIBUTING.md](../../CONTRIBUTING.md) y [ARCHITECTURE.md](../../ARCHITECTURE.md) para empezar a contribuir.

## Estrella y comunidad

Si Forge te ayuda a pasar menos tiempo vigilando agentes y más tiempo entregando trabajo verificado, considera **darle una ⭐ estrella al repositorio** — ayuda a que otros desarrolladores descubran el proyecto.

Los issues, plantillas `.wf`, integraciones de Skills y pull requests son siempre bienvenidos.

## Licencia

Forge es software de código abierto bajo la licencia [Apache License 2.0](../../LICENSE).
