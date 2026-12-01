# Changes in this release
- Landing page now shows all five portals (Admin, Customer, Manager, Employee, Vendor) with links to each login.
- Role-name consistency: EXPERT_REVIEWER accepted alongside reviewer (Expert Workbench, Admin employees, Manager team/assignment views).
- Staff creation form no longer offers `reviewer` (backend validator only supports admin/manager/accountant/viewer).
- Legacy "Role Dashboards (5)" hub is now admin-only (nav and route guarded).
- Customer registration reworded: it registers a new firm (admin); customers are invited by the firm.
- Tests: 54/54 pass; production build succeeds.
Not done (needs backend): vendor/customer endpoints and live flows were not tested against a running backend.

## Fixes after running the app locally
- Admin/Manager/etc. dashboards were unstyled with giant icons: `shared/styles/app-shell.css` was never imported. Now imported in `app/router.jsx`.
- `/app/billing` crashed with `fmtMoney is not defined`: helper renamed/used consistently in `views/billing-ledger.jsx`.
- `/api/v1/api/v1/departments` 404: `DepartmentCasesPanel` now strips a trailing `/api/v1` from the configured base.
- `/app/user` (and `/`, `/app`, any unknown `/app/*`) caused a redirect loop: the fallback now sends the user to their role home.
- Clean URLs: the app now uses BrowserRouter (`/admin`, `/manager`, `/user`, `/employee`, `/vendor`). Old `#/…` links are converted automatically. `/customer` redirects to `/user` (same Customer portal).
- Production hosting needs an SPA rewrite to `/index.html` (`public/_redirects` for Netlify and `vercel.json` for Vercel are included; `vite dev` and `vite preview` already do this).
- Tests: 58/58 pass (4 new regression tests).

## Landing, recovery and dashboard crawl
- New landing page (hero + working portal links); `.gate` layout no longer overridden by `.co-gate` rule.
- "Forgot password?" on generic sign-in; root `/forgot-password` and `/reset-password` routes.
- Fixed crashes: Vendor Invoices (missing `useVendorAccount` import), Vendor Profile (`IC` import), Admin `updateUser` (undefined `body`).
- Tests: 60/60 pass.

## Sign-up pages for every role
- New `/admin/register`, `/manager/register`, `/employee/register` (plus existing `/user/register`, `/vendor/register`). Every login links to its sign-up, every sign-up links back to sign in, and all of them link across the five portals; the landing page lists all five sign-ups.
- Admin sign-up = create account + create firm (existing `/auth/register` + `/companies`), then opens the Admin dashboard.
- Manager/Employee sign-up posts an access request to `POST /auth/request-access` (new, backend must implement; role is decided server-side). Errors are shown, never faked.
- Not run here: no node_modules/network in this sandbox, so `npm test` and `npm run build` were not executed (files only syntax-checked with esbuild).

## Dashboards / customer & vendor access
- `/user/register` now creates a CUSTOMER (client org + CLIENT_ADMIN) via new `POST /clients/register`, signs in and opens `/user/dashboard`. Before, it created a firm admin and landed on the Admin dashboard.
- Vendor sign-up now fails with a clear message when no firm exists (it used to create an orphan vendor tied to 'default-firm').
- AuthGuard waits for session restore, so refreshing any dashboard no longer bounces to login.

## Portal login no longer hijacked by another account's session
- Cause of "customer/vendor/employee/manager login opens the admin dashboard": the browser keeps ONE session token. If an admin was already signed in, opening any other portal's login/sign-up page instantly redirected to the admin dashboard, so the form never appeared.
- Now each auth page redirects only when the signed-in user belongs to THAT portal. Otherwise it shows the form plus a notice ("signed in as … — Open my dashboard / Sign out"). Signing in replaces the session.
- Role guards unchanged: a user typing another role's URL is still redirected to their own dashboard; backend `requireRole` still enforces it server-side.
