import { useEffect, useState } from "react";
import { getSession, signOut, hasRole } from "../services/auth";
import { QueueProvider } from "../context/QueueContext";
import LoginScreen from "./LoginScreen";
import ReceptionCheckIn from "./ReceptionCheckIn";
import ReceptionNewPatient from "./ReceptionNewPatient";
import DuplicateReview from "./DuplicateReview";
import CashierDesk from "./CashierDesk";
import AuditLog from "./AuditLog";
import StaffDashboard from "./StaffDashboard";
import MyAccount from "./MyAccount";
import VisitPayments from "./VisitPayments";

const TABS = [
  { key: "newpatient", label: "New patient", roles: ["RECEPTION"] },
  { key: "checkin", label: "Register visit", roles: ["RECEPTION"] },
  { key: "queue", label: "Queue", roles: ["CLINICIAN"] },
  { key: "duplicates", label: "Duplicate review", roles: ["RECORDS"] },
  { key: "cashier", label: "Cashier", roles: ["CASHIER"] },
  { key: "audit", label: "Audit log", roles: [] }, // supervisors only
  { key: "account", label: "My account", roles: null },
  {
    key: "visits",
    label: "Visit payments",
    roles: ["CASHIER", "VERIFICATION"],
  },
];

export default function StaffApp() {
  const [session, setSession] = useState(getSession());
  const [tab, setTab] = useState(null);

  useEffect(() => {
    const onChange = () => setSession(getSession());
    window.addEventListener("pf-auth-change", onChange);
    return () => window.removeEventListener("pf-auth-change", onChange);
  }, []);

  if (!session) return <LoginScreen />;

  const tabs = TABS.filter(
    (t) => t.roles === null || hasRole(session.groups, t.roles),
  );
  const active = tabs.find((t) => t.key === tab) || tabs[0];

  return (
    <QueueProvider dept="GOPD">
      <div className="app">
        <header
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            padding: 12,
            flexWrap: "wrap",
          }}
        >
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              style={{
                fontWeight: active && active.key === t.key ? "bold" : "normal",
              }}
            >
              {t.label}
            </button>
          ))}
          <span style={{ marginLeft: "auto" }}>{session.email}</span>
          <button onClick={signOut}>Sign out</button>
        </header>
        <main className="page-content">
          {!active && (
            <p>Your account has no role yet. Ask a supervisor to assign one.</p>
          )}
          {active && active.key === "newpatient" && <ReceptionNewPatient />}
          {active && active.key === "checkin" && <ReceptionCheckIn />}
          {active && active.key === "queue" && <StaffDashboard />}
          {active && active.key === "duplicates" && <DuplicateReview />}
          {active && active.key === "cashier" && <CashierDesk />}
          {active && active.key === "audit" && <AuditLog />}
          {active && active.key === "account" && (
            <MyAccount session={session} />
          )}
          {active && active.key === "visits" && <VisitPayments />}
        </main>
      </div>
    </QueueProvider>
  );
}
