import { useEffect, useState } from "react";
import { listDuplicates, resolveDuplicate } from "../services/api";

function FileLine({ f }) {
  return (
    <div>
      <strong>{f.displayName}</strong> · {f.cardNumber} · born {f.dob || "unknown"} · {f.sex || "sex not recorded"}
      <br />
      Phones: {f.phones.join(", ") || "none"} · {f.address || "no address"}
      {f.ninLast4 && <> · NIN ends {f.ninLast4}</>}
    </div>
  );
}

export default function DuplicateReview() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [busyCard, setBusyCard] = useState("");

  async function load() {
    setError("");
    try {
      const data = await listDuplicates();
      setItems(data.items);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function decide(cardNumber, decision, ofCard) {
    setBusyCard(cardNumber);
    setError("");
    try {
      await resolveDuplicate(cardNumber, decision, ofCard);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyCard("");
    }
  }

  return (
    <section>
      <h2>Possible duplicate files</h2>
      <p>
        These patients were registered normally and are not waiting for you. Decide whether each new file
        is a different person, or the same person as an existing file. Linking sends future visits to the
        main file; it does not move old visit history.
      </p>
      <button onClick={load}>Refresh</button>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
      {items && items.length === 0 && <p>Nothing to review.</p>}
      {items && items.map((item) => (
        <article key={item.cardNumber} style={{ border: "1px solid #ccc", padding: 12, margin: "12px 0" }}>
          <h3>New file</h3>
          <FileLine f={item.file} />
          <h3>Possible matches</h3>
          {item.candidates.map((c) => (
            <div key={c.cardNumber} style={{ margin: "8px 0" }}>
              <FileLine f={c} />
              <em>{c.reasons.join("; ")}</em>
              <br />
              <button disabled={busyCard === item.cardNumber}
                onClick={() => decide(item.cardNumber, "DUPLICATE_OF", c.cardNumber)}>
                Same person: link to {c.cardNumber}
              </button>
            </div>
          ))}
          <button disabled={busyCard === item.cardNumber}
            onClick={() => decide(item.cardNumber, "NOT_DUPLICATE")}>
            Different person: clear the flag
          </button>
        </article>
      ))}
    </section>
  );
}
