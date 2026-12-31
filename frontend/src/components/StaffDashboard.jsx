import { useQueue } from '../context/QueueContext';
import PatientCard from './PatientCard';
import './StaffDashboard.css';

export default function StaffDashboard() {
  const {
    queue, loading, error, lastCalled, lastUpdated,
    isOnline, pendingCount, notice,
    callNext, complete, refresh
  } = useQueue();
  const emergencies = queue.filter((p) => p.urgency === 'EMERGENCY').length;
  // Patients who have not paid or been cleared cannot be called yet
  const cleared = queue.filter((p) => p.ready !== false).length;
  const awaiting = queue.length - cleared;

  return (
    <section className="staff">
      <header className="staff__top">
        <div>
          <h2 style={{ marginBottom: 4 }}>Queue: general outpatients</h2>
          <p className="staff__meta muted" style={{ margin: 0 }}>
            {cleared} ready to be seen · {awaiting} awaiting payment or insurance · {emergencies} emergency · updated{' '}
            {lastUpdated ? lastUpdated.toLocaleTimeString() : '—'}
          </p>
        </div>
        <div className="staff__actions">
          <button className="btn btn--primary btn-primary" onClick={callNext} disabled={loading || cleared === 0}>
            {loading ? 'Working…' : 'Call next patient'}
          </button>
          <button className="btn" onClick={refresh} disabled={loading}>
            Refresh
          </button>
        </div>
      </header>

      {!isOnline && <div className="alert warn">Offline. Showing the last queue we received.</div>}
      {pendingCount > 0 && <div className="alert info">{pendingCount} action(s) waiting to sync.</div>}
      {notice && <div className="alert info">{notice}</div>}
      {error && <div className="alert" role="alert">{error}</div>}
      {queue.length > 0 && cleared === 0 && (
        <div className="alert warn">
          Nobody can be called yet. The waiting patients must pay at the cashier or be cleared by the verification desk first.
        </div>
      )}

      {lastCalled && (
        <div className="card">
          <h3>With you now</h3>
          <PatientCard patient={lastCalled} highlight />
          <button className="btn btn--primary btn-primary" onClick={() => complete(lastCalled)} disabled={loading} style={{ marginTop: 10 }}>
            Mark consultation completed
          </button>
        </div>
      )}

      {queue.length === 0 ? (
        <div className="empty muted">No patients waiting</div>
      ) : (
        <ol className="staff__list">
          {queue.map((p) => (
            <li key={p.patientId}>
              <div className="staff__position">{p.position}</div>
              <PatientCard patient={p} />
              <div className="staff__wait">
                {p.ready === false ? 'Not cleared' : p.estimatedWaitMinutes == null ? '' : `${p.estimatedWaitMinutes} min`}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
