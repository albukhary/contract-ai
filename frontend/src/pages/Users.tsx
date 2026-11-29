import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type User } from "../api";
import { useAuth } from "../auth";
import { ErrorBox, Modal } from "../components/ui";
import { ROLE_LABELS, fmtDate } from "../constants";

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<User[]>("/users").then(setUsers).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const patch = async (u: User, body: Partial<User> & { password?: string }) => {
    try {
      await api(`/users/${u.id}`, { method: "PATCH", body });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p className="muted">
            Roles: <b>Viewer</b> reads only · <b>Lawyer</b> manages contracts and runs AI · <b>Approver</b> also approves
            reviews and knowledge-base standards · <b>Admin</b> manages users and the audit log.
          </p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>
          + New user
        </button>
      </div>
      <ErrorBox error={error} />
      <div className="card flush">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.is_active ? "" : "inactive"}>
                <td>{u.full_name}</td>
                <td>{u.email}</td>
                <td>
                  <select value={u.role} disabled={u.id === me?.id} onChange={(e) => patch(u, { role: e.target.value as User["role"] })}>
                    {Object.entries(ROLE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{u.is_active ? "Active" : "Disabled"}</td>
                <td className="muted small">{fmtDate(u.created_at)}</td>
                <td className="row-actions">
                  {u.id !== me?.id && (
                    <button className="btn-link" onClick={() => patch(u, { is_active: !u.is_active })}>
                      {u.is_active ? "Disable" : "Enable"}
                    </button>
                  )}
                  <button
                    className="btn-link"
                    onClick={() => {
                      const p = prompt(`New password for ${u.email} (min 8 characters):`);
                      if (p) patch(u, { password: p });
                    }}
                  >
                    Reset password
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {creating && (
        <NewUser
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function NewUser({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ email: "", full_name: "", password: "", role: "lawyer" });
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api("/users", { body: f });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <Modal title="New user" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Full name
          <input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required />
        </label>
        <label>
          Email
          <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        </label>
        <div className="form-row">
          <label>
            Initial password
            <input type="password" minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
          </label>
          <label>
            Role
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ErrorBox error={error} />
        <div className="form-actions">
          <button className="btn primary">Create</button>
        </div>
      </form>
    </Modal>
  );
}
