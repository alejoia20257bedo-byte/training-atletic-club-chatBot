export type PiiCategory = "email" | "phone" | "id" | "health";

export interface RedactionResult {
  redactedText: string;
  wasRedacted: boolean;
  categories: PiiCategory[];
  count: number;
}

const PUBLIC_EMAILS = new Set(["info@trainingathleticclub.com"]);
const PUBLIC_PHONE_DIGITS = new Set([
  "573205658245",
  "3205658245",
  "18098223003",
  "8098223003",
]);

const CATEGORY_LABELS: Record<PiiCategory, string> = {
  email: "Email",
  phone: "Phone number",
  id: "Identity document",
  health: "Health info",
};

export function formatPiiCategories(categories: PiiCategory[]): string {
  return categories.map((c) => CATEGORY_LABELS[c]).join(", ");
}

/**
 * Masks personal and sensitive data (emails, phone numbers, Colombian/international
 * identity documents, and personal health details) before text leaves the client or
 * reaches the AI model provider, in alignment with Colombia Law 1581 of 2012.
 */
export function redactPersonalData(input: string): RedactionResult {
  if (!input) {
    return { redactedText: "", wasRedacted: false, categories: [], count: 0 };
  }

  let text = input;
  const found = new Set<PiiCategory>();
  let count = 0;

  // 1. Emails (preserving official TAC public support email)
  text = text.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    (match) => {
      if (PUBLIC_EMAILS.has(match.toLowerCase())) {
        return match;
      }
      found.add("email");
      count += 1;
      return "[EMAIL_REDACTED]";
    }
  );

  // 2. Explicit identity documents (Cédula, C.C., C.E., NIT, Pasaporte, DNI, ID #)
  text = text.replace(
    /\b(c[eé]dula(?:\s+de\s+(?:ciudadan[ií]a|extranjer[ií]a))?|c\.?\s*c\.?|c\.?\s*e\.?|nit|pasaporte|passport|documento(?:\s+de\s+identidad)?|identificaci[oó]n|dni|id(?:\s*(?:number|num|no\.?))?)\s*(?:es|is|:|#|-)?\s*([A-Z]{0,3}\d[\d.\-\s]{4,14}\d)\b/gi,
    (match, label: string, docNum: string) => {
      const digits = docNum.replace(/\D/g, "");
      if (digits.length < 5) return match;
      found.add("id");
      count += 1;
      return `${label} [ID_REDACTED]`;
    }
  );

  // 3. Phone & mobile numbers (Colombia +57 / 3xx, DR +1 809/829/849, international)
  // Avoids COP currency amounts (e.g., $99,000 / $140,000) and public TAC numbers.
  text = text.replace(
    /(?<!\$)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g,
    (match) => {
      const digits = match.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15) return match;
      if (PUBLIC_PHONE_DIGITS.has(digits)) return match;
      found.add("phone");
      count += 1;
      return "[PHONE_REDACTED]";
    }
  );

  // 4. Standalone Colombian-formatted identity numbers (e.g. 1.037.624.512 or 71.234.567)
  text = text.replace(
    /(?<!\$)\b\d{1,2}\.\d{3}\.\d{3}(?:\.\d{1,3})?\b/g,
    (match) => {
      found.add("id");
      count += 1;
      return "[ID_REDACTED]";
    }
  );

  // 5. Sensitive health / medical disclosures (Law 1581 Art. 5 — Datos Sensibles)
  const healthPatterns: RegExp[] = [
    // Self-disclosed medical conditions / diagnoses (EN & ES)
    /\b(?:i\s+(?:have|suffer\s+from|was\s+diagnosed\s+with|am\s+taking|take)|my|tengo|sufro\s+de|me\s+diagnosticaron|tomo|padezco(?:\s+de)?|estoy)\s+(?:a\s+|an\s+|un\s+|una\s+|el\s+|la\s+)?(?:diabetes|hypertension|hipertensi[oó]n|asthma|asma|epilepsy|epilepsia|pregnancy|pregnant|embarazada|embarazo|heart\s+condition|problema\s+card[ií]aco|arritmia|hernia(?:\s+discal)?|scoliosis|escoliosis|arthritis|artritis|cancer|c[aá]ncer|depression|depresi[oó]n|anxiety|ansiedad|allergy|alergia|fracture|fractura|surgery|cirug[ií]a|injury|lesi[oó]n(?:\s+de\s+\w+|\s+en\s+(?:la|el|mi)\s+\w+)?|medication|medicamento(?:s)?|insulin|insulina|antidepressants|antidepresivos|chronic\s+pain|dolor\s+cr[oó]nico|back\s+pain|dolor\s+de\s+espalda|knee\s+injury|torn\s+acl|meniscus)\b/gi,
    // Explicit medical record / diagnosis / blood type / EPS phrases
    /\b(?:blood\s+type|tipo\s+de\s+sangre|rh)\s*(?:is|es|:)?\s*(?:a|b|ab|o)[+-]?\b/gi,
    /\b(?:historia\s+cl[ií]nica|medical\s+history|diagn[oó]stico\s+m[eé]dico|incapacidad\s+m[eé]dica|certificado\s+m[eé]dico|prescripci[oó]n\s+m[eé]dica)\b/gi,
  ];

  for (const pattern of healthPatterns) {
    text = text.replace(pattern, () => {
      found.add("health");
      count += 1;
      return "[HEALTH_DATA_REDACTED]";
    });
  }

  const orderedCategories: PiiCategory[] = (
    ["email", "phone", "id", "health"] as PiiCategory[]
  ).filter((c) => found.has(c));

  return {
    redactedText: text,
    wasRedacted: orderedCategories.length > 0,
    categories: orderedCategories,
    count,
  };
}
