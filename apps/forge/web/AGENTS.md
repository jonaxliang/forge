# Forge Web

Read [the UI specification](../../../docs/forge-ui-spec.md) before changing Web or @forge/ui.
Follow its component anatomy, sizing, overlay matrix and verification checklist.

- Keep App.tsx focused on composition. Navigation, preferences and cross-feature coordination belong in app/.
  Place domain behavior under features/<domain>/ and reusable code in shared/. Never import App from those layers.
- Import sibling features through their index.ts. Export only the symbols other features need.
- Use @forge/sdk for HTTP and SSE. Keep Task Mode (/tasks) and Workflow Mode (/main) in sync.
- Compose @forge/ui controls and use --forge-* tokens, WorkspaceIcon and motion. Preserve stylesheet order in src/styles/index.css.
  Avoid new UI or icon dependencies, raw styled buttons and global overrides.
- Keep operations visible and Forge Cat subordinate. Use only the canonical black cat + hammer mark (`/brand/forge.svg`, `/brand/forge-{guide,info,thinking,success,warning,blocked}.svg`, and `/brand/forge-touch.png`) for brand logos and mascot cues; never use retired yellow/orange cat assets. Avoid marketing copy, decorative status indicators and duplicate diagnostics.
  Use stable grids and controls, visible labels, keyboard focus and reduced motion. Keep disclosures next to their trigger.
- Update src/i18n/{messages,en-US,zh-CN}.ts together. Check index.test.ts and both locales.
- Cover behavior with component and integration tests. Inspect the bundled app in a browser at desktop and 320px.
  Check overflow, contrast, empty states, hover stability, overlay dismissal and focus restoration.
