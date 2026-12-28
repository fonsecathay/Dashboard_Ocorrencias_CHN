import { CATEGORIAS, type Categoria, type Plantao } from "./dashboard-data";

export const TRIAGE_STATUSES = ["Pendente", "Revisado", "Ignorada", "Termo gerado"] as const;
export type TriageStatus = (typeof TRIAGE_STATUSES)[number];

export const TRIAGE_KINDS = ["Texto + Foto", "Só Texto", "Só Foto"] as const;
export type TriageKind = (typeof TRIAGE_KINDS)[number];

export const TRIAGE_SEVERITIES = ["Baixa", "Média", "Alta"] as const;
export type TriageSeverity = (typeof TRIAGE_SEVERITIES)[number];

export interface TriageItem {
  id: string;
  occurredAt: string;
  sender: string;
  originalText: string;
  summary: string;
  categoria: Categoria;
  severity: TriageSeverity;
  confidence: number;
  kind: TriageKind;
  status: TriageStatus;
  photoPath?: string;
  photoName?: string;
  requiresContext: boolean;
  createdAt: string;
}

export interface TriageClassification {
  id: string;
  summary: string;
  categoria: Categoria;
  severity: TriageSeverity;
  confidence: number;
}

export interface ParsedWhatsAppMessage {
  id: string;
  occurredAt: string;
  sender: string;
  text: string;
  attachmentName?: string;
  hasMedia: boolean;
}

const MESSAGE_START = /^\[?(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*([ap]\.?m\.?))?\]?\s*(?:-|–|—)?\s*([^:]{1,120}):\s?(.*)$/i;
const MEDIA_PLACEHOLDER = /(<attached:|arquivo de m[íi]dia oculto|m[íi]dia oculta|image omitted|imagem omitida|foto omitida|arquivo anexado)/i;
const ATTACHMENT_NAME = /([\wÀ-ÿ0-9][\wÀ-ÿ0-9 .()_\-]*\.(?:jpe?g|png|webp|heic|heif))/i;

export function createTriageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `triage_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function parseDateTime(date: string, time: string, meridiem?: string): string | null {
  const dateParts = date.split(/[\/.-]/).map(Number);
  const timeParts = time.split(":").map(Number);
  const first = dateParts[0];
  const second = dateParts[1];
  const third = dateParts[2];
  const hourPart = timeParts[0];
  const minutePart = timeParts[1];
  const secondPart = timeParts[2] ?? 0;
  if (first == null || second == null || third == null || hourPart == null || minutePart == null) return null;

  let day = first;
  let month = second;
  // WhatsApp em português normalmente usa dia/mês. Se o segundo número for
  // maior que 12, o formato só pode ser mês/dia.
  if (first <= 12 && second > 12) {
    day = second;
    month = first;
  }
  const year = third < 100 ? 2000 + third : third;
  let hour = hourPart;
  const normalizedMeridiem = meridiem?.replace(/\./g, "").toLowerCase();
  if (normalizedMeridiem === "pm" && hour < 12) hour += 12;
  if (normalizedMeridiem === "am" && hour === 12) hour = 0;

  const parsed = new Date(year, month - 1, day, hour, minutePart, secondPart);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function cleanMessageText(text: string): string {
  return text
    .replace(/<attached:\s*[^>]+>/gi, "")
    .replace(/[\wÀ-ÿ0-9][\wÀ-ÿ0-9 .()_\-]*\.(?:jpe?g|png|webp|heic|heif)\s*\(arquivo anexado\)/gi, "")
    .replace(/<[^>]*(?:m[íi]dia|imagem|foto)[^>]*>/gi, "")
    .replace(/\b(?:image|imagem|foto) omitted\b/gi, "")
    .trim();
}

function parseMessage(line: string): ParsedWhatsAppMessage | null {
  const match = line.match(MESSAGE_START);
  if (!match) return null;
  const [, date, time, meridiem, sender, rawText] = match;
  if (!date || !time || !sender || rawText == null) return null;
  const occurredAt = parseDateTime(date, time, meridiem);
  if (!occurredAt) return null;
  const attachmentMatch = rawText.match(ATTACHMENT_NAME);
  const attachmentName = attachmentMatch?.[1]?.trim();
  const hasMedia = Boolean(attachmentName) || MEDIA_PLACEHOLDER.test(rawText);
  return {
    id: createTriageId(),
    occurredAt,
    sender: sender.trim(),
    text: cleanMessageText(rawText),
    ...(attachmentName ? { attachmentName } : {}),
    hasMedia,
  };
}

export function parseWhatsAppText(input: string): ParsedWhatsAppMessage[] {
  const messages: ParsedWhatsAppMessage[] = [];
  for (const line of input.replace(/\r/g, "").split("\n")) {
    const parsed = parseMessage(line);
    if (parsed) {
      messages.push(parsed);
      continue;
    }
    const current = messages[messages.length - 1];
    if (current && line.trim()) {
      current.text = `${current.text}\n${line}`.trim();
    }
  }

  if (messages.length === 0 && input.trim()) {
    return [{
      id: createTriageId(),
      occurredAt: new Date().toISOString(),
      sender: "Importação manual",
      text: input.trim(),
      hasMedia: false,
    }];
  }
  return messages;
}

export function summarizeText(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= 180) return normalized;
  const shortened = normalized.slice(0, 177);
  const lastSpace = shortened.lastIndexOf(" ");
  return `${shortened.slice(0, lastSpace > 100 ? lastSpace : 177)}...`;
}

const CATEGORY_RULES: { categoria: Categoria; keywords: string[] }[] = [
  { categoria: "Dieta Errada", keywords: ["dieta", "alergia", "intolerante", "lactose", "gluten", "sem sal", "sem acucar", "restricao"] },
  { categoria: "Atraso", keywords: ["atraso", "atrasada", "atrasado", "demora", "demorou", "demorando"] },
  { categoria: "Ausência de entrega", keywords: ["nao entregue", "nao entregaram", "nao recebeu", "nao veio", "ausencia de entrega", "nao chegou"] },
  { categoria: "Entrega errada", keywords: ["entrega errada", "entregue errado", "quarto errado", "leito errado", "trocado", "trocada"] },
  { categoria: "Falta de item", keywords: ["falta", "faltou", "faltando", "sem talher", "sem copo", "sem guardanapo"] },
  { categoria: "Higiene", keywords: ["higiene", "sujo", "sujeira", "cabelo", "inseto", "mosca", "limpeza"] },
  { categoria: "Temperatura", keywords: ["frio", "fria", "morno", "morna", "temperatura", "esfriou"] },
  { categoria: "Produto sem identificação", keywords: ["sem identificacao", "sem etiqueta", "sem rotulo", "identificacao"] },
  { categoria: "Recolhimento de bandejas", keywords: ["bandeja", "recolhimento", "recolher"] },
  { categoria: "Abastecimento de água", keywords: ["agua", "bebedouro", "galao"] },
  { categoria: "Abastecimento geral", keywords: ["abastecimento", "reposicao", "repor"] },
  { categoria: "Qualidade", keywords: ["qualidade", "duro", "dura", "ressecado", "ressecada", "sabor", "gosto", "plastico", "osso"] },
];

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

export function classifyLocally(text: string): Omit<TriageClassification, "id"> {
  const normalized = normalize(text);
  let best: { categoria: Categoria; score: number } = { categoria: "Outros", score: 0 };
  for (const rule of CATEGORY_RULES) {
    const score = rule.keywords.filter((keyword) => normalized.includes(keyword)).length;
    if (score > best.score) best = { categoria: rule.categoria, score };
  }

  const highRisk = ["alergia", "intolerante", "restricao", "dieta errada", "sem sal", "sem acucar"].some((keyword) => normalized.includes(keyword));
  const severity: TriageSeverity = highRisk
    ? "Alta"
    : ["Dieta Errada", "Atraso", "Temperatura", "Ausência de entrega", "Entrega errada"].includes(best.categoria)
      ? "Média"
      : "Baixa";

  return {
    categoria: best.categoria,
    severity,
    confidence: best.score > 0 ? Math.min(0.94, 0.55 + best.score * 0.12) : 0.35,
    summary: summarizeText(text) || "Ocorrência sem descrição textual",
  };
}

export function canGenerateTriageTerm(item: TriageItem): boolean {
  return !item.requiresContext && item.summary.trim().length > 0 && item.status !== "Ignorada" && item.status !== "Termo gerado";
}

export function plantaoFromDate(isoDate: string): Plantao {
  const hour = new Date(isoDate).getHours();
  return hour >= 6 && hour < 18 ? "Diurno" : "Noturno";
}

export function dateInputFromDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isTriageCategory(value: string): value is Categoria {
  return CATEGORIAS.includes(value as Categoria);
}
