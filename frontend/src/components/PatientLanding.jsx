export default function PatientLanding({ onNavigate }) {
  return (
    <main className="page-content" style={{ maxWidth: 980 }}>
      <section className="hero">
        <p className="badge info">Hospital patient flow</p>
        <h1 style={{ marginTop: 12 }}>Skip the counter queues. Manage your hospital visit from your phone.</h1>
        <p className="muted" style={{ maxWidth: 620, fontSize: "1.05rem" }}>
          Open your patient file once, book each visit, and follow your place in the queue.
          Your file and card number stay the same every time you come.
        </p>
        <div className="row" style={{ marginTop: 18 }}>
          <button type="button" className="btn-primary" onClick={() => onNavigate("account")}>
            Sign in or create an account
          </button>
          <button type="button" onClick={() => onNavigate("status")}>Check my place in the queue</button>
        </div>
      </section>

      <section aria-labelledby="how" style={{ marginTop: 28 }}>
        <h2 id="how">How it works</h2>
        <ol className="grid grid-2" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          <li className="card"><span className="badge">1</span><h3 style={{ marginTop: 8 }}>Open your file</h3>
            <p className="muted">Create an account, fill in your details once, and get a registration reference.</p></li>
          <li className="card"><span className="badge">2</span><h3 style={{ marginTop: 8 }}>Pay the file-opening fee</h3>
            <p className="muted">Show the reference at the cashier. Your permanent card number is then issued.</p></li>
          <li className="card"><span className="badge">3</span><h3 style={{ marginTop: 8 }}>Book each visit</h3>
            <p className="muted">Choose why you are coming. You see the fee and a wait estimate straight away.</p></li>
          <li className="card"><span className="badge">4</span><h3 style={{ marginTop: 8 }}>Pay, then wait to be called</h3>
            <p className="muted">Pay at the cashier with your visit reference. Insured patients are cleared by the verification desk.</p></li>
        </ol>
      </section>

      <p className="muted" style={{ marginTop: 8 }}>
        In an emergency, do not use this page. Go straight to the emergency entrance. You will be seen first and your file can be completed later.
      </p>
    </main>
  );
}
