import StaffApp from "./components/StaffApp";
import PatientLookup from "./components/PatientLookup";
import "./App.css";

export default function App() {
  const isStaff = window.location.pathname.startsWith("/staff");
  return isStaff ? <StaffApp /> : <PatientLookup />;
}
