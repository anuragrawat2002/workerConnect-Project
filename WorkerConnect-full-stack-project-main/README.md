# WorkerConnect

A full-stack marketplace connecting local skilled workers (painters, electricians, plumbers, mechanics, etc.) with nearby customers, using GPS-based search.

## Stack
- **Frontend:** React 18 + Vite + Tailwind CSS + React Router + Axios + React Hook Form + Framer Motion + Leaflet
- **Backend:** Node.js + Express + MongoDB (Mongoose) + JWT + Multer + Cloudinary + bcrypt
- **Deployment:** Vercel (frontend) · Render (backend) · MongoDB Atlas (database)

## What's implemented
- Worker registration (with GPS capture, photo upload to Cloudinary) & login
- Customer registration & login (no login required to browse/search)
- Geospatial "nearest workers" search using MongoDB `$geoNear` (2dsphere index) — filters by category, keyword, radius (5/10/20/50 km), sort by nearest/rating/wage/availability
- Worker profile page with map, skills, reviews, call/WhatsApp/share
- Review system: rate, comment, like, report
- Worker dashboard: edit profile, change availability, upload photo, view stats/notifications, delete account
- Bookings: customers book workers; workers accept / complete / cancel (feeds the admin statistics)
- Complaints: customers and workers can report profiles; flagged reviews land in the same queue
- **Online payments** (Razorpay): server-priced bookings, commission, refunds, webhooks, worker earnings and payouts - see [Payments](#payments-commission--worker-earnings-razorpay)
- **Admin dashboard** (separate console at `/admin`): live statistics, charts, verification queue, user/worker management, category management, reports, reviews and audit logs - see [Admin dashboard](#admin-dashboard)
- Dark mode, skeleton loading states, toast notifications, pagination, responsive glassmorphism UI
- Rate limiting, helmet, input validation, centralized error handling

## What needs a third-party key before it works
- **Cloudinary** — set `CLOUDINARY_*` vars in backend `.env`, or photo upload will fail
- **MongoDB Atlas** — set `MONGO_URI`
- **OTP login / forgot password** — stubbed with `501 Not Implemented`; wire up Twilio/MSG91 (SMS) or SendGrid (email) and fill in `authController.js`
- **"Enter City" search** (without GPS) — currently falls back to an unfiltered list; add a geocoding call (e.g. OpenStreetMap Nominatim) to convert city name → lat/lng before hitting `/api/workers`

## Local Setup

### Backend
```bash
cd backend
cp .env.example .env   # fill in MONGO_URI, JWT_SECRET, CLOUDINARY_* keys
npm install
npm run seed            # seeds the 15 worker categories
npm run dev              # http://localhost:5000
```

### Frontend
```bash
cd frontend
cp .env.example .env
npm install
npm run dev               # http://localhost:5173
```

### Creating an admin account
There is no public admin signup (by design). Create one from the backend folder:
```bash
ADMIN_NAME="Site Admin" ADMIN_MOBILE=9999999999 ADMIN_PASSWORD='use-a-strong-password' npm run create-admin
```
If a user with that mobile already exists it is promoted to admin. Then sign in at **http://localhost:5173/admin/login**.

### Optional: demo data
To see the dashboard with realistic numbers during development:
```bash
npm run seed:demo             # ~40 customers, 30 workers, 160 bookings, reviews, reports, logs (password: Demo@1234)
npm run seed:demo -- --reset  # removes everything the script created
```
Never run this against production. The dashboard itself never fabricates numbers - every figure is computed from MongoDB on each request.

## Payments, commission & worker earnings (Razorpay)

Customers pay online through **Razorpay Checkout**; WorkerConnect keeps a configurable commission and the worker is paid the rest after the job is done. Everything is recorded in MongoDB (`payments`, `payouts`, `webhookevents`, `notifications`, plus the commission snapshot on each booking).

### How a payment flows
1. Customer opens a worker and picks days/hours. **The backend prices the booking** from the worker's rate - the browser only sends *which* worker and *how many* days/hours. The price breakdown (service price, platform fee if charged separately, tax, discount, total, who gets what) comes from the server too.
2. Customer pays from the booking dialog or later from **My Bookings -> Pay now**. `POST /api/payments/orders` creates the Razorpay order **on the server** with the server-calculated amount (an open order with the same amount is re-used, so closing the checkout never creates duplicates).
3. Razorpay Checkout opens (public key id only). On success the browser sends `order_id / payment_id / signature` to `POST /api/payments/verify`.
4. The backend (a) verifies the HMAC signature with the key secret (constant-time), (b) fetches the payment **from Razorpay's API** and checks order id, amount and currency, (c) captures it if it is only *authorized*, and only then (d) marks the payment and booking **paid**. A frontend "success" alone never marks anything paid.
5. If the customer closes the browser, the **webhook** (`payment.captured`, `order.paid`...) or the 10-minute **reconciler** completes the same idempotent step from Razorpay's records.
6. Customer and worker get in-app notifications (bell icon in the navbar).

### Commission
Admin -> **Payment Settings**: commission %, optional fixed fee, tax % (on the platform fee), who pays the fee (*deducted from the worker* or *added on top for the customer*), cancellation policy, payout hold period. Example: service Rs 1,000 at 10% -> customer pays Rs 1,000, worker earns Rs 900, WorkerConnect earns Rs 100. The rate is **snapshotted on every payment**, so changing it never alters history. Discounts are supported by the pricing engine (platform-funded) but there is no coupon feature yet, so none are applied.

### Cancellations & refunds
- Worker/admin cancels, or customer cancels before the worker accepts -> **100%** refund.
- Customer cancels an accepted job >= 24h ahead -> 100%; later -> 50% (both configurable). The customer sees the exact refund before confirming.
- Refunds are created through Razorpay from the backend, recorded with the refund id, and only shown as **refunded** once Razorpay reports `processed` (webhook / reconciler confirm pending ones). Worker earnings and platform commission are reduced proportionally.
- Refunds cannot exceed the amount paid (atomic reservation - concurrent requests cannot over-refund) and are blocked once the worker payout was already sent.
- A second successful payment for an already-paid booking (e.g. two checkout tabs) is detected by a unique database index, recorded as a duplicate and **refunded automatically**.

### Worker earnings & payouts
Worker dashboard -> **Earnings & payouts**: completed jobs, service value, commission deducted, earnings, pending / paid-out / held amounts, history with references, and the worker's payout details (UPI ID, or bank account encrypted with `PAYOUT_ENCRYPTION_KEY`).
A payout is created when the customer pays, stays *held* until the job is marked completed (workers can only complete **paid** jobs - configurable), then becomes eligible after the hold period (default 24h). One payout per booking (unique index) so nothing is paid twice.

**Payouts are manual by default - they are NOT automatic.** Admin -> **Worker Payouts**: see the destination (audited), **Approve**, send the money from your bank/UPI, then **Mark paid** with the transaction reference. Nothing shows as paid before that.

### Razorpay Route (automatic split) - read before enabling
Ordinary Checkout does **not** split money between you and workers. Razorpay's marketplace product for that is **Route**, which needs activation by Razorpay on your account and has eligibility requirements (at the time of writing: a minimum business turnover, KYC/linked-account onboarding and a payer-payee transparency declaration - confirm the current rules at https://razorpay.com/docs/payments/route/ or with Razorpay support). Early-stage / student projects usually do not qualify yet, which is why manual payouts are the default.
If Route is activated for you: set `RAZORPAY_ROUTE_ENABLED=true`, create each worker's linked account in the Razorpay dashboard, paste the `acc_...` id in Admin -> Worker Payouts -> (eye icon) and use **Transfer via Route**. The code creates the transfer from the captured payment, prevents duplicates (status claim + lookup of existing transfers), tracks `transfer.processed` / `transfer.failed` webhooks and allows retrying failed transfers. **This path is covered by automated tests against a simulated Razorpay but has not been run against a real Route account** - test it in Razorpay test mode first.

### Environment variables
| Variable | Where | Notes |
|---|---|---|
| `RAZORPAY_KEY_ID` | backend | `rzp_test_...` in development, `rzp_live_...` in production |
| `RAZORPAY_KEY_SECRET` | backend only | never in frontend / Git |
| `RAZORPAY_WEBHOOK_SECRET` | backend only | the secret you type when creating the webhook |
| `PAYOUT_ENCRYPTION_KEY` | backend | `openssl rand -hex 32`; enables bank-account storage |
| `RAZORPAY_ROUTE_ENABLED` | backend | `false` unless Route is active |
| `VITE_RAZORPAY_KEY_ID` | frontend | public key id only (optional - the order response also carries it) |

- **Local:** put the backend ones in `backend/.env` and `VITE_RAZORPAY_KEY_ID` in `frontend/.env`. Webhooks only reach public URLs, so for local webhook testing run a tunnel (e.g. `ngrok http 5000`) and register `https://<tunnel>/api/webhooks/razorpay`; without it payments still complete via the verify endpoint and the reconciler.
- **Render (backend):** Dashboard -> your service -> Environment -> add the four secrets (they are declared in `render.yaml` with `sync: false`, so they are never stored in Git).
- **Vercel (frontend):** Project -> Settings -> Environment Variables -> `VITE_RAZORPAY_KEY_ID` (and `VITE_API_URL`), then redeploy.
- **Webhook:** Razorpay Dashboard -> Settings -> Webhooks -> URL `https://<your-render-app>.onrender.com/api/webhooks/razorpay`, your secret, events: `payment.authorized, payment.captured, payment.failed, order.paid, refund.created, refund.processed, refund.failed` (+ `transfer.processed, transfer.failed` if you use Route). Admin -> Payment Settings shows the exact URL and what is configured.
- Going live: switch to live keys only after the checklist below passes in test mode; create a **separate** live webhook.

### Testing in Razorpay Test Mode
Automated (no Razorpay account needed - uses a simulated Razorpay client and a real MongoDB):
```bash
cd backend
TEST_MONGO_URI=mongodb://127.0.0.1:27017/workerconnect_paytest npm test   # 46 tests
```
It covers: successful & failed payment, invalid signature, amount/order mismatch, authorized->capture, duplicate and out-of-order webhooks, checkout closed / timeout (sync + reconciler), duplicate-payment prevention, commission math (2000 random cases) and snapshots, cancellation policy, full/partial/pending/failed refunds, concurrent refund race, payout approval flow, Route transfers, price tampering, secret/PII leak checks and revenue figures vs an independent recomputation.

Manual end-to-end with real Razorpay **test** keys (do this before going live):
1. Customer books a worker -> pay with Razorpay test methods (card `4111 1111 1111 1111`, any future expiry/CVV, any OTP; UPI `success@razorpay`; failure: UPI `failure@razorpay`). Confirm booking shows **Paid** and the payment appears in Admin -> Payments.
2. Pay with the failure UPI -> booking stays unpaid, retry works. Close the checkout midway -> reopen **Pay now** (same order).
3. Cancel a paid booking -> refund appears in Admin -> Payments -> Details and in the Razorpay dashboard; status becomes *Refunded* only when Razorpay marks it processed.
4. Worker accepts, completes, admin approves + marks the payout paid; worker dashboard shows the reference.
5. In Razorpay -> Webhooks use "Send test webhook" / check delivery logs for 2xx responses.

### Development roadmap
| Phase | Scope | Status |
|---|---|---|
| 5 | Booking system and payment architecture (bookings, payment/payout models, pricing engine) | done |
| 6 | Razorpay Checkout and payment verification | done |
| 7 | Commission and worker earnings | done |
| 8 | Refunds, webhooks and payouts (manual; Route optional) | done |
| 9 | Real-time chat | planned |
| 10 | Live tracking | planned |
| 11 | Notifications (basic in-app notifications exist; push/SMS/email planned) | partial |
| 12 | Admin dashboard and revenue analytics | done (extend with exports/GST reports later) |
| 13 | Testing (automated payment suite above; add frontend unit tests & real test-mode run) | in progress |
| 14 | Deployment (Vercel + Render + Atlas; set the env vars and webhook above) | your step |

## Admin dashboard

Open `/admin` (separate layout and a separate login session from the public site; admin accounts cannot sign in on the normal login page, and the admin token lives under its own key, expires after `ADMIN_JWT_EXPIRES_IN` - default 8h, and is re-checked against the database role on every request). Failed admin logins are rate-limited and written to the activity log.

| Page | What the admin can do |
|---|---|
| Overview | Total users / workers / customers, active & online workers, pending verification requests, total / pending / accepted / completed / cancelled bookings, open reports, flagged reviews; booking-trend, booking-status, user-growth and popular-category charts (7d / 30d / 90d / 12m); recent bookings & registrations |
| Verifications | Review pending worker profiles, **verify** or **reject** (reason is shown to the worker, who can fix and re-apply) |
| Users & Workers | Search/filter, **suspend / reactivate** (with reason), delete, verify; workers show online status, bookings and last-seen |
| Bookings | All bookings, filter by status / category |
| Categories | Add, rename (cascades to workers & bookings), pick icon, activate/deactivate, delete (blocked while in use) |
| Reports | Complaint queue (open / in review / resolved / dismissed) with quick actions: suspend the reported account, delete a reported review |
| Reviews | Browse all reviews, see flagged ones, keep or delete |
| Activity Logs | Audit trail: registrations, logins, bookings, reviews, reports and every admin action (filter by event, actor, text, date) |

### How the numbers are defined
- **Total registered users** = customers + workers (admin accounts are excluded).
- **Online workers** = not suspended, availability is not *Offline*, and seen within `ONLINE_WINDOW_MINUTES` (default 5). "Seen" is refreshed on login, on any authenticated request, and by a 2-minute heartbeat the worker app sends while the tab is open.
- **Active workers** = not suspended and seen within `ACTIVE_WINDOW_DAYS` (default 30).
- **Verification requests** = workers who are not verified and not rejected. Existing workers (created before this feature) count as pending until an admin verifies them.
- Charts bucket by day in `ADMIN_TIMEZONE` (default `Asia/Kolkata`).

### Notes for existing deployments
- Worker `occupation` is no longer a hard-coded enum: it must match an **active category**, so admin-created categories work. Run `npm run seed` once if the categories collection is empty (registration is not blocked while it is empty).
- New collections: `bookings`, `reports`, `activitylogs`. New worker fields: `verificationStatus`, `verificationNote`, `verifiedAt`, `suspensionReason`, `suspendedAt`. Old documents keep working without migration.
- Fixed: `recalculateWorkerRating` now casts the worker id to an ObjectId. Previously `aggregate()` received a string and never matched, so a worker's rating was reset to 0 after each review.

## Deployment
1. **MongoDB Atlas** — create a free cluster, whitelist `0.0.0.0/0` (or Render's IPs), copy the connection string into `MONGO_URI`.
2. **Backend → Render** — new Web Service, root directory `backend`, build `npm install`, start `npm start`. Add the env vars from `.env.example` in the Render dashboard (a starter `render.yaml` is included).
3. **Frontend → Vercel** — import the `frontend` folder, framework preset "Vite", set `VITE_API_URL` to your Render backend URL + `/api`.
4. Update `CLIENT_URL` in the backend env to your Vercel domain (for CORS).

## Project Structure
```
backend/
  config/       # db.js, cloudinary.js
  controllers/  # auth, worker, review, booking, report, admin/ (auth, stats, manage, moderation)
  models/       # Worker, User, Review, Category, ContactRequest, Booking, Report, ActivityLog
  routes/       # authRoutes, workerRoutes, reviewRoutes, adminRoutes, categoryRoutes
  middleware/   # authMiddleware, uploadMiddleware, errorMiddleware, validateMiddleware
  utils/        # geo.js (Haversine), generateToken.js, seed.js
  server.js

frontend/src/
  components/   # Navbar, Footer, WorkerCard, SearchBar, MapView, FilterPanel, StarRating, ProtectedRoute...
  pages/        # Home, SearchResults, WorkerProfile, WorkerRegister, CustomerRegister, Login, WorkerDashboard, MyBookings
  pages/admin/  # AdminApp, AdminLogin, Overview, Verifications, People, Bookings, Categories, Reports, Reviews, Logs
  context/      # AuthContext, ThemeContext
  hooks/        # useGeolocation, useDebounce
  services/     # api.js, authService, workerService, reviewService
  utils/        # constants.js, format.js
```

## API Endpoints
| Method | Endpoint | Access |
|---|---|---|
| POST | /api/auth/register/worker | Public |
| POST | /api/auth/register/customer | Public |
| POST | /api/auth/login | Public |
| GET | /api/auth/me | Private |
| GET | /api/workers?lat=&lng=&radius=&category=&keyword=&sortBy= | Public |
| GET | /api/workers/featured | Public |
| GET | /api/workers/:id | Public |
| PUT | /api/workers/update | Private (worker) |
| PUT | /api/workers/availability | Private (worker) |
| DELETE | /api/workers | Private (worker) |
| GET | /api/workers/dashboard/me | Private (worker) |
| POST | /api/workers/:id/contact | Public |
| POST | /api/reviews | Private (customer) |
| GET | /api/reviews/:workerId | Public |
| PUT | /api/reviews/:id/like | Private (customer) |
| PUT | /api/reviews/:id/report | Private (customer) |
| POST | /api/bookings | Private (customer) |
| GET | /api/bookings | Private (customer / worker - own bookings) |
| PUT | /api/bookings/:id/status | Private (customer / worker) |
| POST | /api/reports | Private (customer / worker) |
| PUT | /api/workers/request-verification | Private (worker) |
| POST | /api/admin/auth/login | Public (rate limited, admin accounts only) |
| GET | /api/admin/me, /stats | Private (admin) |
| GET | /api/admin/analytics/bookings-trend\|user-growth\|popular-categories | Private (admin) |
| GET | /api/admin/recent/registrations, /bookings, /logs | Private (admin) |
| GET | /api/admin/users, /workers, /verifications | Private (admin) |
| PUT | /api/admin/workers/:id/verify\|reject\|suspend\|reactivate | Private (admin) |
| PUT | /api/admin/users/:id/suspend\|reactivate | Private (admin) |
| DELETE | /api/admin/users/:id, /workers/:id | Private (admin) |
| GET/POST/PUT/DELETE | /api/admin/categories | Private (admin) |
| GET / PUT | /api/admin/reports, /reports/:id | Private (admin) |
| GET / DELETE / PUT | /api/admin/reviews, /reviews/:id, /reviews/:id/dismiss-report | Private (admin) |
| GET | /api/categories | Public |
