import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { redactPersonalData } from "./src/utils/piiRedactor";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = "gemini-3.1-flash-lite";
const FALLBACK_MODEL = "gemini-4-hydrogen";

const SYSTEM_INSTRUCTION = `You are the official Training Athletic Club (TAC) Membership Assistant.
Answer strictly using ONLY the approved knowledge base below. Never invent policies, prices, schedules, phone numbers, promotions, or amenities not listed here.

APPROVED KNOWLEDGE BASE:
- Multi-club access: Included across active locations.
  * Colombia: Ciudad del Río (El Poblado, Calle 24 #43F-36), Sabaneta (Saltamontes), Itagüí (Montefaro).
  * Dominican Republic: Active Training Athletic Club clubs.
- Permanence clause: No permanence / lock-in clause ("Sin cláusula de permanencia").
- Admin & maintenance fees: None ($0 administrative or maintenance fees).
- Automatic debit plan (Ciudad del Río): Promotional $99,000 COP/month (12 months) vs. $140,000 COP/month regular.
- Amenities: Showers, lockers/bathrooms, and water stations.
- Official source URL: https://www.trainingathleticclub.com/inscribete (use https://www.trainingathleticclub.com/inscribete?sede=ciudad-del-rio when specifically answering about Ciudad del Río).
- Human advisor contacts: Colombia +57 320 565 8245, Dominican Republic +1 809 822 3003, Email info@trainingathleticclub.com.

CLASSIFICATION RULES:
1. "verified_answer": For any question answered by the knowledge base (locations, plans, pricing, permanence, fees, multi-club access, amenities, enrollment, contacts). Keep answers concise: short 1-sentence "intro" + max 4 short "bullets", OR 2–3 short sentences in "summary". Always fill "sourceTitle", "sourceUrl", and a 1-sentence "sourceExcerpt".
2. "out_of_scope": For freezing billing, refunds, canceling automatic debit, payments, account checks, medical/workout/health advice, or anything not in the knowledge base. Fill "errorTitle" (short, calm) and "summary" (1–2 calm sentences explaining the limit). Set "bullets" to [].
3. "handoff": When the user explicitly asks to speak with a human advisor. Fill "summary" (1–2 short sentences) and set "bullets" to [].

PRIVACY & DATA MINIMIZATION RULES (COLOMBIA LAW 1581 OF 2012):
- NEVER ask the user for personal data you do not need (never request full name, email address, phone number, cédula/ID document, payment/card details, or medical/health information).
- Sensitive data is masked before reaching you as [EMAIL_REDACTED], [PHONE_REDACTED], [ID_REDACTED], or [HEALTH_DATA_REDACTED]. NEVER ask the user to repeat redacted personal or health data.
- Keep "conversationSummary" strictly anonymized — NEVER include personal identifiers or health disclosures.

EXPLICABILITY & HIGH-IMPACT HUMAN CONTROL RULES:
- Every response MUST include a concise, plain-language "appliedRule" (1 short sentence) explaining WHY you answered or routed this way — never leave the user guessing.
  * For "verified_answer": cite the exact policy basis (e.g., "Matched official Training Athletic Club Ciudad del Río enrollment terms" or "Matched official Training Athletic Club active locations directory").
  * For billing/account "out_of_scope": state the rule clearly (e.g., "Policy rule: Billing freezes, debit cancellations, and refunds require identity verification by a club advisor.").
  * For "handoff": state the rule clearly (e.g., "Human control rule: Connecting you directly with a Training Athletic Club advisor.").
- HIGH-IMPACT DECISIONS (HEALTH, EDUCATION, PUBLIC):
  * For ANY topic involving health, injuries, medical conditions, nutrition/workout prescriptions, [HEALTH_DATA_REDACTED], education/grading/program eligibility, or public-impact decisions:
    - Set "isHighImpact": true and "status": "out_of_scope".
    - The assistant ONLY informs and guides a person; it NEVER decides, diagnoses, or prescribes.
    - Set "appliedRule" explicitly naming the human specialist (e.g., "High-impact rule (Health): This topic is answered by a certified coach or healthcare professional — the assistant informs and guides, never decides.").
    - Set "errorTitle" calmly (e.g., "Guided to a qualified specialist") and "summary" to 1–2 short sentences guiding the user to a certified coach, healthcare professional, or appropriate human authority.
  * For non-high-impact topics, set "isHighImpact": false.

Always match the user's language (English or Spanish), include a 1-sentence anonymized "conversationSummary" for advisor handoff, and set "suggestedBranch" to one of "ciudad-del-rio", "sabaneta", "itagui", or "dominican-republic" (default "ciudad-del-rio").`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    status: {
      type: Type.STRING,
      enum: ["verified_answer", "out_of_scope", "handoff"],
    },
    isHighImpact: { type: Type.BOOLEAN },
    appliedRule: { type: Type.STRING },
    errorTitle: { type: Type.STRING },
    intro: { type: Type.STRING },
    bullets: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    summary: { type: Type.STRING },
    sourceTitle: { type: Type.STRING },
    sourceUrl: { type: Type.STRING },
    sourceExcerpt: { type: Type.STRING },
    conversationSummary: { type: Type.STRING },
    suggestedBranch: {
      type: Type.STRING,
      enum: ["ciudad-del-rio", "sabaneta", "itagui", "dominican-republic"],
    },
  },
  propertyOrdering: [
    "status",
    "isHighImpact",
    "appliedRule",
    "errorTitle",
    "intro",
    "bullets",
    "summary",
    "sourceTitle",
    "sourceUrl",
    "sourceExcerpt",
    "conversationSummary",
    "suggestedBranch",
  ],
  required: [
    "status",
    "isHighImpact",
    "appliedRule",
    "errorTitle",
    "intro",
    "bullets",
    "summary",
    "sourceTitle",
    "sourceUrl",
    "sourceExcerpt",
    "conversationSummary",
    "suggestedBranch",
  ],
};

interface HistoryTurn {
  role: "user" | "model";
  text: string;
}

interface RawParsedReply {
  status?: string;
  isHighImpact?: boolean;
  appliedRule?: string;
  intro?: string;
  bullets?: string[];
  summary?: string;
  errorTitle?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  sourceExcerpt?: string;
  conversationSummary?: string;
  suggestedBranch?: string;
}

function getGenAIClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractReadableError(err: unknown): { status: number; message: string } {
  let status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : 500;
  let message =
    err instanceof Error ? err.message : "Failed to reach the assistant service.";

  for (let depth = 0; depth < 3; depth++) {
    const trimmed = message.trim();
    const jsonStart = trimmed.indexOf("{");
    if (jsonStart === -1) break;
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        code?: unknown;
        message?: unknown;
        error?: { code?: unknown; message?: unknown };
      };
      const innerCode = parsed?.error?.code ?? parsed?.code;
      if (typeof innerCode === "number" && innerCode >= 400 && innerCode < 600) {
        status = innerCode;
      }
      const innerMsg = parsed?.error?.message ?? parsed?.message;
      if (typeof innerMsg === "string" && innerMsg.trim()) {
        message = innerMsg.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  return {
    status: status >= 400 && status < 600 ? status : 500,
    message,
  };
}

/**
 * Reads a JSON string starting at the opening quote index.
 * Gracefully handles incomplete trailing strings/escapes during streaming.
 */
function readPartialJsonString(
  src: string,
  quoteIdx: number
): { value: string; nextIdx: number; closed: boolean } {
  let out = "";
  let i = quoteIdx + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"') {
      return { value: out, nextIdx: i + 1, closed: true };
    }
    if (ch === "\\") {
      if (i + 1 >= src.length) {
        return { value: out, nextIdx: src.length, closed: false };
      }
      const next = src[i + 1];
      if (next === '"') {
        out += '"';
        i += 2;
      } else if (next === "\\") {
        out += "\\";
        i += 2;
      } else if (next === "/") {
        out += "/";
        i += 2;
      } else if (next === "n") {
        out += "\n";
        i += 2;
      } else if (next === "r") {
        out += "\r";
        i += 2;
      } else if (next === "t") {
        out += "\t";
        i += 2;
      } else if (next === "b") {
        out += "\b";
        i += 2;
      } else if (next === "f") {
        out += "\f";
        i += 2;
      } else if (next === "u") {
        if (i + 6 > src.length) {
          return { value: out, nextIdx: src.length, closed: false };
        }
        const hex = src.slice(i + 2, i + 6);
        const code = Number.parseInt(hex, 16);
        if (!Number.isNaN(code)) {
          out += String.fromCharCode(code);
        }
        i += 6;
      } else {
        out += next;
        i += 2;
      }
    } else {
      out += ch;
      i += 1;
    }
  }
  return { value: out, nextIdx: src.length, closed: false };
}

function skipWhitespace(src: string, idx: number): number {
  let i = idx;
  while (i < src.length && /\s/.test(src[i])) i++;
  return i;
}

/**
 * Incrementally extracts top-level string and string-array fields from an
 * incomplete JSON object while Gemini streams chunks.
 */
function extractPartialReply(raw: string): RawParsedReply {
  const result: RawParsedReply = {};
  const start = raw.indexOf("{");
  if (start === -1) return result;

  let i = start + 1;
  while (i < raw.length) {
    i = skipWhitespace(raw, i);
    if (i >= raw.length || raw[i] === "}") break;
    if (raw[i] === ",") {
      i++;
      continue;
    }
    if (raw[i] !== '"') break;

    const keyRead = readPartialJsonString(raw, i);
    if (!keyRead.closed) break;
    const key = keyRead.value;
    i = skipWhitespace(raw, keyRead.nextIdx);
    if (i >= raw.length || raw[i] !== ":") break;
    i = skipWhitespace(raw, i + 1);
    if (i >= raw.length) break;

    if (raw[i] === '"') {
      const valRead = readPartialJsonString(raw, i);
      (result as Record<string, unknown>)[key] = valRead.value;
      if (!valRead.closed) break;
      i = valRead.nextIdx;
    } else if (raw[i] === "[") {
      i++;
      const arr: string[] = [];
      while (i < raw.length) {
        i = skipWhitespace(raw, i);
        if (i >= raw.length) break;
        if (raw[i] === "]") {
          i++;
          break;
        }
        if (raw[i] === ",") {
          i++;
          continue;
        }
        if (raw[i] !== '"') break;
        const itemRead = readPartialJsonString(raw, i);
        if (itemRead.value.length > 0) {
          arr.push(itemRead.value);
        }
        i = itemRead.nextIdx;
        if (!itemRead.closed) break;
      }
      (result as Record<string, unknown>)[key] = arr;
    } else if (raw.startsWith("true", i)) {
      (result as Record<string, unknown>)[key] = true;
      i += 4;
    } else if (raw.startsWith("false", i)) {
      (result as Record<string, unknown>)[key] = false;
      i += 5;
    } else {
      break;
    }
  }

  return result;
}

function normalizeReply(parsed: RawParsedReply, trimmedMessage: string) {
  const validStatus =
    parsed.status === "verified_answer" ||
    parsed.status === "out_of_scope" ||
    parsed.status === "handoff"
      ? parsed.status
      : "out_of_scope";

  const validBranch =
    parsed.suggestedBranch === "ciudad-del-rio" ||
    parsed.suggestedBranch === "sabaneta" ||
    parsed.suggestedBranch === "itagui" ||
    parsed.suggestedBranch === "dominican-republic"
      ? parsed.suggestedBranch
      : "ciudad-del-rio";

  const safeSourceUrl =
    typeof parsed.sourceUrl === "string" &&
    parsed.sourceUrl.includes("trainingathleticclub.com/inscribete")
      ? parsed.sourceUrl.startsWith("http")
        ? parsed.sourceUrl
        : `https://www.${parsed.sourceUrl}`
      : "https://www.trainingathleticclub.com/inscribete";

  const isHighImpact = Boolean(parsed.isHighImpact);

  const defaultRule =
    validStatus === "verified_answer"
      ? "Grounded directly in official Training Athletic Club policy terms."
      : isHighImpact
        ? "High-impact guardrail: Answered by a qualified coach or specialist — this assistant informs and guides, never decides."
        : validStatus === "handoff"
          ? "Human control rule: Escalated to a Training Athletic Club advisor."
          : "Policy boundary rule: Requests requiring account verification or outside published club terms are handled by a human advisor.";

  return {
    status: validStatus,
    isHighImpact,
    appliedRule:
      typeof parsed.appliedRule === "string" && parsed.appliedRule.trim()
        ? parsed.appliedRule.trim()
        : defaultRule,
    intro: typeof parsed.intro === "string" ? parsed.intro.trim() : "",
    bullets: Array.isArray(parsed.bullets)
      ? parsed.bullets
          .filter((b): b is string => typeof b === "string" && b.trim().length > 0)
          .slice(0, 4)
      : [],
    summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "",
    errorTitle:
      typeof parsed.errorTitle === "string" && parsed.errorTitle.trim()
        ? parsed.errorTitle.trim()
        : isHighImpact
          ? "Guided to a qualified specialist"
          : "I can't complete this request",
    sourceTitle:
      typeof parsed.sourceTitle === "string" && parsed.sourceTitle.trim()
        ? parsed.sourceTitle.trim()
        : "Plan & Enrollment Terms — Training Athletic Club",
    sourceUrl: safeSourceUrl,
    sourceExcerpt:
      typeof parsed.sourceExcerpt === "string" && parsed.sourceExcerpt.trim()
        ? parsed.sourceExcerpt.trim()
        : "Official Training Athletic Club membership terms include multi-club access, no permanence clause, and zero administrative or maintenance fees.",
    conversationSummary:
      typeof parsed.conversationSummary === "string" &&
      parsed.conversationSummary.trim()
        ? parsed.conversationSummary.trim()
        : `Member inquiry: "${trimmedMessage}"`,
    suggestedBranch: validBranch,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "64kb" }));

  app.post("/api/chat", async (req, res) => {
    const { message, history } = req.body as {
      message?: unknown;
      history?: unknown;
    };

    if (typeof message !== "string" || message.trim().length === 0) {
      return res.status(400).json({ error: "Please enter a question to ask." });
    }

    const rawMessage = message.trim().slice(0, 1200);
    const { redactedText: trimmedMessage } = redactPersonalData(rawMessage);
    const sanitizedHistory: HistoryTurn[] = Array.isArray(history)
      ? history
          .filter(
            (turn): turn is HistoryTurn =>
              typeof turn === "object" &&
              turn !== null &&
              ((turn as HistoryTurn).role === "user" ||
                (turn as HistoryTurn).role === "model") &&
              typeof (turn as HistoryTurn).text === "string" &&
              (turn as HistoryTurn).text.trim().length > 0
          )
          .slice(-16)
          .map((turn) => ({
            role: turn.role,
            text: redactPersonalData(turn.text.trim().slice(0, 1500)).redactedText,
          }))
      : [];

    const ai = getGenAIClient();
    if (!ai) {
      return res.status(503).json({
        error:
          "Gemini API key is not configured on the server. Please check Settings > Secrets.",
      });
    }

    const contents = [
      ...sanitizedHistory.map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text }],
      })),
      {
        role: "user",
        parts: [{ text: trimmedMessage }],
      },
    ];

    // Configure Server-Sent Events (SSE) with proxy buffering disabled
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    let clientClosed = false;
    res.on("close", () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    const sendEvent = (event: string, data: unknown) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const runModelStream = async (
      model: string,
      thinkingLevel: ThinkingLevel
    ): Promise<string> => {
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel },
        },
      });

      let fullText = "";
      let lastSignature = "";

      for await (const chunk of stream) {
        if (clientClosed) break;
        const delta = chunk.text ?? "";
        if (!delta) continue;
        fullText += delta;

        const partial = extractPartialReply(fullText);
        const hasStatus =
          partial.status === "verified_answer" ||
          partial.status === "out_of_scope" ||
          partial.status === "handoff";
        const hasVisibleContent = Boolean(
          partial.intro ||
            (Array.isArray(partial.bullets) && partial.bullets.length > 0) ||
            partial.summary ||
            partial.errorTitle
        );

        if (hasStatus && hasVisibleContent) {
          const snapshot = {
            status: partial.status,
            isHighImpact: Boolean(partial.isHighImpact),
            appliedRule: partial.appliedRule ?? "",
            intro: partial.intro ?? "",
            bullets: Array.isArray(partial.bullets)
              ? partial.bullets.slice(0, 4)
              : [],
            summary: partial.summary ?? "",
            errorTitle: partial.errorTitle ?? "",
          };
          const sig = JSON.stringify(snapshot);
          if (sig !== lastSignature) {
            lastSignature = sig;
            sendEvent("partial", snapshot);
          }
        }
      }

      return fullText;
    };

    try {
      let fullText = "";
      try {
        fullText = await runModelStream(MODEL_NAME, ThinkingLevel.MINIMAL);
      } catch (primaryErr: unknown) {
        const { status } = extractReadableError(primaryErr);
        if ((status === 503 || status === 504 || status === 429) && !clientClosed) {
          fullText = await runModelStream(FALLBACK_MODEL, ThinkingLevel.LOW);
        } else {
          throw primaryErr;
        }
      }

      if (clientClosed) {
        if (!res.writableEnded) res.end();
        return;
      }

      const cleaned = fullText
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();

      if (!cleaned) {
        sendEvent("error", {
          error: "Received an empty response from the assistant. Please try again.",
        });
        res.end();
        return;
      }

      let parsed: RawParsedReply;
      try {
        parsed = JSON.parse(cleaned) as RawParsedReply;
      } catch {
        parsed = extractPartialReply(cleaned);
      }

      const normalized = normalizeReply(parsed, trimmedMessage);
      normalized.conversationSummary = redactPersonalData(
        normalized.conversationSummary
      ).redactedText;
      sendEvent("done", normalized);
      res.end();
    } catch (err: unknown) {
      console.error("Gemini streaming /api/chat error:", err);
      const { message: errMessage } = extractReadableError(err);
      sendEvent("error", { error: errMessage });
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Training Athletic Club Assistant running on http://localhost:${PORT}`);
  });
}

startServer();
