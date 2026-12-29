import { useEffect, useState } from "react";
import StaffApp from "./components/StaffApp";
import PatientLookup from "./components/PatientLookup";
import SelfRegister from "./components/SelfRegister";
import FileStatus from "./components/FileStatus";
import BookVisit from "./components/BookVisit";
import PatientAccount from "./components/PatientAccount";
import PatientLanding from "./components/PatientLanding";
import { getPatientSession } from "./services/auth";
import "./App.css";

export default function App() {
  const [tab, setTab] = useState("home");
  const [patientSession, setPatientSession] = useState(getPatientSession);

  useEffect(() => {
    const refresh = () => setPatientSession(getPatientSession());
    window.addEventListener("pf-auth-change", refresh);
    return () => window.removeEventListener("pf-auth-change", refresh);
  }, []);

  const isStaff = window.location.pathname.startsWith("/staff");
  if (isStaff) return <StaffApp />;

  const tabs = [
    { key: "home", label: "Home" },
    { key: "status", label: "Check my place" },
    { key: "register", label: "Open my file" },
    { key: "file", label: "My file" },
    { key: "book", label: "Book with card & PIN" },
    { key: "account", label: patientSession ? "My dashboard" : "Patient sign in" },
  ];

  return (
    <div className="app">
      <header style={{ display: "flex", gap: 8, padding: 12, justifyContent: "center", flexWrap: "wrap" }}>
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            style={{ fontWeight: tab === t.key ? "bold" : "normal" }}>
            {t.label}
          </button>
        ))}
      </header>
      {tab === "home" && <PatientLanding onNavigate={setTab} />}
      {tab === "status" && <PatientLookup />}
      {tab === "register" && <SelfRegister onNavigate={setTab} />}
      {tab === "file" && <FileStatus />}
      {tab === "book" && <BookVisit />}
      {tab === "account" && <PatientAccount session={patientSession} />}
    </div>
  );
}
