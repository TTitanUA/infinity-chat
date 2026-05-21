# Infinity Chat

Local-first desktop AI chat with long-term memory, built for long conversations, projects, files, RAG and future roleplay/story modes.

## Development

Requirements:

- Node.js `>=22.12.0`
- npm `>=10.0.0`

Install dependencies:

```powershell
npm install
```

Run the Electron app in development mode:

```powershell
npm run dev
```

## Local Backend Stack

Start development services:

```powershell
npm run docker:dev:up
```

Open viewers:

- pgAdmin: http://127.0.0.1:17004
- Qdrant dashboard: http://127.0.0.1:17002/dashboard

Stop services:

```powershell
npm run docker:dev:down
```

## Packaging

Create an unpacked Windows directory build:

```powershell
npm run dist:win:dir
```

Run packaged smoke coverage:

```powershell
npm run test:e2e:packaged
```

Create the local installer artifact:

```powershell
npm run dist
```

See `00docs/release-checklist-v1.md` for the full v1 release checklist.

## Local Backup

Create a local v1 backup:

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

See `00docs/local-v1-backup.md` for backup contents, manifest notes, and restore guidance.

## Validation

Validate the local workspace:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

## Project Documents

- Product concept: `00docs/concept-v1.md`
- Technical spec: `00docs/technical-spec-v1.md`
- Design direction: `00docs/design-v1.md`
- Rough implementation plan: `00plans/v1-rough-implementation-plan.md`
- Stage 0 preparation plan: `00plans/v1-stage-0-repository-preparation-plan.md`
- Development rules: `00docs/development-rules-v1.md`
