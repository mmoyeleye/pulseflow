import { useEffect, useState } from "react";
import { listMyActivity } from "../services/api";
import { describe } from "../services/auditText";

const ROLE_NAMES = {
  RECEPTION: "Reception",
  CASHIER: "Cashier",
  VERIFICATION: "Insurance verification",
  CLINICIAN: "Clinician",
  RECORDS: "Records",
  SUPERVISOR: "Supervisor",
};

const when = (iso) =>
  new Date(iso).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" });

export default function MyAccount({ session }) {
  const [activity, setActivity] = useState(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    listMyActivity()
      .then((data) => {
        if (active) {
          setActivity(data.items || []);
          setTruncated(Boolean(data.truncated));
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="stack" style={{ maxWidth: 760 }}>
      <h2 style={{ marginBottom: 0 }}>My account</h2>
      <div className="card">
        <dl className="kv">
          <dt>Name</dt><dd>{session.name || "Not provided"}</dd>
          <dt>Email</dt><dd>{session.email}</dd>
          <dt>Roles</dt>
          <dd>
            {session.groups.length
              ? session.groups.map((g) => <span key={g} className="badge info" style={{ marginRight: 6 }}>{ROLE_NAMES[g] || g}</span>)
              : "No role assigned"}
          </dd>
        </dl>
        {!session.groups.length && <p className="alert warn" style={{ marginTop: 12, marginBottom: 0 }}>Ask a supervisor to assign a role to your account.</p>}
      </div>

      <div className="card">
        <h3>What I did recently</h3>
        {error && <p role="alert" className="alert">{error}</p>}
        {!activity && !error && <p className="muted">Loading…</p>}
        {activity && activity.length === 0 && <p className="muted">Nothing recorded yet.</p>}
        {activity && activity.length > 0 && (
          <ul className="timeline">
            {activity.map((item) => {
              const d = describe(item, session.id);
              return (
                <li key={item.auditId}>
                  <div>{d.text}{item.cardNumber ? <span className="muted"> · file {item.cardNumber}</span> : null}</div>
                  <div className="muted">{when(item.at)}</div>
                </li>
              );
            })}
          </ul>
        )}
        {truncated && <p className="muted">Showing only the latest activity. Older entries are not shown.</p>}
      </div>
    </section>
  );
}
