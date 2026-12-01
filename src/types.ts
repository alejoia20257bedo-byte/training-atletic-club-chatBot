import type { PiiCategory } from "./utils/piiRedactor";

export type AssistantStatus = "verified_answer" | "out_of_scope" | "handoff";

export type BranchId =
  | "ciudad-del-rio"
  | "sabaneta"
  | "itagui"
  | "dominican-republic";

export interface BranchInfo {
  id: BranchId;
  label: string;
  region: "Colombia" | "Dominican Republic";
  phoneDisplay: string;
  whatsappDigits: string;
  address: string;
}

export interface AssistantReplyPayload {
  status: AssistantStatus;
  isHighImpact: boolean;
  appliedRule: string;
  intro: string;
  bullets: string[];
  summary: string;
  errorTitle: string;
  sourceTitle: string;
  sourceUrl: string;
  sourceExcerpt: string;
  conversationSummary: string;
  suggestedBranch: BranchId;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  payload?: AssistantReplyPayload;
  isStreaming?: boolean;
  redactedCategories?: PiiCategory[];
  apiError?: string;
}
