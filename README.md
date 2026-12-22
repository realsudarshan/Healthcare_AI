<a href="/">
  <img alt="Healthcare Support" src="app/(chat)/opengraph-image.png">
  <h1 align="center">Healthcare Support</h1>
</a>

<p align="center">
    Healthcare Support is an AI assistant for clinical imaging guidelines and product knowledge, built with Next.js and the AI SDK.
</p>

<p align="center">
  <a href="#features"><strong>Features</strong></a> ·
  <a href="#model-providers"><strong>Model Providers</strong></a> ·
  <a href="#running-locally"><strong>Running locally</strong></a>
</p>
<br/>

## Product plan

Roadmap for the **TB & pneumonia doctor assistant** (Next.js + FastAPI + custom vision + RAG + Hugging Face ops):

→ **[docs/PLAN.md](docs/PLAN.md)**

## Features

- [Next.js](https://nextjs.org) App Router
  - Advanced routing for seamless navigation and performance
  - React Server Components (RSCs) and Server Actions for server-side rendering and increased performance
- [AI SDK](https://ai-sdk.dev/docs/introduction)
  - Unified API for generating text, structured objects, and tool calls with LLMs
  - Hooks for building dynamic chat and generative user interfaces
  - Talks directly to Groq, MixRoute, and a custom LangChain backend — no gateway in between
- [shadcn/ui](https://ui.shadcn.com)
  - Styling with [Tailwind CSS](https://tailwindcss.com)
  - Component primitives from [Radix UI](https://radix-ui.com) for accessibility and flexibility
- Data Persistence
  - [Postgres](https://www.postgresql.org) for saving chat history and user data
  - S3-compatible object storage (e.g. [MinIO](https://min.io)) for image/file attachments
- [Auth.js](https://authjs.dev)
  - Simple and secure authentication

## Model Providers

- **Groq** (`GROQ_API_KEY`) — default chat models (`groq/llama-3.3-70b-versatile`, etc.)
- **MixRoute** (`MIXROUTE_API_KEY`) — OpenAI-compatible multi-model gateway
- **LangChain backend** (`LANGCHAIN_API_URL`) — custom RAG model `langchain/healthcare-rag`
- Optional **OpenAI** (`OPENAI_API_KEY`) if you add `openai/*` models later

### Environment variables

| Variable | Required to chat? | Needed for |
|---|---|---|
| `POSTGRES_URL` | Yes | Auth + chat history |
| `GROQ_API_KEY` | Yes (for Groq models) | Default LLM |
| `MIXROUTE_API_KEY` | For MixRoute models | Multi-model gateway |
| `LANGCHAIN_API_URL` | For LangChain model/RAG | Custom backend |
| `S3_*` (see `.env.example`) | No | Image/file attachments |
| `DEEPGRAM_API_KEY` | No | Voice assistant (key needs the Member role) |
| `REDIS_URL` | No | Resumable streams + prod IP rate limits |

You can run locally with Auth + Postgres + Groq, then add S3/Redis/LangChain later.

## Custom models + LangChain RAG

This project keeps **AI SDK** in Next.js and puts **LangChain** in `ai-backend/`:

- Model `langchain/healthcare-rag` → `POST http://localhost:8001/v1/chat/completions`
- Tool `searchKnowledge` → `POST http://localhost:8001/rag/search`

Set up the backend's Python packages once:

```powershell
cd ai-backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

After that, `pnpm dev` from the project root starts the backend and the Next.js app together.

Set in `.env.local`:

```
LANGCHAIN_API_URL=http://localhost:8001
LANGCHAIN_API_KEY=
```

See [ai-backend/README.md](ai-backend/README.md) for details.

## Voice assistant (optional)

Signed-in users can talk to the assistant with the waveform button beside the chat box. It searches guidelines, looks up patient records, opens and fills in the X-ray forms, and creates PDF reports. It only types into forms; the clinician always presses the button that submits or saves.

- Set `DEEPGRAM_API_KEY` to a [Deepgram](https://console.deepgram.com) key with the **Member** role. A lower role cannot issue browser tokens.
- Audio streams from the browser to Deepgram, and the conversation, including patient details, is processed there. Have consent and a data agreement in place before using real patient data.
- The language button beside it switches between speaking English and speaking Nepali. Replies are always in English, because Deepgram has no Nepali voice.
- The prompt, voice, model and session limits are in `lib/voice/config.ts`.

## File attachments (optional)

Uploads go to any S3-compatible object store. For local development, MinIO works out of the box:

```bash
docker run -p 9000:9000 -p 9001:9001 minio/minio server /data --console-address ":9001"
```

Create a bucket in the MinIO console (http://localhost:9001), then set the `S3_*` variables from `.env.example`. When `S3_PUBLIC_URL` is unset, files are served through the authenticated `/api/files/*` route and the bucket stays private.

## Running locally

Copy [`.env.example`](.env.example) to `.env.local` and fill in the values. A plain `.env`/`.env.local` file is all that is necessary.

> Note: You should not commit your `.env` file or it will expose secrets that will allow others to control access to your various AI and authentication provider accounts.

```bash
pnpm install
pnpm db:migrate # Setup database or apply latest database changes
pnpm dev        # Starts the app and the AI backend; Ctrl+C stops both
```

The app runs on [localhost:3000](http://localhost:3000) and the backend on port 8001. The backend needs its [one-time Python setup](#custom-models--langchain-rag) first. To run only one of them, use `pnpm dev:frontend` or `pnpm dev:backend`.
