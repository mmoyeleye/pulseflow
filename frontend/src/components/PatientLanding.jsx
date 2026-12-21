export default function PatientLanding({ onNavigate }) {
  return (
    <main className="page-content" style={{ maxWidth: 980, margin: "0 auto", textAlign: "left" }}>
      <section style={{ padding: "32px 0" }}>
        <p><strong>PulseFlow GOPD</strong></p>
        <h1 style={{ maxWidth: 760 }}>A simpler way to manage your hospital visits</h1>
        <p style={{ maxWidth: 680 }}>
          Open your patient file, register a visit, follow your place in the queue,
          and keep your visit history in one secure account.
        </p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 24 }}>
          <button type="button" onClick={() => onNavigate("account")}>
            Patient sign in / register
          </button>
          <button type="button" onClick={() => onNavigate("status")}>
            Check my queue place
          </button>
          <button type="button" onClick={() => onNavigate("register")}>
            Open my patient file
          </button>
        </div>
      </section>

      <section aria-labelledby="how-it-works" style={{ marginTop: 24 }}>
        <h2 id="how-it-works">How PulseFlow helps</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
          <article>
            <h3>One patient account</h3>
            <p>Sign up with your email, complete your profile, and keep your card number available.</p>
          </article>
          <article>
            <h3>Live queue updates</h3>
            <p>See your queue number, people ahead of you, and estimated waiting time.</p>
          </article>
          <article>
            <h3>Your visit history</h3>
            <p>Review previous visits and account activity from your dashboard.</p>
          </article>
        </div>
      </section>
    </main>
  );
}
