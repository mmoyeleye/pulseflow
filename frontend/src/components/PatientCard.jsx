import './PatientCard.css';

const PAY_LABEL = {
  PENDING_PAYMENT: "Awaiting payment",
  PENDING_COVERAGE: "Awaiting insurance check",
  PAID: "Paid",
  COVERED: "Insurance confirmed",
  WAIVED: "Fee waived",
  NOT_REQUIRED: "Emergency",
};

export default function PatientCard({ patient, highlight = false }) {
  const isEmergency = patient.urgency === 'EMERGENCY' || patient.patientType === 'EMERGENCY';
  const notReady = patient.ready === false;
  const badge = {
    display: 'inline-block', fontSize: 12, fontWeight: 600, padding: '2px 8px',
    borderRadius: 10, marginRight: 6,
  };

  return (
    <article
      className={[
        'patient-card',
        isEmergency ? 'is-emergency' : '',
        highlight ? 'is-highlight' : ''
      ].join(' ')}
      style={notReady ? { opacity: 0.7 } : undefined}
    >
      <header className="patient-card__header">
        <span className="patient-card__queue">Queue #{patient.queueNumber ?? '—'}</span>
        {isEmergency && <span className="patient-card__tag">EMERGENCY</span>}
      </header>

      <h3 className="patient-card__name">{patient.name}</h3>

      {patient.paymentStatus && (
        <p style={{ margin: '4px 0' }}>
          <span style={{ ...badge, background: notReady ? '#fef3c7' : '#dcfce7', color: notReady ? '#92400e' : '#166534' }}>
            {PAY_LABEL[patient.paymentStatus] || patient.paymentStatus}
          </span>
          {patient.idConfirmed === false && (
            <span style={{ ...badge, background: '#e0e7ff', color: '#3730a3' }}>ID not yet confirmed</span>
          )}
        </p>
      )}
      {patient.recordFlag === 'POSSIBLE_DUPLICATE' && (
        <p role="alert" style={{ margin: '4px 0', color: '#b45309', fontSize: 13 }}>
          Possible duplicate file. Check identity before treatment.
        </p>
      )}

      <dl className="patient-card__meta">
        <div>
          <dt>Card</dt>
          <dd>{patient.cardNumber || '—'}</dd>
        </div>
        <div>
          <dt>Visit</dt>
          <dd>{patient.purposeLabel || '—'}</dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd>{patient.patientType}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{patient.phone || '—'}</dd>
        </div>
        <div>
          <dt>Stage</dt>
          <dd>{patient.currentStage || '—'}</dd>
        </div>
      </dl>
    </article>
  );
}
