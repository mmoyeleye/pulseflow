import { useState } from "react";
import StaffApp from "./components/StaffApp";
import PatientLookup from "./components/PatientLookup";
import SelfRegister from "./components/SelfRegister";
import "./App.css";

export default function App() {
  const [tab, setTab] = useState("status");
  const isStaff = window.location.pathname.startsWith("/staff");
  if (isStaff) return <StaffApp />;

  return (
    <div className="app">
      <header
        style={{
          display: "flex",
          gap: 8,
          padding: 12,
          justifyContent: "center",
        }}
      >
        <button
          onClick={() => setTab("status")}
          style={{ fontWeight: tab === "status" ? "bold" : "normal" }}
        >
          Check my place
        </button>
        <button
          onClick={() => setTab("register")}
          style={{ fontWeight: tab === "register" ? "bold" : "normal" }}
        >
          Open my file
        </button>
      </header>
      {tab === "status" ? <PatientLookup /> : <SelfRegister />}
    </div>
  );
}
