# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Clinical decision-support chat app for doctors reviewing chest X-rays for TB and pneumonia. Next.js 16 app at the repo root, FastAPI + PyTorch + LangChain service in `ai-backend/`. `docs/PLAN.md` is a roadmap, not a description of the current code; many endpoints it names (e.g. `/vision/analyze`) do not exist.

## Commands

```bash
pnpm install
pnpm db:migrate       # apply migrations (reads .env.local)
pnpm dev              # Next.js on :3000 and FastAPI on :8001 together
pnpm dev:frontend     # Next.js only
pnpm build            # runs migrations against POSTGRES_URL, then next build
pnpm check            # lint + format check (Ultracite/Biome); the CI lint job
pnpm fix              # autofix; also run by the pre-commit hook via lint-staged
pnpm exec tsc --noEmit
```

- `pnpm dev` needs `.env.local` (copy `.env.example`) and a Python venv at `ai-backend/.venv` or `ai-backend/venv` with `requirements.txt` installed. It exits if port 3000 or 8001 is in use.
- `pnpm-workspace.yaml` `allowBuilds` must list native packages (`bufferutil`, `esbuild`, `sharp`) as `true`. pnpm writes the placeholder `set this to true or false` there; leaving it in place means their build scripts are not approved.
- `pnpm dev:backend` is Windows-only and hardcodes `ai-backend\venv`. Equivalent from `ai-backend/` with the venv active: `uvicorn app.main:app --reload --port 8001`.
- The backend reads its own `ai-backend/.env`, not the root `.env.local`. LLM keys must be set there too; without one, `langchain/healthcare-rag` returns a canned reply.
- With `core.autocrlf=true` on Windows, `pnpm check` reports a formatting error for nearly every file because of CRLF line endings. The same files pass when checked out with LF.

### Tests

Playwright e2e only (`tests/e2e/`); there are no unit tests and no Python test suite. `lib/ai/models.test.ts` is a mock model, not a test.

`pnpm test` uses `export`, so it fails in Windows shells. In PowerShell:

```powershell
$env:PLAYWRIGHT = "True"
pnpm exec playwright test                          # all
pnpm exec playwright test voice.test.ts            # one file
pnpm exec playwright test -g "guests are asked"    # one test by name
```

- Playwright starts `pnpm dev` itself, so the backend venv and Postgres are required. Locally it reuses a server already on :3000, which will not be in mock mode unless it was started with `PLAYWRIGHT` set.
- `PLAYWRIGHT` makes `lib/ai/providers.ts` use mock models, but the mock provider only registers `chat-model` and `title-model`. `getLanguageModel()` with a real ID such as `mixroute/gpt-4.1-mini` throws `NoSuchModelError` in this mode.

## Architecture

### Chat

- `app/(chat)/**/page.tsx` for `/` and `/chat/[id]` return `null`. The UI is mounted by `app/(chat)/layout.tsx` → `ChatShellRouter` → `ChatShell`, with state in `hooks/use-active-chat.tsx`. A new non-chat page under `(chat)` must be excluded in `components/chat/shell-router.tsx`, as `/patients` is. The chat stays mounted but hidden there, so replies and voice calls continue.
- `app/(chat)/api/chat/route.ts` runs `streamText` and persists messages to Postgres. Adding a tool means adding it to both `tools` and `activeTools` there, and rendering its result in `components/chat/message.tsx`.
- Model IDs are `provider/model`. The prefix selects the OpenAI-compatible client in `lib/ai/providers.ts` (`groq/`, `mixroute/`, `langchain/`, `openai/`). A new model needs entries in both `chatModels` and `STATIC_CAPABILITIES` in `lib/ai/models.ts`; IDs not in `chatModels` silently fall back to `DEFAULT_CHAT_MODEL`.
- Attachments are stored as app-relative `/api/files/...` URLs and inlined as data URLs just before the model call, because providers cannot fetch them.
- Artifacts (text, pdf, sheet) have a `client.tsx`/`server.ts` pair in `artifacts/`, with server handlers registered in `lib/artifacts/server.ts`. Documents are versioned: the primary key is `(id, createdAt)`.

### X-ray workflow

The `analyzeXray` tool does no analysis; it only makes the chat render `components/chat/xray-form.tsx`, which drives the steps:

1. `/api/predict-xray` → backend `/predict`, then stores the image in S3 (if configured) and creates a `PatientXrayRecord`.
2. `/api/tb-classify` → rule-based lab classification in `lib/tb/diagnostic-classifier.ts`, no LLM.
3. `/api/tb-clinical-context` → saves patient metadata and the TB decision onto that record.
4. `/api/rag-diagnose` → called twice: JSON from `/rag/diagnose` for the detail cards, then an SSE narrative from `/rag/diagnose/stream`.

`lib/tb/rule-engine.ts` (regimen and dosing decisions) is not imported anywhere.

### Backend (`ai-backend/app`)

- Two separate classifiers exist. `routers/legacy_predict.py` (`/predict`, ResNet101, 512px with CLAHE) is the one the app uses, despite the name. `routers/cxr_classifier.py` (`/api/cxr/classify`, DenseNet121 with Grad-CAM) is not called by the frontend and returns 503 without weights in a root-level `datasets/` folder.
- `/predict` loads `checkpoints/checkpoint_epoch_10.pt`, which is gitignored. If it is missing, the server only logs a warning and returns **random predictions**.
- Each classifier's preprocessing must match its training code: `src/` for the ResNet, `app/ml_pipeline/` for the DenseNet.
- `rag/search.py` is local hybrid retrieval (BM25 + TF-IDF, no embeddings) over the two guideline PDFs in the repo root, cached in `ai-backend/.rag-cache/`. The PDF filenames are hardcoded there.
- The `searchKnowledge` tool puts built-in notes from `lib/tb/knowledge.ts` ahead of backend results, then truncates to `topK`; a small `topK` can drop the PDF guidelines entirely.

### Voice assistant

`hooks/use-voice-agent.ts` and `lib/voice/session.ts` connect the browser directly to Deepgram using a short-lived token from `/api/voice/token`. Prompt, functions, model and limits are in `lib/voice/config.ts`. Functions execute in the browser, which calls `/api/voice/*` when it needs data.

- It may only type into the X-ray form, through `lib/voice/xray-form-bridge.ts`. Submitting and saving must always take a click from the clinician, so do not add a submit path.
- Voice is billed per minute, so every voice route must call `requireVoiceUser()`, which rejects guests.
- Nepali mode uses Nova-3 (`language: "ne"`) for listening because neither Flux nor any Deepgram multilingual model has Nepali, so the language cannot be detected automatically. Replies stay in English, since Deepgram has no Nepali voice.
  - The choice is kept in localStorage (`voice-language`). During a call it changes through `VoiceSession.setLanguage()`, from the panel button or the `switch_language` function. Each change opens a new socket with a fresh token and replays the history. Do not use `UpdateListen`: Deepgram checks the 30-second token again and ends the call with "Invalid credentials", and Nova-3 only takes keyterms at session start.
  - One prompt covers both languages. It makes the agent write function arguments in English with Latin letters and confirm values before filling the form. Keep that confirmation if you change the prompt, because transcription of doses, IDs and lab results is unreliable.
- `lib/voice/vocabulary.ts` holds the keyterms and drug names. Nepali keyterms must be in Devanagari; Latin ones corrupt Nova-3's Nepali output. Never add patient names, since keyterms are sent to Deepgram.
- `search_guidelines` refuses a query containing a near-miss drug name and returns `needsConfirmation`. Never replace this with silent correction.
- `public/voice-gate-worklet.js` (on by default, `voice-focus` in localStorage) passes the person nearest the microphone and mutes quieter voices, which otherwise stop Deepgram detecting the end of a turn. It needs `autoGainControl` off. RNNoise was tried and removed: it does not affect voices and it damaged names. Echo cancellation always stays on.
- Voice may correct the patient name or ID only before the X-ray is analyzed (`setPatient` in the form bridge).
- For Deepgram Voice Agent API details (Settings message, function calls, barge-in), use the `voice-agent` skill in `.claude/skills/` rather than guessing the protocol.
- Transcripts are saved as ordinary chat messages (`lib/voice/transcript.ts`).

### Auth and data

- `proxy.ts` is the Next.js middleware. It redirects any request without a session to guest sign-in, so "logged in" includes guests; check `session.user.type === "regular"` for real accounts.
- Scope patient-record queries in `lib/db/queries.ts` by `userId`.
- API errors use `ChatbotError("<type>:<surface>")` from `lib/errors.ts`.
- Migration `0003` was hand-written and has no snapshot in `lib/db/migrations/meta/`, so the next `pnpm db:generate` will try to add `patientMetadata` and `tbDecision` again. Remove those statements from the generated SQL.

## Conventions

- `cacheComponents` is enabled in `next.config.ts`: reading cookies, session or other request data in a server component must happen inside a `<Suspense>` boundary.
- The React Compiler is enabled.
- `components/ui`, `components/ai-elements`, `lib/utils.ts` and `hooks/use-mobile.ts` are excluded from linting.
- `.cursor/rules/ultracite.mdc` lists the lint rules; `biome.jsonc` is what is enforced and turns several of them off. Commonly hit ones: `for...of` over `forEach`, explicit `type` on buttons, no `<img>`.
- AI and RAG output shown to users is decision support, not a diagnosis. Keep the disclaimers and source citations.
