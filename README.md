# PulseFlow GOPD

PulseFlow is a serverless patient-flow system for a General Outpatient Department (GOPD). It covers patient file creation, visit registration, payment and coverage gates, queue management, patient self-service, and audited staff activity.

The repository contains a React PWA, AWS Lambda handlers, and an AWS SAM infrastructure template.

> **Prototype status:** the system has staff and patient Cognito authentication, but it is not a substitute for a certified hospital information system. Review the [security and operational limitations](#security-and-operational-limitations) before using real patient data.

## Features

### Patient-facing

- Open a patient file with demographic details and consent
- Create a patient account or use the card-number/PIN flow
- Schedule visits and view visit history
- Look up today's queue position using a card number
- Set or reset a PIN and view payment/status information
- Install the frontend as a PWA

### Reception and records

- Register a new patient file and issue a registration reference
- Register a visit against an existing card number
- Detect and review possible duplicate files
- Reset a patient's PIN after identity verification

### Cashier and verification

- Record file-opening and visit payments
- Apply exemptions or coverage decisions
- Void a payment
- Review payment activity

### Clinical staff

- View the GOPD queue, ordered by priority and FIFO
- Call the next patient who has passed the required payment/coverage gate
- Mark a consultation completed
- Retry pending call/completion actions after a network interruption

### Administration

- Cognito-backed staff accounts with role groups
- Supervisor audit-log access
- Audit events for patient, visit, payment, PIN, duplicate-review, call, and completion actions

## System architecture

```text
Patient / staff browser
          |
          | HTTPS
          v
React 19 PWA (Vite)
  - Cognito ID tokens
  - PWA app-shell cache
  - IndexedDB offline queue
          |
          v
Amazon API Gateway REST API
  - Staff Cognito authorizer
  - Patient Cognito authorizer
  - Public status, registration-status,
    visit-type, PIN, and booking routes
          |
          v
AWS Lambda (Node.js 24)
  - Patient, visit, queue, payment,
    booking, duplicate, and audit handlers
          |
          v
Amazon DynamoDB
  - Encounters table
  - Events table
  - Audit-events table
```

The AWS SAM template is [`template-api-only.yaml`](template-api-only.yaml). It provisions the API, Cognito user pools and groups, Lambda functions, DynamoDB tables, IAM policies, throttling settings, CORS, and CloudFormation outputs.

### Main components

| Component | Location | Role |
| --- | --- | --- |
| Patient application | [`frontend/src/App.jsx`](frontend/src/App.jsx) | Patient-facing tabs and routing |
| Staff application | [`frontend/src/components/StaffApp.jsx`](frontend/src/components/StaffApp.jsx) | Role-filtered staff navigation |
| API client | [`frontend/src/services/api.js`](frontend/src/services/api.js) | API requests and authentication headers |
| Auth client | [`frontend/src/services/auth.js`](frontend/src/services/auth.js) | Cognito sign-in, sign-up, refresh, and session storage |
| Queue state | [`frontend/src/context/QueueContext.jsx`](frontend/src/context/QueueContext.jsx) | Queue polling and offline action handling |
| Offline storage | [`frontend/src/offline/`](frontend/src/offline/) | IndexedDB pending actions and synchronization |
| Backend handlers | [`backend/lambdas/`](backend/lambdas/) | Lambda business logic |
| Infrastructure | [`template-api-only.yaml`](template-api-only.yaml) | AWS SAM deployment |

## Staff roles

The staff Cognito pool includes these groups:

- `RECEPTION`
- `CASHIER`
- `VERIFICATION`
- `CLINICIAN`
- `SUPERVISOR`
- `RECORDS`

The supervisor role is allowed across role-protected actions. Lambda handlers perform role checks in addition to API Gateway Cognito verification.

Create staff users through Cognito administration and assign the appropriate group. The staff pool is configured with administrator-only user creation.

## Patient and visit flow

1. Reception or a patient creates a patient file.
2. File-opening payment is recorded, or an exemption is applied.
3. A permanent card number is issued when the file becomes active.
4. Reception or the patient schedules a visit for a purpose of visit.
5. The visit receives a visit reference and queue number.
6. Cash, insurance, or emergency rules determine whether the visit is cleared.
7. A clinician calls the next cleared patient.
8. The clinician marks the consultation completed.
9. The visit, payment, call, and completion events are recorded in audit logs.

The visit and payment handlers are under active development; validate the configured fee, purpose, and coverage rules with the hospital before deployment.

## API surface

The deployed API is defined in [`template-api-only.yaml`](template-api-only.yaml). Major route groups include:

| Route group | Authentication | Purpose |
| --- | --- | --- |
| `/register`, `/patient/profile`, `/patient/history`, `/patient/visit` | Patient Cognito | Patient file and account operations |
| `/status/lookup`, `/register/status`, `/visit-types`, `/pin/set`, `/visits` | Public | Queue lookup, file status, PIN setup, visit types, and booking |
| `/patients`, `/checkin`, `/queue/*`, `/patients/*` | Staff Cognito | Registration, check-in, queue, and patient status |
| `/duplicates/*` | Staff Cognito | Duplicate-file review |
| `/cashier/*` | Staff Cognito | File/visit payment and coverage operations |
| `/audit` | Staff Cognito | Supervisor audit log |

The template also includes a `SyncEventsFunction` source directory, but no matching SAM Lambda resource or API route is currently declared in the template.

## Local frontend development

### Prerequisites

- Node.js 20.19+ or 22.12+ (compatible with the frontend toolchain)
- npm
- A deployed backend and its CloudFormation outputs

### Install and configure

```bash
cd frontend
npm install
```

Create `frontend/.env.local`:

```dotenv
VITE_API_URL=<APIEndpoint>
VITE_COGNITO_REGION=<AWS region>
VITE_COGNITO_CLIENT_ID=<StaffUserPoolClientId>
VITE_PATIENT_COGNITO_CLIENT_ID=<PatientUserPoolClientId>
```

Do not use the staff app client ID for the patient app client.

Start the frontend:

```bash
npm run dev
```

### Frontend scripts

```bash
npm run dev      # Vite development server
npm run build    # Production build
npm run preview  # Preview the production build
npm run lint     # ESLint
```

The PWA service worker is disabled by the Vite PWA development configuration. Test installability and cached-app behavior with `npm run build` followed by `npm run preview`.

## Backend deployment

### Prerequisites

- AWS CLI v2
- AWS SAM CLI
- AWS credentials with permission to create the resources in the template
- An AWS region that supports the configured Lambda runtime

The template uses the Node.js 24 Lambda runtime and creates retainable Cognito user pools.

### 1. Create the field encryption key

The patient-registration handler encrypts sensitive fields with a 32-byte AES key stored in AWS Systems Manager Parameter Store.

For `dev` in PowerShell:

```powershell
$key = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))"
aws ssm put-parameter `
  --name "/pulseflow/dev/field-key" `
  --type "SecureString" `
  --value $key `
  --overwrite
```

If deploying another environment, change both the parameter name and the SAM `Environment` parameter. The template expects `/pulseflow/<environment>/field-key`.

### 2. Build and deploy

From the repository root:

```bash
sam build --template-file template-api-only.yaml
sam deploy --template-file .aws-sam/build/template.yaml --stack-name pulseflow-dev --parameter-overrides Environment=dev FileOpeningFee=4500 --capabilities CAPABILITY_IAM --resolve-s3 --region us-west-2
```

Replace `pulseflow-dev`, `dev`, `4500`, and `us-west-2` with the intended deployment values.

`FileOpeningFee` is a configurable placeholder. Confirm the hospital's real fee before production use.

### 3. Read the outputs

```bash
aws cloudformation describe-stacks --stack-name pulseflow-dev --query "Stacks[0].Outputs"
```

Use `APIEndpoint`, `StaffUserPoolClientId`, `PatientUserPoolClientId`, and the AWS region to populate `frontend/.env.local`.

## Offline behavior

The PWA caches the application shell and uses IndexedDB to queue:

- `CALL_NEXT`
- `UPDATE_STATUS`

Pending actions are synchronized on reconnection and during queue polling. The app displays the pending count and a status notice. API responses are not cached by the service worker.

Offline support does not currently queue patient registration, file creation, check-in, booking, or payment actions.

## Testing and validation

There is currently no automated unit or integration test suite in the repository.

The root [`loadtest.mjs`](loadtest.mjs) script performs a basic registration and queue load check:

```bash
node loadtest.mjs <API_BASE> [count] [concurrency]
```

Example:

```bash
node loadtest.mjs https://abc123.execute-api.us-west-2.amazonaws.com/dev 200 10
```

The script sends check-ins, checks queue ordering and positions, and tests duplicate/invalid-input responses. It requires an API endpoint that accepts the requests and does not provision test data or clean it up.

Run the frontend checks before deployment:

```bash
cd frontend
npm run lint
npm run build
```

## Repository layout

```text
frontend/
  src/
    components/       Patient, reception, cashier, queue, and audit views
    context/          Queue state and polling
    offline/          IndexedDB queue and sync engine
    services/         API and Cognito clients
backend/lambdas/
  audit-log/
  cashier/
  call-next/
  checkin/
  duplicate-review/
  get-patient/
  get-queue/
  patient-booking/
  patient-lookup/
  patient-register/
  sync-events/
  update-status/
template-api-only.yaml
loadtest.mjs
```

## Security and operational limitations

- This is a prototype. Conduct a formal security, privacy, clinical-safety, and compliance review before production use.
- Cognito authorizers verify staff/patient tokens, and handlers perform role checks, but deployment and group provisioning must be operated carefully.
- The API template uses `AllowOrigin: '*'`; restrict CORS for a production deployment.
- File and patient data handling, encryption, backups, retention, deletion, breach response, consent, and audit retention need hospital-approved policies.
- Sensitive field encryption depends on the SSM key existing before registration calls occur.
- Staff and patient groups/policies should be reviewed against the least-privilege requirements of each deployment.
- Offline behavior is limited to queue-call and status-completion actions.
- Queue lookups depend on the server date. Confirm the intended time zone and midnight behavior for the deployment.
- Emergency priority and coverage rules are workflow decisions that require clinical and operational approval.
- The load-test script and manual checks are not a substitute for an automated test suite or clinical acceptance testing.
- The repository includes several planning and report documents whose statements may describe earlier or target-state versions. Use the source code and SAM template as the implementation authority.

## Documentation

The repository includes planning and reference documents at the root and Word deployment/manual/report documents in [`docs/`](docs/). These may describe earlier milestones or target requirements, so verify claims against the current source and template.

## License

See [`LICENSE`](LICENSE).
