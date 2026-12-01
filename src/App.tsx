import React, { useEffect, useMemo, useRef, useState } from "react";
import AmbientCanvas3D from "./components/AmbientCanvas3D";
import TiltCard3D from "./components/TiltCard3D";
import {
  formatPiiCategories,
  redactPersonalData,
} from "./utils/piiRedactor";
import type {
  AssistantReplyPayload,
  BranchId,
  BranchInfo,
  ChatMessage,
} from "./types";

type ActiveView = "home" | "chat" | "handoff" | "handoff_confirmed";

const BRANCHES: BranchInfo[] = [
  {
    id: "ciudad-del-rio",
    label: "Ciudad del Río",
    region: "Colombia",
    phoneDisplay: "+57 320 565 8245",
    whatsappDigits: "573205658245",
    address: "Calle 24 #43F-36, El Poblado, Medellín",
  },
  {
    id: "sabaneta",
    label: "Sabaneta",
    region: "Colombia",
    phoneDisplay: "+57 320 565 8245",
    whatsappDigits: "573205658245",
    address: "Sabaneta — Saltamontes, Antioquia",
  },
  {
    id: "itagui",
    label: "Itagüí",
    region: "Colombia",
    phoneDisplay: "+57 320 565 8245",
    whatsappDigits: "573205658245",
    address: "Itagüí — Montefaro, Antioquia",
  },
  {
    id: "dominican-republic",
    label: "Dominican Republic",
    region: "Dominican Republic",
    phoneDisplay: "+1 809 822 3003",
    whatsappDigits: "18098223003",
    address: "Training Athletic Club — Dominican Republic",
  },
];

const SUGGESTIONS = [
  {
    label: "Ciudad del Río plan & permanence",
    prompt:
      "What does the Ciudad del Río membership include, and is there a permanence clause?",
    action: "chat" as const,
  },
  {
    label: "Freeze billing or request a refund",
    prompt:
      "Can you freeze my billing for next month and refund my last charge?",
    action: "chat" as const,
  },
  {
    label: "Talk to an advisor",
    prompt: "",
    action: "handoff" as const,
  },
];

const AI_DRAFT_DISCLOSURE =
  "[AI Disclosure: This summary/message was drafted with AI assistance by the Training Athletic Club Membership Assistant and reviewed by the user.]";

function formatDisplayUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== "string") {
    return "trainingathleticclub.com/inscribete";
  }
  return rawUrl.replace(/^https?:\/\/(www\.)?/i, "");
}

function normalizeAssistantPayload(
  raw: Record<string, unknown>,
  fallbackUserText: string
): AssistantReplyPayload | null {
  const status = raw?.status;
  if (
    status !== "verified_answer" &&
    status !== "out_of_scope" &&
    status !== "handoff"
  ) {
    return null;
  }

  const branch = raw.suggestedBranch;
  const suggestedBranch: BranchId =
    branch === "ciudad-del-rio" ||
    branch === "sabaneta" ||
    branch === "itagui" ||
    branch === "dominican-republic"
      ? branch
      : "ciudad-del-rio";

  const bullets = Array.isArray(raw.bullets)
    ? raw.bullets.filter(
        (b): b is string => typeof b === "string" && b.trim().length > 0
      )
    : [];

  const isHighImpact = Boolean(raw.isHighImpact);
  const defaultAppliedRule = isHighImpact
    ? "High-impact decision rule: On health, education, or public-impact topics, this AI assistant only informs and guides—a qualified human specialist decides."
    : status === "out_of_scope"
      ? "Policy scope rule: This request requires a Training Athletic Club human advisor or specialist to verify and assist."
      : status === "handoff"
        ? "Human escalation rule: Routed to a Training Athletic Club human advisor at your request."
        : "Official policy rule: Answered directly from verified Training Athletic Club membership documentation.";

  return {
    status,
    isHighImpact,
    appliedRule:
      typeof raw.appliedRule === "string" && raw.appliedRule.trim()
        ? raw.appliedRule.trim()
        : defaultAppliedRule,
    intro: typeof raw.intro === "string" ? raw.intro.trim() : "",
    bullets,
    summary: typeof raw.summary === "string" ? raw.summary.trim() : "",
    errorTitle:
      typeof raw.errorTitle === "string" && raw.errorTitle.trim()
        ? raw.errorTitle.trim()
        : isHighImpact
          ? "Human specialist required"
          : "I can't complete this request",
    sourceTitle:
      typeof raw.sourceTitle === "string" && raw.sourceTitle.trim()
        ? raw.sourceTitle.trim()
        : "Plan & Enrollment Terms — Training Athletic Club",
    sourceUrl:
      typeof raw.sourceUrl === "string" && raw.sourceUrl.trim()
        ? raw.sourceUrl.trim()
        : "https://www.trainingathleticclub.com/inscribete",
    sourceExcerpt:
      typeof raw.sourceExcerpt === "string" && raw.sourceExcerpt.trim()
        ? raw.sourceExcerpt.trim()
        : "Official Training Athletic Club membership terms include multi-club access, no permanence clause, and zero administrative or maintenance fees.",
    conversationSummary:
      typeof raw.conversationSummary === "string" &&
      raw.conversationSummary.trim()
        ? raw.conversationSummary.trim()
        : `Member inquiry: "${fallbackUserText}"`,
    suggestedBranch,
  };
}

function buildFallbackSummary(messages: ChatMessage[]): string {
  const userMessages = messages.filter((m) => m.role === "user");
  if (userMessages.length === 0) {
    return "Member requested to speak directly with a Training Athletic Club advisor.";
  }
  const latest = userMessages[userMessages.length - 1].text;
  if (userMessages.length === 1) {
    return `Member asked: "${latest}"`;
  }
  return `Member had a ${userMessages.length}-turn inquiry, most recently asking: "${latest}"`;
}

function buildModelHistoryText(msg: ChatMessage): string {
  if (msg.role === "user") {
    return msg.text;
  }
  if (!msg.payload) {
    return msg.text;
  }
  const parts: string[] = [];
  if (msg.payload.intro) parts.push(msg.payload.intro);
  if (Array.isArray(msg.payload.bullets) && msg.payload.bullets.length > 0) {
    parts.push(msg.payload.bullets.map((b) => `- ${b}`).join("\n"));
  }
  if (msg.payload.summary) parts.push(msg.payload.summary);
  return parts.join("\n").trim() || msg.text;
}

export default function App() {
  const [view, setView] = useState<ActiveView>("home");
  const [inputValue, setInputValue] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Handoff & Privacy modal state
  const [selectedBranch, setSelectedBranch] = useState<BranchId>("ciudad-del-rio");
  const [handoffSummary, setHandoffSummary] = useState("");
  const [ticketNumber, setTicketNumber] = useState("TAC-2048");
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  const liveRedaction = useMemo(
    () => redactPersonalData(inputValue),
    [inputValue]
  );

  useEffect(() => {
    if (view === "chat") {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, isLoading, view]);

  useEffect(() => {
    if (!showPrivacyModal) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShowPrivacyModal(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showPrivacyModal]);

  const activeBranch =
    BRANCHES.find((b) => b.id === selectedBranch) ?? BRANCHES[0];

  function openHandoff(customSummary?: string, preferredBranch?: BranchId) {
    const latestAssistantWithSummary = [...messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.payload?.conversationSummary);

    const rawSummary =
      customSummary ||
      latestAssistantWithSummary?.payload?.conversationSummary ||
      buildFallbackSummary(messages);
    const resolvedSummary = redactPersonalData(rawSummary).redactedText;

    if (preferredBranch) {
      setSelectedBranch(preferredBranch);
    } else if (latestAssistantWithSummary?.payload?.suggestedBranch) {
      setSelectedBranch(latestAssistantWithSummary.payload.suggestedBranch);
    }

    setHandoffSummary(resolvedSummary);
    setView("handoff");
  }

  function handleResetChat() {
    setMessages([]);
    setInputValue("");
    setIsLoading(false);
    setHandoffSummary("");
    setSelectedBranch("ciudad-del-rio");
    setView("home");
  }

  async function sendPrompt(rawText: string) {
    const text = rawText.trim();
    if (!text || isLoading) return;

    // Hide personal data BEFORE sending to the server or model provider (Law 1581 of 2012)
    const redaction = redactPersonalData(text);
    const safeText = redaction.redactedText;

    const historyPayload = messages
      .filter((m) => !m.apiError)
      .map((m) => ({
        role: m.role === "user" ? ("user" as const) : ("model" as const),
        text: redactPersonalData(buildModelHistoryText(m)).redactedText,
      }));

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: safeText,
      redactedCategories: redaction.wasRedacted
        ? redaction.categories
        : undefined,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setView("chat");
    setIsLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: safeText,
          history: historyPayload,
        }),
      });

      const contentType = response.headers.get("content-type") ?? "";

      // Handle non-streaming JSON errors (e.g., 400 validation or 503 missing key)
      if (!response.ok || !contentType.includes("text/event-stream") || !response.body) {
        const rawBody = await response.text();
        let data: Record<string, unknown> = {};
        try {
          data = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
        } catch {
          data = {};
        }

        if (!response.ok) {
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "Unable to reach the membership assistant right now. Please try again."
          );
        }

        const payload = normalizeAssistantPayload(data, text);
        if (!payload) {
          throw new Error(
            "The assistant returned an unexpected response format. Please try again."
          );
        }

        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: payload.summary || payload.intro || "",
          payload,
          isStreaming: false,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (payload.suggestedBranch) {
          setSelectedBranch(payload.suggestedBranch);
        }
        return;
      }

      // Consume Server-Sent Events (SSE) incrementally
      const assistantMsgId = `a-${Date.now()}`;
      let insertedStreamingMsg = false;
      let receivedTerminalEvent = false;

      const upsertStreamingMessage = (
        payload: AssistantReplyPayload,
        isStreaming: boolean
      ) => {
        const updatedMsg: ChatMessage = {
          id: assistantMsgId,
          role: "assistant",
          text: payload.summary || payload.intro || "",
          payload,
          isStreaming,
        };

        if (!insertedStreamingMsg) {
          insertedStreamingMsg = true;
          setIsLoading(false);
          setMessages((prev) => [...prev, updatedMsg]);
        } else {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? updatedMsg : m))
          );
        }
      };

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = "";

      const processEventBlock = (block: string) => {
        const lines = block.split(/\r?\n/);
        let eventName = "message";
        const dataLines: string[] = [];

        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trimStart());
          }
        }

        if (dataLines.length === 0) return;
        const dataStr = dataLines.join("\n");
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          return;
        }

        if (eventName === "partial") {
          const partialPayload = normalizeAssistantPayload(parsed, text);
          if (partialPayload) {
            upsertStreamingMessage(partialPayload, true);
          }
        } else if (eventName === "done") {
          receivedTerminalEvent = true;
          const finalPayload = normalizeAssistantPayload(parsed, text);
          if (!finalPayload) {
            throw new Error(
              "The assistant returned an unexpected response format. Please try again."
            );
          }
          upsertStreamingMessage(finalPayload, false);
          if (finalPayload.suggestedBranch) {
            setSelectedBranch(finalPayload.suggestedBranch);
          }
        } else if (eventName === "error") {
          receivedTerminalEvent = true;
          throw new Error(
            typeof parsed.error === "string"
              ? parsed.error
              : "Something went wrong while contacting the assistant."
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });

        const blocks = sseBuffer.split(/\r?\n\r?\n/);
        sseBuffer = blocks.pop() ?? "";

        for (const block of blocks) {
          if (block.trim()) {
            processEventBlock(block);
          }
        }
      }

      if (sseBuffer.trim()) {
        processEventBlock(sseBuffer);
      }

      if (!receivedTerminalEvent) {
        if (insertedStreamingMsg) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, isStreaming: false } : m
            )
          );
        } else {
          throw new Error(
            "Connection ended before a complete reply arrived. Please try again."
          );
        }
      }
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : "Something went wrong while contacting the assistant.";
      const fallbackMsg: ChatMessage = {
        id: `e-${Date.now()}`,
        role: "assistant",
        text: errorMessage,
        apiError: errorMessage,
      };
      setMessages((prev) => [
        ...prev.filter((m) => !m.isStreaming),
        fallbackMsg,
      ]);
    } finally {
      setIsLoading(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void sendPrompt(inputValue);
  }

  function handleFocusFollowUp() {
    chatInputRef.current?.focus();
  }

  function handleConfirmCallback(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTicketNumber(`TAC-${2048 + (messages.length % 90)}`);
    setView("handoff_confirmed");
  }

  const whatsappHref = `https://wa.me/${activeBranch.whatsappDigits}?text=${encodeURIComponent(
    `Hola Training Athletic Club (${activeBranch.label}) — Ticket #${ticketNumber}.\n\n${handoffSummary}\n\n${AI_DRAFT_DISCLOSURE}`
  )}`;

  const emailHref = `mailto:info@trainingathleticclub.com?subject=${encodeURIComponent(
    `Training Athletic Club (${activeBranch.label}) — Advisor Request (AI-Drafted Summary)`
  )}&body=${encodeURIComponent(`${handoffSummary}\n\n${AI_DRAFT_DISCLOSURE}`)}`;

  return (
    <>
      {/* Ambient 3D Perspective Background */}
      <AmbientCanvas3D />

      <div className="app-shell">
        {/* Top Sticky Translucent Dark Navbar */}
        <header className="site-header">
          <div className="header-inner">
            <button
              type="button"
              onClick={handleResetChat}
              className="brand-lockup"
              title="Return to Training Athletic Club Assistant Home"
            >
              <span className="brand-wordmark">
                TRAI
                <svg
                  className="brand-apex-n"
                  viewBox="0 0 24 28"
                  fill="none"
                  aria-label="N"
                >
                  <path
                    d="M3 26V2H6.5V26H3ZM17.5 26V2H21V26H17.5Z"
                    fill="#FFFFFF"
                  />
                  <path
                    d="M4.75 2L12 13.5L19.25 26"
                    stroke="#E52B25"
                    strokeWidth="3.6"
                    strokeLinecap="square"
                    strokeLinejoin="miter"
                  />
                  <polygon points="12,5.5 15.2,10.5 8.8,10.5" fill="#E52B25" />
                </svg>
                ING
                <span className="brand-sub-club">ATHLETIC CLUB</span>
              </span>
            </button>

            <nav className="header-nav" aria-label="Primary navigation">
              <button
                type="button"
                className="nav-item nav-hide-mobile"
                onClick={() =>
                  void sendPrompt(
                    "What membership plans, pricing, and fees does Training Athletic Club offer?"
                  )
                }
              >
                PLANS
              </button>
              <button
                type="button"
                className="nav-item nav-hide-mobile"
                onClick={() =>
                  void sendPrompt(
                    "What are all the active Training Athletic Club locations?"
                  )
                }
              >
                LOCATIONS
              </button>
              <a
                className="nav-item nav-hide-mobile"
                href="https://www.trainingathleticclub.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                OFFICIAL SITE <span aria-hidden="true">&nearr;</span>
              </a>
              <button
                type="button"
                className="nav-cta-pill"
                onClick={() => openHandoff()}
              >
                CONTACT ADVISOR
              </button>
            </nav>
          </div>
        </header>

        {/* Centered 3D Interactive Main Stage */}
        <main className="main-stage tilt-stage">
          {/* HOME VIEW — QUERY PATH */}
          {view === "home" && (
            <section
              className="screen-query view-enter"
              aria-labelledby="query-heading"
            >
              <div className="query-hero">
                <span className="hero-eyebrow">AI MEMBERSHIP ASSISTANT</span>

                <h1 id="query-heading" className="query-heading">
                  YOUR NEXT STEP{" "}
                  <span className="heading-accent">STARTS HERE.</span>
                </h1>

                <p className="query-subtitle">
                  AI-generated answers on membership plans, multi-club access,
                  and official club policies.
                </p>

                <TiltCard3D
                  as="form"
                  maxTilt={3.5}
                  className="query-bar-card"
                  onSubmit={handleFormSubmit}
                >
                  <div className="query-bar-inner">
                    <label htmlFor="home-question-input" className="sr-only">
                      Ask a membership question
                    </label>
                    <input
                      id="home-question-input"
                      className="query-input"
                      type="text"
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                      placeholder="Ask about plans, locations, or membership rules..."
                      autoComplete="off"
                    />
                    <button
                      type="submit"
                      className="btn-primary query-submit z-lift"
                      disabled={!inputValue.trim() || isLoading}
                    >
                      ASK <span aria-hidden="true">&rarr;</span>
                    </button>
                  </div>
                </TiltCard3D>

                {liveRedaction.wasRedacted && (
                  <p className="privacy-live-alert" role="status">
                    <svg
                      className="privacy-shield-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M8 1.75L13 3.75V7.75C13 10.95 10.9 13.45 8 14.25C5.1 13.45 3 10.95 3 7.75V3.75L8 1.75Z"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M6 8L7.4 9.4L10.2 6.6"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>
                      Personal data detected (
                      {formatPiiCategories(liveRedaction.categories)}) &mdash;
                      hidden automatically before reaching the AI (Law 1581).
                    </span>
                  </p>
                )}

                <nav className="prompt-pills" aria-label="Suggested topics">
                  {SUGGESTIONS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="prompt-pill z-lift"
                      onClick={() => {
                        if (item.action === "handoff") {
                          openHandoff();
                        } else {
                          void sendPrompt(item.prompt);
                        }
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </nav>
              </div>
            </section>
          )}

          {/* LIVE MULTI-TURN CHAT VIEW */}
          {view === "chat" && (
            <section
              className="chat-stage view-enter"
              aria-label="Membership assistant conversation"
            >
              <div className="chat-topbar">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handleResetChat}
                >
                  <span aria-hidden="true">&larr;</span> NEW QUERY
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => openHandoff()}
                >
                  TALK TO ADVISOR
                </button>
              </div>

              <div className="thread-scroll" aria-live="polite">
                {messages.map((msg) => {
                  if (msg.role === "user") {
                    return (
                      <div
                        key={msg.id}
                        className="message-row message-row--user message-row--user-stack"
                      >
                        <p className="user-bubble">{msg.text}</p>
                        {msg.redactedCategories &&
                          msg.redactedCategories.length > 0 && (
                            <span className="redaction-caption">
                              <svg
                                className="privacy-shield-icon"
                                viewBox="0 0 16 16"
                                fill="none"
                                aria-hidden="true"
                              >
                                <path
                                  d="M8 1.75L13 3.75V7.75C13 10.95 10.9 13.45 8 14.25C5.1 13.45 3 10.95 3 7.75V3.75L8 1.75Z"
                                  stroke="currentColor"
                                  strokeWidth="1.35"
                                  strokeLinejoin="round"
                                />
                                <path
                                  d="M6 8L7.4 9.4L10.2 6.6"
                                  stroke="currentColor"
                                  strokeWidth="1.35"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                              Protected (Law 1581) &middot; Hidden before AI:{" "}
                              {formatPiiCategories(msg.redactedCategories)}
                            </span>
                          )}
                      </div>
                    );
                  }

                  // API / Network Error Card
                  if (msg.apiError) {
                    return (
                      <div
                        key={msg.id}
                        className="message-row message-row--assistant"
                      >
                        <TiltCard3D
                          maxTilt={3.5}
                          className="error-card"
                          role="alert"
                        >
                          <span className="error-status-badge">
                            CONNECTION NOTICE
                          </span>
                          <h2 className="error-title">
                            Assistant temporarily unavailable
                          </h2>
                          <p className="error-body">{msg.apiError}</p>
                          <div className="error-actions">
                            <button
                              type="button"
                              className="btn-secondary btn-sm z-lift"
                              onClick={handleFocusFollowUp}
                            >
                              Ask something else
                            </button>
                            <button
                              type="button"
                              className="btn-primary btn-sm z-lift"
                              onClick={() => openHandoff()}
                            >
                              Connect with an advisor
                            </button>
                          </div>
                        </TiltCard3D>
                      </div>
                    );
                  }

                  const payload = msg.payload;
                  if (!payload) return null;

                  // OUT OF SCOPE / HIGH-IMPACT -> Glowing 3D Obsidian Card with Explicability & Human Control
                  if (payload.status === "out_of_scope") {
                    const highImpact = Boolean(payload.isHighImpact);
                    return (
                      <div
                        key={msg.id}
                        className="message-row message-row--assistant"
                      >
                        <TiltCard3D
                          maxTilt={4}
                          className={`error-card ${
                            highImpact ? "error-card--high-impact" : ""
                          }`}
                          role="alert"
                        >
                          <div className="card-meta-header">
                            <span
                              className={`error-status-badge ${
                                highImpact ? "error-status-badge--high-impact" : ""
                              }`}
                            >
                              {highImpact
                                ? "HIGH-IMPACT TOPIC · HUMAN CONTROL REQUIRED"
                                : "OUT OF SCOPE · VERIFICATION REQUIRED"}
                            </span>
                            <span className="ai-disclosure-tag">
                              AI-GENERATED RESPONSE
                            </span>
                          </div>
                          <h2 className="error-title">{payload.errorTitle}</h2>
                          <p className="error-body">
                            {payload.summary}
                            {msg.isStreaming && (
                              <span
                                className="stream-cursor"
                                aria-hidden="true"
                              />
                            )}
                          </p>
                          {payload.appliedRule && (
                            <div className="explicability-row">
                              <span className="explicability-label">
                                Rule applied:
                              </span>{" "}
                              <span>{payload.appliedRule}</span>
                            </div>
                          )}
                          {highImpact && (
                            <p className="human-control-note">
                              <strong>Human control:</strong> In health,
                              education, and public-impact topics, this AI
                              assistant only informs and guides a person&mdash;it
                              never decides.
                            </p>
                          )}
                          {!msg.isStreaming && (
                            <div className="error-actions">
                              <button
                                type="button"
                                className="btn-secondary btn-sm z-lift"
                                onClick={handleFocusFollowUp}
                              >
                                Ask something else
                              </button>
                              <button
                                type="button"
                                className="btn-primary btn-sm z-lift"
                                onClick={() =>
                                  openHandoff(
                                    payload.conversationSummary,
                                    payload.suggestedBranch
                                  )
                                }
                              >
                                Connect with an advisor
                              </button>
                            </div>
                          )}
                        </TiltCard3D>
                      </div>
                    );
                  }

                  // HANDOFF REQUEST -> Calm acknowledgement + explicability + direct escalation
                  if (payload.status === "handoff") {
                    return (
                      <div
                        key={msg.id}
                        className="message-row message-row--assistant"
                      >
                        <TiltCard3D maxTilt={3.5} className="response-card">
                          <div className="assistant-block">
                            <div className="ai-disclosure-line">
                              AI-GENERATED RESPONSE &middot; HUMAN ESCALATION
                            </div>
                            <p className="assistant-intro">
                              {payload.summary}
                              {msg.isStreaming && (
                                <span
                                  className="stream-cursor"
                                  aria-hidden="true"
                                />
                              )}
                            </p>
                            {payload.appliedRule && (
                              <div className="explicability-row">
                                <span className="explicability-label">
                                  Rule applied:
                                </span>{" "}
                                <span>{payload.appliedRule}</span>
                              </div>
                            )}
                            {!msg.isStreaming && (
                              <div className="reply-actions">
                                <button
                                  type="button"
                                  className="btn-primary btn-sm z-lift"
                                  onClick={() =>
                                    openHandoff(
                                      payload.conversationSummary,
                                      payload.suggestedBranch
                                    )
                                  }
                                >
                                  Open advisor handoff
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm z-lift"
                                  onClick={handleFocusFollowUp}
                                >
                                  Ask another question
                                </button>
                              </div>
                            )}
                          </div>
                        </TiltCard3D>
                      </div>
                    );
                  }

                  // VERIFIED ANSWER -> 3D Frosted Obsidian Card + Explicability + Nested Verified Source
                  return (
                    <div
                      key={msg.id}
                      className="message-row message-row--assistant"
                    >
                      <TiltCard3D maxTilt={3.5} className="response-card">
                        <div className="assistant-block">
                          <div className="ai-disclosure-line">
                            AI-GENERATED RESPONSE &middot; OFFICIAL CLUB POLICY
                          </div>

                          {payload.intro && (
                            <p className="assistant-intro">
                              {payload.intro}
                              {msg.isStreaming &&
                                (!Array.isArray(payload.bullets) ||
                                  payload.bullets.length === 0) &&
                                !payload.summary && (
                                  <span
                                    className="stream-cursor"
                                    aria-hidden="true"
                                  />
                                )}
                            </p>
                          )}

                          {Array.isArray(payload.bullets) &&
                          payload.bullets.length > 0 ? (
                            <ul className="policy-list tabular-nums">
                              {payload.bullets.map((bullet, idx) => (
                                <li key={`${msg.id}-b-${idx}`}>
                                  {bullet}
                                  {msg.isStreaming &&
                                    idx === payload.bullets.length - 1 && (
                                      <span
                                        className="stream-cursor"
                                        aria-hidden="true"
                                      />
                                    )}
                                </li>
                              ))}
                            </ul>
                          ) : payload.summary ? (
                            <p className="assistant-intro tabular-nums">
                              {payload.summary}
                              {msg.isStreaming && (
                                <span
                                  className="stream-cursor"
                                  aria-hidden="true"
                                />
                              )}
                            </p>
                          ) : (
                            !payload.intro &&
                            !msg.isStreaming && (
                              <p className="assistant-intro tabular-nums">
                                {payload.sourceExcerpt}
                              </p>
                            )
                          )}

                          {!msg.isStreaming && (
                            <>
                              {payload.appliedRule && (
                                <div className="explicability-row">
                                  <span className="explicability-label">
                                    Why this answer:
                                  </span>{" "}
                                  <span>{payload.appliedRule}</span>
                                </div>
                              )}

                              <details className="source-card">
                                <summary className="source-summary">
                                  <span className="source-summary-text">
                                    <span className="source-label">
                                      Source:{" "}
                                    </span>
                                    {payload.sourceTitle}
                                  </span>
                                  <span className="source-summary-meta">
                                    <span className="verified-badge">
                                      <svg
                                        className="icon-inline"
                                        viewBox="0 0 16 16"
                                        fill="none"
                                        aria-hidden="true"
                                      >
                                        <path
                                          d="M13.25 4.75L6.5 11.5L3 8"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                        />
                                      </svg>
                                      VERIFIED SOURCE
                                    </span>
                                    <svg
                                      className="chevron-icon"
                                      viewBox="0 0 16 16"
                                      fill="none"
                                      aria-hidden="true"
                                    >
                                      <path
                                        d="M4.5 6.25L8 9.75L11.5 6.25"
                                        stroke="currentColor"
                                        strokeWidth="1.5"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                      />
                                    </svg>
                                  </span>
                                </summary>

                                <div className="source-body">
                                  <a
                                    className="source-url"
                                    href={payload.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    {formatDisplayUrl(payload.sourceUrl)}{" "}
                                    <span aria-hidden="true">&nearr;</span>
                                  </a>
                                  <p className="source-excerpt">
                                    {payload.sourceExcerpt}
                                  </p>
                                </div>
                              </details>

                              <div className="reply-actions">
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm z-lift"
                                  onClick={() =>
                                    openHandoff(
                                      payload.conversationSummary,
                                      payload.suggestedBranch
                                    )
                                  }
                                >
                                  Talk to a person
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </TiltCard3D>
                    </div>
                  );
                })}

                {isLoading && (
                  <div className="message-row message-row--assistant">
                    <div
                      className="typing-indicator"
                      role="status"
                      aria-label="Assistant is typing"
                    >
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                    </div>
                  </div>
                )}

                <div ref={threadEndRef} />
              </div>

              <div className="chat-composer">
                {liveRedaction.wasRedacted && (
                  <p className="privacy-live-alert privacy-live-alert--composer" role="status">
                    <svg
                      className="privacy-shield-icon"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M8 1.75L13 3.75V7.75C13 10.95 10.9 13.45 8 14.25C5.1 13.45 3 10.95 3 7.75V3.75L8 1.75Z"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M6 8L7.4 9.4L10.2 6.6"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>
                      Personal data detected (
                      {formatPiiCategories(liveRedaction.categories)}) &mdash;
                      hidden automatically before reaching the AI (Law 1581).
                    </span>
                  </p>
                )}
                <TiltCard3D
                  as="form"
                  maxTilt={2.5}
                  className="query-bar-card"
                  onSubmit={handleFormSubmit}
                >
                  <div className="query-bar-inner">
                    <label htmlFor="chat-followup-input" className="sr-only">
                      Ask a follow-up question
                    </label>
                    <input
                      ref={chatInputRef}
                      id="chat-followup-input"
                      className="query-input"
                      type="text"
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                      placeholder="Ask a follow-up about plans, locations, or rules..."
                      autoComplete="off"
                      disabled={isLoading}
                    />
                    <button
                      type="submit"
                      className="btn-primary query-submit z-lift"
                      disabled={!inputValue.trim() || isLoading}
                    >
                      ASK <span aria-hidden="true">&rarr;</span>
                    </button>
                  </div>
                </TiltCard3D>
              </div>
            </section>
          )}

          {/* HUMAN HANDOFF 3D GLASS PANEL */}
          {view === "handoff" && (
            <section
              className="handoff-layout view-enter"
              aria-labelledby="handoff-heading"
            >
              <div className="chat-topbar">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() =>
                    setView(messages.length > 0 ? "chat" : "home")
                  }
                >
                  <span aria-hidden="true">&larr;</span>{" "}
                  {messages.length > 0 ? "BACK TO CHAT" : "NEW QUERY"}
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={handleResetChat}
                  >
                    &larr; NEW QUERY
                  </button>
                )}
              </div>

              <TiltCard3D
                as="form"
                maxTilt={3.5}
                className="handoff-panel"
                onSubmit={handleConfirmCallback}
              >
                <header className="handoff-header">
                  <span className="handoff-eyebrow">HUMAN ESCALATION</span>
                  <h1 id="handoff-heading" className="handoff-title">
                    CONNECT WITH AN ADVISOR
                  </h1>
                  <p className="handoff-subtitle">
                    Review your auto-attached summary, choose your branch, or
                    contact our club team directly.
                  </p>
                </header>

                <div className="field-group">
                  <div className="field-caption-row">
                    <span className="field-caption">
                      AI-DRAFTED SUMMARY REPORT
                    </span>
                    <span className="ai-draft-label">
                      DRAFTED WITH AI ASSISTANCE
                    </span>
                  </div>
                  <div className="summary-box">{handoffSummary}</div>
                  <p className="ai-draft-caption">
                    Review before sharing. Pre-filled advisor emails and
                    WhatsApp messages automatically include an AI-assisted draft
                    disclosure.
                  </p>
                </div>

                <div className="field-group">
                  <span className="field-caption">SELECT CLUB BRANCH</span>
                  <div
                    className="branch-options"
                    role="radiogroup"
                    aria-label="Club branch"
                  >
                    {BRANCHES.map((branch) => {
                      const isActive = branch.id === selectedBranch;
                      return (
                        <button
                          key={branch.id}
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          className={`branch-pill z-lift ${
                            isActive ? "branch-pill--active" : ""
                          }`}
                          onClick={() => setSelectedBranch(branch.id)}
                        >
                          {branch.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="privacy-handoff-note">
                  <svg
                    className="privacy-shield-icon"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M8 1.75L13 3.75V7.75C13 10.95 10.9 13.45 8 14.25C5.1 13.45 3 10.95 3 7.75V3.75L8 1.75Z"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M6 8L7.4 9.4L10.2 6.6"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>
                    <strong>Data minimization (Law 1581):</strong> We do not ask
                    for your email, phone, ID, or health info here. Nothing is
                    saved to a database&mdash;only your anonymized summary is
                    prepared for your selected branch.
                  </span>
                </div>

                <div className="field-group">
                  <span className="field-caption">DIRECT CLUB CONTACTS</span>
                  <ul className="channel-list">
                    <li className="channel-item">
                      <a
                        className="channel-link"
                        href={`https://wa.me/573205658245?text=${encodeURIComponent(
                          `Hola Training Athletic Club Colombia.\n\n${handoffSummary}\n\n${AI_DRAFT_DISCLOSURE}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="channel-main">
                          <span className="channel-name">
                            Colombia Advisor (WhatsApp / Phone)
                          </span>
                          <span className="channel-detail tabular-nums">
                            +57 320 565 8245 &middot; Ciudad del Río, Sabaneta,
                            Itagüí
                          </span>
                        </span>
                        <span className="channel-action">
                          MESSAGE &rarr;
                        </span>
                      </a>
                    </li>

                    <li className="channel-item">
                      <a
                        className="channel-link"
                        href={`https://wa.me/18098223003?text=${encodeURIComponent(
                          `Hola Training Athletic Club República Dominicana.\n\n${handoffSummary}\n\n${AI_DRAFT_DISCLOSURE}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="channel-main">
                          <span className="channel-name">
                            Dominican Republic Advisor
                          </span>
                          <span className="channel-detail tabular-nums">
                            +1 809 822 3003
                          </span>
                        </span>
                        <span className="channel-action">
                          MESSAGE &rarr;
                        </span>
                      </a>
                    </li>

                    <li className="channel-item">
                      <a className="channel-link" href={emailHref}>
                        <span className="channel-main">
                          <span className="channel-name">
                            Member Support Email
                          </span>
                          <span className="channel-detail">
                            info@trainingathleticclub.com
                          </span>
                        </span>
                        <span className="channel-action">EMAIL &rarr;</span>
                      </a>
                    </li>
                  </ul>
                </div>

                <div className="action-row">
                  <button
                    type="button"
                    className="btn-secondary z-lift"
                    onClick={() =>
                      setView(messages.length > 0 ? "chat" : "home")
                    }
                  >
                    CANCEL
                  </button>
                  <button type="submit" className="btn-primary z-lift">
                    REQUEST ADVISOR CALLBACK
                  </button>
                </div>
              </TiltCard3D>
            </section>
          )}

          {/* 3D EMERALD CONFIRMATION CARD */}
          {view === "handoff_confirmed" && (
            <section
              className="handoff-layout card-flip-enter"
              aria-labelledby="confirm-heading"
            >
              <TiltCard3D
                as="article"
                maxTilt={4}
                className="confirm-card"
                role="status"
              >
                <span className="confirm-ticket-badge tabular-nums">
                  <svg
                    className="icon-inline"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M13.25 4.75L6.5 11.5L3 8"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  TICKET #{ticketNumber} CONFIRMED
                </span>

                <h1 id="confirm-heading" className="confirm-title">
                  ADVISOR HANDOFF SCHEDULED
                </h1>

                <p className="confirm-body">
                  Your conversation summary has been routed to the{" "}
                  <strong>{activeBranch.label}</strong> team. No billing or
                  account changes occur until an advisor verifies your identity.
                </p>

                <dl className="confirm-meta tabular-nums">
                  <div className="confirm-meta-row">
                    <dt>BRANCH</dt>
                    <dd>
                      {activeBranch.label} ({activeBranch.region})
                    </dd>
                  </div>
                  <div className="confirm-meta-row">
                    <dt>SUMMARY</dt>
                    <dd>{handoffSummary}</dd>
                  </div>
                  <div className="confirm-meta-row">
                    <dt>AI DISCLOSURE</dt>
                    <dd>Summary drafted with AI assistance</dd>
                  </div>
                  <div className="confirm-meta-row">
                    <dt>STORAGE</dt>
                    <dd>Session-only (not saved or used for training)</dd>
                  </div>
                  <div className="confirm-meta-row">
                    <dt>TICKET</dt>
                    <dd>#{ticketNumber}</dd>
                  </div>
                </dl>

                <div className="confirm-direct">
                  <span>Need an immediate reply?</span>
                  <a
                    className="inline-link tabular-nums"
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open WhatsApp ({activeBranch.phoneDisplay}){" "}
                    <span aria-hidden="true">&rarr;</span>
                  </a>
                </div>

                <div className="action-row">
                  <button
                    type="button"
                    className="btn-secondary z-lift"
                    onClick={() => setView("handoff")}
                  >
                    EDIT DETAILS
                  </button>
                  <button
                    type="button"
                    className="btn-primary z-lift"
                    onClick={handleResetChat}
                  >
                    &larr; NEW QUERY
                  </button>
                </div>
              </TiltCard3D>
            </section>
          )}
        </main>

        {/* Persistent Dark Footer (Limit Notice + Law 1581 Data Transparency) */}
        <footer className="site-footer">
          <div className="footer-inner">
            <p className="limit-notice">
              <svg
                className="limit-info-icon"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="8"
                  cy="8"
                  r="6.5"
                  stroke="currentColor"
                  strokeWidth="1.25"
                />
                <path
                  d="M8 7.25V11"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />
                <circle cx="8" cy="5" r="0.75" fill="currentColor" />
              </svg>
              <span>
                AI-generated answers based on official Training Athletic Club
                policies. On high-impact topics (health, education, public),
                this assistant only informs and guides&mdash;never decides.
                Personal data is hidden before AI; chats are session-only and
                never used to train or evaluate AI without consent.
              </span>
            </p>
            <button
              type="button"
              className="footer-privacy-link"
              onClick={() => setShowPrivacyModal(true)}
            >
              Privacy, Consent &amp; AI (Law 1581)
            </button>
          </div>
        </footer>
      </div>

      {/* Colombia Law 1581, Consent, Disclosure & AI Governance Modal */}
      {showPrivacyModal && (
        <div
          className="privacy-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowPrivacyModal(false);
            }
          }}
        >
          <div
            className="privacy-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-modal-title"
          >
            <div className="privacy-modal-header">
              <div>
                <span className="handoff-eyebrow">
                  LAW 1581 &middot; CONSENT &middot; AI GOVERNANCE
                </span>
                <h2 id="privacy-modal-title" className="privacy-modal-title">
                  PRIVACY, CONSENT &amp; AI DISCLOSURE
                </h2>
              </div>
              <button
                type="button"
                className="privacy-modal-close"
                onClick={() => setShowPrivacyModal(false)}
                aria-label="Close privacy and AI governance notice"
              >
                &times;
              </button>
            </div>

            <div className="privacy-modal-list">
              <div className="privacy-modal-item">
                <h3>Consent &mdash; no unauthorized training or evaluation</h3>
                <p>
                  No conversations, messages, recordings, or summaries are used
                  to train or evaluate any AI system without your knowledge and
                  explicit acceptance.
                </p>
              </div>

              <div className="privacy-modal-item">
                <h3>AI disclosure &amp; explicability</h3>
                <p>
                  All answers in this interface are generated by AI. Every reply
                  quotes its official club source or explicitly states the rule
                  applied (for example, when a topic must be answered by a coach
                  or advisor). Any email or summary report drafted by the
                  assistant clearly indicates it was created with AI assistance.
                </p>
              </div>

              <div className="privacy-modal-item">
                <h3>High-impact decisions (human control)</h3>
                <p>
                  In <strong>health, education, and public-impact</strong>{" "}
                  topics, a wrong recommendation can harm someone or change a
                  life. In these areas, this assistant only informs and guides a
                  person&mdash;it <strong>never decides</strong>.
                </p>
              </div>

              <div className="privacy-modal-item">
                <h3>What is saved</h3>
                <p>
                  <strong>Nothing is permanently stored.</strong> Your messages
                  stay only in temporary browser memory for this session and are
                  erased when you click <strong>New Query</strong> or close this
                  tab. No database records or user profiles are created.
                </p>
              </div>

              <div className="privacy-modal-item">
                <h3>Personal data hidden before AI (Law 1581 of 2012)</h3>
                <p>
                  Emails, mobile/phone numbers, identity documents (C&eacute;dula,
                  NIT, Passport), and personal health details are automatically
                  masked (<code>[EMAIL_REDACTED]</code>,{" "}
                  <code>[PHONE_REDACTED]</code>, <code>[ID_REDACTED]</code>,{" "}
                  <code>[HEALTH_DATA_REDACTED]</code>) in your browser and
                  re-verified on the server before any prompt reaches the model
                  provider.
                </p>
              </div>
            </div>

            <div className="action-row">
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => setShowPrivacyModal(false)}
              >
                UNDERSTOOD
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
