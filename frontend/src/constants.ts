export const PARTIES: Record<string, string> = {
  customer: "Customer / Employer — Заказчик",
  general_contractor: "General Contractor — Генподрядчик",
  contractor: "Contractor — Подрядчик",
  subcontractor: "Subcontractor — Субподрядчик",
  service_provider: "Service Provider — Исполнитель",
  supplier: "Supplier / Seller — Поставщик",
  buyer: "Buyer — Покупатель",
  designer: "Designer / Engineer — Проектировщик",
};

export const LANGUAGES: Record<string, string> = { ru: "Русский", en: "English", uz: "O‘zbekcha" };

export const CONTRACT_STATUSES: Record<string, string> = {
  draft: "Draft",
  under_review: "Under review",
  reviewed: "Reviewed",
  approved: "Approved",
  rejected: "Rejected",
  signed: "Signed",
  archived: "Archived",
};

export const DOC_KINDS: Record<string, string> = {
  main: "Main agreement",
  appendix: "Appendix",
  version: "Other version / language",
  correspondence: "Correspondence / comments",
  other: "Other",
};

export const CONTRACT_TYPES = [
  "General Construction",
  "Subcontract",
  "Turnkey Construction",
  "Civil & Structural Works",
  "Installation & Commissioning",
  "EPC",
  "EPCM",
  "Electrical Substation",
  "Overhead Transmission Line",
  "Testing & Commissioning",
  "Infrastructure",
  "Design",
  "Design Adaptation",
  "Engineering Services",
  "Technical Supervision",
  "Geological / Geotechnical",
  "Supply",
  "Equipment Procurement",
  "Materials Supply",
  "Transportation & Logistics",
  "Installation & Maintenance",
  "Consultancy",
  "Services",
  "Rental / Leasing",
  "NDA",
  "Joint Venture / Consortium",
];

export const KB_CATEGORIES: Record<string, { label: string; hint: string }> = {
  policy: {
    label: "01 · Contracting Policy",
    hint: "Company profile, contractual philosophy, acceptable risk levels, approval requirements.",
  },
  templates: { label: "02 · Approved Templates", hint: "Approved construction, EPC, subcontract, supply and service templates." },
  clauses: {
    label: "03 · Clause Library & Risk Matrix",
    hint: "Standard clauses, preferred and fallback positions, unacceptable terms.",
  },
  precedents: {
    label: "04 · Precedents & Lessons",
    hint: "Historical agreements, legal comments, disputes and lessons learned — good and bad examples.",
  },
  glossary: { label: "05 · Glossary & Sources", hint: "RU/EN/UZ terminology and the register of official legal sources." },
};

export const RISK_LEVELS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

export const ROLE_LABELS: Record<string, string> = {
  admin: "Administrator",
  approver: "Approver (Legal head)",
  lawyer: "Contract manager / Lawyer",
  viewer: "Viewer",
};

export const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

export const fmtSize = (n: number) =>
  n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
