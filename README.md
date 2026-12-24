# DSA Platform Backend

Clean, easy-to-read **Node.js + Express + MongoDB Atlas** backend for student accounts, progress tracking, activity logs, bookmarks, and dashboard statistics.

> **Important:** DSA questions, topics, categories, patterns, and links stay in the React frontend (`src/data/Last_DSA_Sheet_with_links.json`). MongoDB stores **only** student-related data referenced by existing frontend `questionId` values.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js (v20+) |
| Framework | Express.js |
| Database | MongoDB Atlas |
| ODM | Mongoose |
| Auth | JWT in HttpOnly cookie + Google OAuth 2.0 / OIDC |
| Google verification | `google-auth-library` |
| Password hashing | bcryptjs |
| Env config | dotenv |
| CORS | cors |
| Frontend HTTP | Axios |

CommonJS (`require` / `module.exports`) is used across the backend.

---

## Folder Structure

```text
backend/
├── config/
│   └── db.js                 # Connects Mongoose to MongoDB Atlas
├── models/
│   ├── User.js               # users collection
│   ├── UserProgress.js       # user_progress collection (unique userId + questionId)
│   ├── UserActivity.js       # user_activities collection
│   └── Bookmark.js           # bookmarks collection (unique userId + questionId)
├── controllers/
│   ├── authController.js     # Register, login, logout, current user
│   ├── progressController.js # Progress endpoints + dashboard endpoint
│   ├── activityController.js # Activity log & summary endpoints
│   └── bookmarkController.js # Add, list, remove bookmarks
├── routes/
│   ├── authRoutes.js
│   ├── progressRoutes.js
│   ├── activityRoutes.js
│   └── bookmarkRoutes.js
├── middleware/
│   ├── authMiddleware.js     # Verifies HttpOnly JWT cookie, sets req.user
│   └── errorMiddleware.js    # Centralized 404 & JSON error handler
├── services/
│   ├── googleAuthService.js  # Google OAuth code exchange & ID token verification
│   └── progressService.js    # Atomic progress + activity writes & dashboard math
├── utils/
│   └── generateToken.js      # JWT signing + cookie options
├── .env.example
├── .gitignore
├── package.json
├── server.js                 # App setup, CORS, CSRF Origin check, DB connect, listen
├── README.md
└── DATA_FLOW.md
```

---

## Quick Start

### 1. Install dependencies
```bash
cd backend
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Fill in the real values:
- `PORT`: server port (default `5000`)
- `NODE_ENV`: `development` or `production`
- `MONGODB_URI`: your MongoDB Atlas connection string
- `JWT_SECRET`: a long random secret string (32+ characters)
- `JWT_EXPIRES_IN`: JWT lifetime (default `7d`)
- `CLIENT_URL`: your frontend origin (e.g. `http://localhost:5173`)
- `GOOGLE_CLIENT_ID`: Google OAuth 2.0 Web Client ID (see [`GOOGLE_AUTH_SETUP.md`](./GOOGLE_AUTH_SETUP.md))
- `GOOGLE_CLIENT_SECRET`: Google OAuth 2.0 Client Secret (backend only, never in React)

### 3. Run the backend
```bash
# Development (auto-restarts on file changes)
npm run dev

# Production
npm start
```

Verify it is running:
```text
GET http://localhost:5000/api/health
```

---

## How MongoDB Connects

`server.js` calls `connectDB()` from `config/db.js` **before** calling `app.listen()`. If `MONGODB_URI` is missing or Atlas is unreachable, the server logs the error and exits cleanly instead of accepting broken requests.

Collections created automatically by Mongoose:
- `users`
- `user_progress`
- `user_activities`
- `bookmarks`

---

## How Authentication Works

- Uses a single authentication mechanism: **JWT stored in an HttpOnly cookie** (`dsa_token`).
- Passwords are hashed with `bcryptjs` (salt rounds: `10`) and marked `select: false` so hashes are never sent to the frontend.
- `authMiddleware.js` parses `req.headers.cookie`, verifies the JWT with `JWT_SECRET`, loads the user, and sets `req.user`.
- Every protected controller uses `req.user.id` for ownership — any `userId` sent in `req.body` is ignored.
- State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) include a simple `Origin` check against `CLIENT_URL` as lightweight CSRF protection.

---

## API Reference

### Health

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Confirms backend server is running |

### Authentication

| Method | Endpoint | Auth | Body | Collection | Status Codes |
|---|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | `{ name, email, password }` | `users` | `201`, `400`, `409` |
| `POST` | `/api/auth/login` | Public | `{ email, password }` | `users` | `200`, `400`, `401` |
| `POST` | `/api/auth/google` | Public | `{ code }` or `{ credential }` | `users` | `200`, `201`, `400`, `401`, `403`, `409`, `503` |
| `POST` | `/api/auth/logout` | Public | — | — | `200` |
| `GET` | `/api/auth/me` | Required | — | `users` | `200`, `401` |

**Example Register Request**
```json
{
  "name": "Aarav Sharma",
  "email": "aarav@example.com",
  "password": "securePassword123"
}
```

**Example Auth Response**
```json
{
  "success": true,
  "message": "Account created successfully",
  "user": {
    "id": "676a...",
    "name": "Aarav Sharma",
    "email": "aarav@example.com",
    "createdAt": "2026-12-24T10:00:00.000Z",
    "updatedAt": "2026-12-24T10:00:00.000Z"
  }
}
```

### Progress

| Method | Endpoint | Auth | Body / Query | Collection | Status Codes |
|---|---|---|---|---|---|
| `GET` | `/api/progress` | Required | — | `user_progress` | `200`, `401` |
| `GET` | `/api/progress/:questionId` | Required | — | `user_progress` | `200`, `400`, `401`, `404` |
| `POST` | `/api/progress/attempt` | Required | `{ questionId, topic?, difficulty?, outcome? }` | `user_progress`, `user_activities` | `200`, `400`, `401` |
| `POST` | `/api/progress/solve` | Required | `{ questionId, topic?, difficulty? }` | `user_progress`, `user_activities` | `200`, `400`, `401` |

**Note:** Attempting a question that is already `solved` increments `attempts` and updates `lastAttemptedAt`, but **never** overwrites `status: "solved"`.

### Activity

| Method | Endpoint | Auth | Body / Query | Collection | Status Codes |
|---|---|---|---|---|---|
| `POST` | `/api/activity` | Required | `{ type, resourceId, topic?, metadata? }` | `user_activities` | `201`, `400`, `401` |
| `GET` | `/api/activity` | Required | `?limit=30&type=...` | `user_activities` | `200`, `400`, `401` |
| `GET` | `/api/activity/summary` | Required | — | `user_activities` | `200`, `401` |

Allowed `type` values: `question_attempted`, `question_solved`, `question_failed`, `topic_visited`, `bookmark_added`, `bookmark_removed`, `compiler_used`.

### Bookmarks

| Method | Endpoint | Auth | Body | Collection | Status Codes |
|---|---|---|---|---|---|
| `GET` | `/api/bookmarks` | Required | — | `bookmarks` | `200`, `401` |
| `POST` | `/api/bookmarks` | Required | `{ questionId }` | `bookmarks`, `user_activities` | `201`, `400`, `401`, `409` |
| `DELETE` | `/api/bookmarks/:questionId` | Required | — | `bookmarks`, `user_activities` | `200`, `400`, `401`, `404` |

### Dashboard

| Method | Endpoint | Auth | Query | Collection | Status Codes |
|---|---|---|---|---|---|
| `GET` | `/api/dashboard` | Required | `?totalQuestions=506` (optional) | `user_progress`, `user_activities`, `bookmarks` | `200`, `400`, `401` |

**Example Dashboard Response**
```json
{
  "success": true,
  "dashboard": {
    "totalSolved": 12,
    "totalAttempted": 18,
    "inProgressCount": 6,
    "remainingQuestions": 494,
    "totalBookmarks": 5,
    "currentStreak": 3,
    "longestStreak": 7,
    "topicProgress": [{ "topic": "1. Arrays", "solved": 5, "attempted": 7 }],
    "difficultyProgress": [{ "difficulty": "Easy", "solved": 8, "attempted": 10 }],
    "dailySolved": [{ "date": "2026-12-24", "solved": 2 }],
    "recentActivity": []
  }
}
```

---

## Connecting the Frontend

The React frontend uses `src/services/`:
- `api.ts` (central Axios instance with `withCredentials: true`)
- `authService.ts`
- `progressService.ts`
- `activityService.ts`
- `bookmarkService.ts`
- `dashboardService.ts`

Optional frontend `.env` (in project root):
```env
VITE_API_URL=http://localhost:5000/api
```

When signed out, the frontend continues to work offline using `localStorage`. When signed in, progress, bookmarks, and activity sync with MongoDB.

---

## Troubleshooting

- **`MONGODB_URI is missing`**: Make sure `backend/.env` exists and contains `MONGODB_URI`.
- **Atlas connection timeout**: Whitelist your current IP address in MongoDB Atlas → Network Access.
- **CORS error / cookie not sent**: Ensure `CLIENT_URL` in `backend/.env` matches the exact browser origin (e.g. `http://localhost:5173`, no trailing slash).
- **`401 Authentication required`**: Sign in again or verify `JWT_SECRET` has not changed.
- **`409 Duplicate entry`**: Email already registered, or bookmark already saved for that question.
