# Eventora — Event Ticket Booking

Eventora is a responsive event-discovery and ticket-booking application built for the Event Ticket Booking System kata. Customers can search upcoming experiences, book tickets, and manage cancellations. Administrators can create and maintain the event catalogue.

## Features

- React single-page app with responsive layouts and keyboard-visible focus states
- Registration and login with bcrypt password hashing and expiring JWTs
- Event search by name, venue, category, inclusive date range, and ticket-price range
- Admin event creation, editing, deletion, and seat replenishment
- Transactional ticket booking and cancellation with seat restoration
- SQLite persistence, booking price snapshots, and ownership checks
- API integration tests with Vitest and Supertest

## Technology

- React 18, Vite, HTML5, CSS3, Tailwind CSS
- Node.js and Express
- SQLite via `better-sqlite3`
- JWT authentication and bcryptjs password hashing
- Vitest, Supertest, and V8 coverage

## Run locally

Requirements: Node.js 20 or newer and npm.

```powershell
npm install
Copy-Item .env.example .env
npm run seed
```

Set a private, random `JWT_SECRET` in `.env`, then start the app:

```powershell
npm run dev
```

Open `http://localhost:5173`. The API listens on `http://localhost:4000`; SQLite data is stored in `data/eventora.db`. Set `VITE_API_URL` if the frontend needs to use a different API origin.

`npm run seed` adds five sample events only when the event table is empty. It is safe to run more than once.

For a production frontend bundle, run `npm run build`; the output is written to `dist/`. Start the API separately with `npm start`.

### Admin access for local development

Registration creates a standard user. The API intentionally does not allow users to grant themselves admin privileges. After registering and logging in once, promote that account directly in the local database:

```powershell
node --input-type=module -e "import Database from 'better-sqlite3'; const db = new Database('data/eventora.db'); db.prepare('UPDATE users SET role = ? WHERE email = ?').run('admin', 'you@example.com'); db.close();"
```

Log out and log back in so the new role is included in the JWT.

## API

Protected routes require `Authorization: Bearer <token>`.

| Area | Endpoint |
| --- | --- |
| Auth | `POST /api/auth/register`, `POST /api/auth/login` |
| Events | `GET /api/events`, `GET /api/events/search` |
| Admin events | `POST /api/events`, `PUT /api/events/:id`, `DELETE /api/events/:id` |
| Admin seats | `POST /api/events/:id/add-seats` |
| Bookings | `POST /api/events/:id/book`, `GET /api/bookings/me`, `POST /api/bookings/:id/cancel` |

Booking quantities must be positive whole numbers and cannot exceed available seats. Started events cannot be booked, and bookings can only be cancelled by their owner before the event starts. Successful booking and cancellation operations update seats and booking records transactionally. Events with bookings cannot be deleted; the API responds with a clear conflict instead of losing booking history.

## Tests

Run the API integration suite and coverage report:

```powershell
npm test
```

Latest verified result: **20 tests passed**. The report measured **73.04% statement/line coverage** across `server/`; `app.js` and `db.js` each have 100% line coverage. The overall repository percentage is lower because the browser UI, server entry point, and demo seeder are not instrumented by this API-only suite.

## Screenshots

### Event discovery

![Responsive event discovery and search](./docs/screenshots/event-discovery.png)

### Admin event management

![Admin event catalogue](./docs/screenshots/admin-catalog.png)

![Admin event creation form](./docs/screenshots/admin-event-form.png)

![My bookings with cancellation available](./docs/screenshots/my-bookings.png)

## My AI Usage

I used the AI assistant available through Copilot SDK in VS Code during this implementation. I used it to inspect the existing starter, identify gaps against the assessment, add API regression tests, implement backend and frontend behavior, and run the test suite and production build. I reviewed the changes and test results rather than treating generated code as correct by default.

AI accelerated exploration and made it easier to cover edge cases such as date boundaries, invalid ticket quantities, seat restoration, and ownership checks. It did not replace verification: tests exposed the date-range/zero-price search defect, which was corrected and re-tested. I remain responsible for the architecture, code, and final submission.

The assessment requires original, unedited chat exports in `prompts/`. This environment does not provide a native conversation-export operation, so the exact session export must be saved there from the Copilot product before submission; do not substitute a summary for the original export.
