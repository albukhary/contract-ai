import { useState, type FormEvent } from "react";
import type { Contract } from "../api";
import { CONTRACT_STATUSES, CONTRACT_TYPES, LANGUAGES, PARTIES } from "../constants";
import { ErrorBox } from "./ui";

export type ContractInput = Omit<Contract, "id" | "created_at" | "updated_at">;

export default function ContractForm({
  initial,
  onSubmit,
  submitLabel,
}: {
  initial?: Partial<Contract>;
  onSubmit: (c: ContractInput) => Promise<void>;
  submitLabel: string;
}) {
  const [f, setF] = useState<ContractInput>({
    title: initial?.title ?? "",
    contract_type: initial?.contract_type ?? "",
    counterparty: initial?.counterparty ?? "",
    represented_party: initial?.represented_party ?? "",
    language: initial?.language ?? "ru",
    contract_value: initial?.contract_value ?? "",
    currency: initial?.currency ?? "UZS",
    status: initial?.status ?? "draft",
    notes: initial?.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ContractInput) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === "" ? null : v])) as ContractInput;
      clean.title = f.title;
      clean.status = f.status;
      await onSubmit(clean);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form">
      <label>
        Title *
        <input value={f.title} onChange={set("title")} required placeholder="e.g. Subcontract No. 12/2026 — 220 kV substation" />
      </label>
      <div className="form-row">
        <label>
          Contract type
          <input list="contract-types" value={f.contract_type ?? ""} onChange={set("contract_type")} />
          <datalist id="contract-types">
            {CONTRACT_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label>
          Counterparty
          <input value={f.counterparty ?? ""} onChange={set("counterparty")} />
        </label>
      </div>
      <div className="form-row">
        <label>
          We represent
          <select value={f.represented_party ?? ""} onChange={set("represented_party")}>
            <option value="">— select —</option>
            {Object.entries(PARTIES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Contract language
          <select value={f.language ?? ""} onChange={set("language")}>
            {Object.entries(LANGUAGES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="form-row">
        <label>
          Contract value
          <input value={f.contract_value ?? ""} onChange={set("contract_value")} placeholder="e.g. 12 500 000 000" />
        </label>
        <label>
          Currency
          <input value={f.currency ?? ""} onChange={set("currency")} />
        </label>
        <label>
          Status
          <select value={f.status} onChange={set("status")}>
            {Object.entries(CONTRACT_STATUSES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Notes
        <textarea rows={3} value={f.notes ?? ""} onChange={set("notes")} />
      </label>
      <ErrorBox error={error} />
      <div className="form-actions">
        <button className="btn primary" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
