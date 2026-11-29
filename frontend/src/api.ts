const TOKEN_KEY = "cia_token";

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) =>
  t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let msg = res.statusText;
  try {
    const body = await res.json();
    if (typeof body.detail === "string") msg = body.detail;
    else if (Array.isArray(body.detail))
      msg = body.detail.map((d: { loc?: string[]; msg: string }) => `${d.loc?.slice(-1)[0] ?? ""}: ${d.msg}`).join("; ");
  } catch {
    /* not JSON */
  }
  if (res.status === 401) {
    setToken(null);
    if (!location.pathname.startsWith("/login")) location.href = "/login";
  }
  return new ApiError(res.status, msg);
}

function headers(json = true): HeadersInit {
  const h: Record<string, string> = {};
  const t = getToken();
  if (t) h.Authorization = `Bearer ${t}`;
  if (json) h["Content-Type"] = "application/json";
  return h;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: headers(),
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

export async function upload<T = unknown>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api${path}`, { method: "POST", headers: headers(false), body: form });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

export async function download(path: string, fallbackName: string) {
  const res = await fetch(`/api${path}`, { headers: headers(false) });
  if (!res.ok) throw await parseError(res);
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition") ?? "";
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export type StreamEvent =
  | { type: "start"; user_message_id: number }
  | { type: "text"; text: string }
  | { type: "status"; message: string }
  | { type: "error"; message: string }
  | { type: "done"; message_id: number; sources: Source[]; input_tokens: number; output_tokens: number };

export async function stream(path: string, body: unknown, onEvent: (e: StreamEvent) => void, signal?: AbortSignal) {
  const res = await fetch(`/api${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) throw await parseError(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (line) onEvent(JSON.parse(line.slice(6)));
    }
  }
}

// ---------------------------------------------------------------- types

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: "admin" | "approver" | "lawyer" | "viewer";
  is_active: boolean;
  created_at: string;
}

export interface Contract {
  id: number;
  title: string;
  contract_type: string | null;
  counterparty: string | null;
  represented_party: string | null;
  language: string | null;
  contract_value: string | null;
  currency: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
  document_count?: number;
  latest_risk?: string | null;
  latest_recommendation?: string | null;
}

export interface ContractDocument {
  id: number;
  contract_id: number;
  filename: string;
  kind: string;
  label: string | null;
  language: string | null;
  size_bytes: number;
  char_count: number;
  page_count: number | null;
  needs_native_pdf: boolean;
  created_at: string;
  extracted_text?: string;
}

export interface ReviewSummary {
  id: number;
  contract_id: number;
  represented_party: string;
  output_language: string;
  status: string;
  approval_status: string;
  overall_risk: string | null;
  final_recommendation: string | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface ContractDetail extends Contract {
  documents: ContractDocument[];
  reviews: ReviewSummary[];
}

export interface LegalBasis {
  legal_act: string;
  provision: string;
  norm_type: string;
  verification: string;
  source_url: string;
}

export interface ReviewResult {
  executive_summary: {
    agreement_identification: string;
    contract_classification: string;
    parties: { name: string; role: string }[];
    represented_party: string;
    contract_value: string;
    subject_matter: string;
    governing_law: string;
    overall_risk: string;
    signing_recommendation: string;
  };
  critical_findings: { title: string; clause_ref: string; risk_level: string; description: string }[];
  risk_matrix: {
    clause_ref: string;
    checklist_area: string;
    original_wording: string;
    risk_level: string;
    issue_type: string;
    decision: string;
    finding: string;
    recommendation: string;
  }[];
  detailed_analysis: {
    clause_ref: string;
    original_wording: string;
    legal_assessment: string;
    commercial_implications: string;
    justification: string;
    alternative_wording: string;
    legal_basis: LegalBasis[];
  }[];
  missing_provisions: { provision: string; checklist_area: string; risk_level: string; recommendation: string }[];
  document_consistency: { issue: string; documents_involved: string; risk_level: string; recommendation: string }[];
  negotiation_position: {
    non_negotiable: string[];
    negotiable: string[];
    fallback_positions: { issue: string; preferred_position: string; fallback_position: string }[];
  };
  assumptions_and_information_gaps: string[];
  final_recommendation: string;
  final_recommendation_rationale: string;
}

export interface Review extends ReviewSummary {
  instructions: string | null;
  document_ids: number[] | null;
  approval_comment: string | null;
  approved_by: number | null;
  approved_at: string | null;
  result: ReviewResult | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
}

export interface KnowledgeDoc {
  id: number;
  category: string;
  title: string;
  version: string;
  status: string;
  effective_date: string | null;
  source_filename: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  char_count: number;
  content?: string;
}

export interface Source {
  url: string;
  title: string;
  cited_text: string | null;
}

export interface Message {
  id: number;
  role: "user" | "assistant";
  command: string | null;
  content: string;
  document_ids: number[] | null;
  represented_party: string | null;
  output_language: string | null;
  web_research: boolean;
  sources: Source[] | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  created_at: string;
}

export interface Conversation {
  id: number;
  title: string;
  contract_id: number | null;
  represented_party: string | null;
  output_language: string;
  created_at: string;
  updated_at: string;
  messages?: Message[];
}
