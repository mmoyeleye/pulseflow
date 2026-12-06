import { useState } from "react";
import StaffApp from "./components/StaffApp";
import PatientLookup from "./components/PatientLookup";
import SelfRegister from "./components/SelfRegister";
import FileStatus from "./components/FileStatus";
import "./App.css";

export default function App() {
  const [tab, setTab] = useState("status");
  const isStaff = window.location.pathname.startsWith("/staff");
  if (isStaff) return <StaffApp />;

  const tabs = [
    { key: "status", label: "Check my place" },
    { key: "register", label: "Open my file" },
    { key: "file", label: "My file" },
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
      {tab === "status" && <PatientLookup />}
      {tab === "register" && <SelfRegister />}
      {tab === "file" && <FileStatus />}
    </div>
  );
}
