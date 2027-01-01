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
import EmergencyDesk from "./EmergencyDesk";
import FeeSettings from "./FeeSettings";

// roles: [] means supervisors only; null means every signed-in staff member
const TABS = [
  { key: "newpatient", label: "New patient", roles: ["RECEPTION"] },
  { key: "checkin", label: "Register visit", roles: ["RECEPTION"] },
  { key: "emergency", label: "Emergency", roles: ["RECEPTION", "CLINICIAN", "RECORDS"] },
  { key: "cashier", label: "Cashier", roles: ["CASHIER"] },
  { key: "visits", label: "Visit payments", roles: ["CASHIER", "VERIFICATION"] },
  { key: "queue", label: "Queue", roles: ["CLINICIAN"] },
  { key: "duplicates", label: "Duplicate review", roles: ["RECORDS"] },
  { key: "audit", label: "Activity log", roles: [] },
  { key: "fees", label: "Visit fees", roles: [] },
  { key: "account", label: "My account", roles: null },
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

  const tabs = TABS.filter((t) => t.roles === null || hasRole(session.groups, t.roles));
  // "My account" is always last, so the first tab is the person's own work area
  const active = tabs.find((t) => t.key === tab) || tabs[0];
  const isSupervisor = session.groups.includes("SUPERVISOR");
  const canLinkEmergency = hasRole(session.groups, ["RECEPTION", "RECORDS"]);
  const canRegisterEmergency = hasRole(session.groups, ["RECEPTION", "CLINICIAN"]);

  return (
    <QueueProvider dept="GOPD">
      <div className="app">
        <nav className="topbar" aria-label="Staff">
          <div className="topbar-inner">
            <span className="brand">PulseFlow Staff</span>
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                className={"navtab" + (active && active.key === t.key ? " active" : "")}
                aria-current={active && active.key === t.key ? "page" : undefined}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
            <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center", whiteSpace: "nowrap" }}>
              <span className="muted">{session.email}</span>
              {isSupervisor && <span className="badge info">Supervisor</span>}
              <button type="button" onClick={signOut}>Sign out</button>
            </span>
          </div>
        </nav>
        <main className="staff-wrap">
          {!active && <p className="alert warn">Your account has no role yet. Ask a supervisor to assign one.</p>}
          {active && active.key === "newpatient" && <ReceptionNewPatient />}
          {active && active.key === "checkin" && <ReceptionCheckIn />}
          {active && active.key === "emergency" && (
            <EmergencyDesk canRegister={canRegisterEmergency || isSupervisor} canLink={canLinkEmergency || isSupervisor} />
          )}
          {active && active.key === "queue" && <StaffDashboard />}
          {active && active.key === "duplicates" && <DuplicateReview />}
          {active && active.key === "cashier" && <CashierDesk />}
          {active && active.key === "visits" && <VisitPayments />}
          {active && active.key === "audit" && <AuditLog />}
          {active && active.key === "fees" && <FeeSettings />}
          {active && active.key === "account" && <MyAccount session={session} />}
        </main>
      </div>
    </QueueProvider>
  );
}
