# Training Athletic Club (TAC) Membership Assistant

An AI-powered membership assistant chatbot for **Training Athletic Club**, built with React, Vite, Tailwind CSS, and an Express backend. It answers membership questions from an approved knowledge base (locations, plans, pricing, amenities, and contacts), routes out-of-scope or human-advisor requests, and redacts personal data (emails, phone numbers, IDs, and health data) before sending prompts to the LLM.

## Tech Stack & Libraries

- **Frontend:** React 19, Vite, Tailwind CSS v4, `lucide-react`, `motion`
- **Backend:** Express (`server.ts`), `dotenv`, `tsx`
- **AI Providers:** OpenRouter API (primary, defaults to `openai/gpt-4o-mini` with `openrouter/free` fallback) and `@google/genai` (optional Gemini fallback)
- **Language:** TypeScript

## Prerequisites

- **Node.js** (v20 or higher recommended)
- **npm** (or **bun**)

## Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/alejoia20257bedo-byte/training-atletic-club-chatBot.git
   cd training-atletic-club-chatBot
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Configure environment variables:
   Copy `.env.example` to `.env` and fill in your API key(s):
   ```bash
   cp .env.example .env
   ```

   | Variable | Description |
   | --- | --- |
   | `OPENROUTER_API_KEY` | Primary API key for [OpenRouter](https://openrouter.ai/keys) |
   | `OPENROUTER_MODEL` | Optional OpenRouter model slug (defaults to `openai/gpt-4o-mini`) |
   | `GEMINI_API_KEY` | Optional fallback key used if `OPENROUTER_API_KEY` is not set |
   | `APP_URL` | App URL sent as `HTTP-Referer` to OpenRouter (defaults to `http://localhost:3000`) |
   | `PORT` | Optional server port (defaults to `3000`) |

## Running the Project

- **Development (Express + Vite):**
  ```bash
  npm run dev
  ```
  Starts the server at `http://localhost:3000`.

- **Typecheck:**
  ```bash
  npm run lint
  ```

- **Production build:**
  ```bash
  npm run build
  npm start
  ```

## Deployment (GitHub Pages)

The repository includes a GitHub Actions workflow at [.github/workflows/deploy.yml](.github/workflows/deploy.yml) that builds the static frontend (`dist/`) and deploys it to GitHub Pages on every push to `main`.

> **Note:** GitHub Pages only hosts static files and cannot run `server.ts`. To use backend `/api/...` endpoints in production, host `server.ts` on a Node.js platform (such as Render, Railway, or Cloud Run).
