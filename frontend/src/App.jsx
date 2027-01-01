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
import "./ui.css";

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

  // Main tabs first; the card-and-PIN routes are for patients without an email account
  const tabs = [
    { key: "home", label: "Home" },
    { key: "account", label: patientSession ? "My dashboard" : "Sign in" },
    { key: "status", label: "Check my place" },
    { key: "register", label: "Open a file" },
    { key: "file", label: "My file" },
    { key: "book", label: "Book with PIN" },
  ];

  return (
    <div className="app">
      <nav className="topbar" aria-label="Main">
        <div className="topbar-inner">
          <span className="brand">PulseFlow</span>
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className={"navtab" + (tab === t.key ? " active" : "")}
              aria-current={tab === t.key ? "page" : undefined}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      {tab === "home" && <PatientLanding onNavigate={setTab} />}
      {tab === "status" && <PatientLookup />}
      {tab === "register" && <SelfRegister onNavigate={setTab} />}
      {tab === "file" && <FileStatus />}
      {tab === "book" && <BookVisit />}
      {tab === "account" && <PatientAccount session={patientSession} />}
    </div>
  );
}
