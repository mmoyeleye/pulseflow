import { useEffect, useState } from "react";
import { listMyActivity } from "../services/api";

const when = (iso) =>
  new Date(iso).toLocaleString("en-NG", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
    timeStyle: "short",
  });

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

  const roles = session.groups.length ? session.groups.join(", ") : "No role assigned";

  return (
    <section style={{ maxWidth: 760, margin: "0 auto" }}>
      <h1>My account</h1>
      <section aria-labelledby="profile-heading">
        <h2 id="profile-heading">Profile</h2>
        <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "8px 16px" }}>
          <dt>Name</dt>
          <dd style={{ margin: 0 }}>{session.name || "Not provided"}</dd>
          <dt>Email</dt>
          <dd style={{ margin: 0 }}>{session.email}</dd>
          <dt>Role</dt>
          <dd style={{ margin: 0 }}>{roles}</dd>
        </dl>
        {!session.groups.length && <p>Ask a supervisor to assign an operational role to your account.</p>}
      </section>

      <section aria-labelledby="activity-heading" style={{ marginTop: 28 }}>
        <h2 id="activity-heading">My activity</h2>
        <p>Recent actions recorded for your account.</p>
        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
        {!activity && !error && <p>Loading activity…</p>}
        {activity && activity.length === 0 && <p>No recorded activity yet.</p>}
        {activity && activity.length > 0 && (
          <ol style={{ display: "grid", gap: 12, paddingLeft: 24 }}>
            {activity.map((item) => (
              <li key={item.auditId}>
                <strong>{item.action.replace(/_/g, " ")}</strong>
                <div>{when(item.at)}</div>
                {item.cardNumber && <div>Patient file: {item.cardNumber}</div>}
                {item.detail && <div>{JSON.stringify(item.detail)}</div>}
              </li>
            ))}
          </ol>
        )}
        {truncated && <p>Showing only the latest activity available. Older entries were omitted.</p>}
      </section>
    </section>
  );
}
