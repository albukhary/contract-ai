import { useEffect, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function RiskBadge({ level }: { level: string | null | undefined }) {
  if (!level) return <span className="muted">—</span>;
  return <span className={`badge risk-${level.toLowerCase()}`}>{level}</span>;
}

const DECISION_CLASS: Record<string, string> = {
  ACCEPT: "ok",
  "ACCEPT WITH MODIFICATIONS": "warn",
  NEGOTIATE: "warn",
  REJECT: "bad",
  "CLARIFICATION REQUIRED": "info",
  "RECOMMENDED FOR APPROVAL": "ok",
  "RECOMMENDED AFTER AMENDMENTS": "warn",
  "NOT RECOMMENDED FOR APPROVAL": "bad",
  "INSUFFICIENT INFORMATION": "info",
  approved: "ok",
  rejected: "bad",
  pending: "info",
  completed: "ok",
  failed: "bad",
  generating: "info",
  queued: "info",
};

export function Tag({ value, label }: { value: string | null | undefined; label?: string }) {
  if (!value) return <span className="muted">—</span>;
  return <span className={`tag tag-${DECISION_CLASS[value] ?? "neutral"}`}>{label ?? value}</span>;
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ a: ({ ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" /> }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className={`modal ${wide ? "modal-wide" : ""}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function ErrorBox({ error }: { error: string | null }) {
  return error ? <div className="error-box">{error}</div> : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Bar({ label, value, max, cls }: { label: string; value: number; max: number; cls?: string }) {
  return (
    <div className="bar-row">
      <div className="bar-label" title={label}>
        {label}
      </div>
      <div className="bar-track">
        <div className={`bar-fill ${cls ?? ""}`} style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
      </div>
      <div className="bar-value">{value}</div>
    </div>
  );
}
