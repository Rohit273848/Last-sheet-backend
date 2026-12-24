# Google Authentication Setup Guide

This project uses the **official Google Identity Services (GIS) Authorization Code popup flow** on the React frontend and **`google-auth-library`** on the Node.js/Express backend.

After Google authentication succeeds, the backend verifies the Google ID token (signature, audience, issuer, expiration, and `email_verified === true`), creates or safely links the student in the existing `users` collection, and issues the same `HttpOnly` JWT cookie (`dsa_token`) used by email/password login.

Google access tokens and refresh tokens are **never** stored.

---

## 1. Environment Variables

### Backend (`backend/.env`)
```env
PORT=5000
NODE_ENV=development
MONGODB_URI=your_mongodb_atlas_uri
JWT_SECRET=your_long_random_secret
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:5173
GOOGLE_CLIENT_ID=your_google_web_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
```

### Frontend (`dsa-platform/.env`)
```env
VITE_API_URL=http://localhost:5000/api
VITE_GOOGLE_CLIENT_ID=your_google_web_client_id
```

> **Security rule:** Never place `GOOGLE_CLIENT_SECRET` or `JWT_SECRET` in `dsa-platform/.env` or any React source file.

---

## 2. Google Cloud Console Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new project (or select an existing project).
3. Go to **Google Auth Platform** (or **APIs & Services → OAuth consent screen**).
4. Configure the consent screen:
   - Choose **External** (for public students) or **Internal** (if Google Workspace only).
   - Enter your **App name**, **User support email**, and **Developer contact email**.
   - Add scopes: `openid`, `email`, and `profile`.
   - Under **Test users**, add your Google email while the app is in **Testing** mode.
   - *(Production only)* Add your authorized domain (e.g. `yourdomain.com`) and publish the app when ready.
5. Go to **Clients** (or **APIs & Services → Credentials**).
6. Click **Create Credentials → OAuth client ID**.
7. Select **Application type: Web application** and give it a clear name (e.g. `Last Sheet Web`).
8. Configure **Authorized JavaScript origins**:
   - **Local development:**
     - `http://localhost:5173`
     - `http://localhost` *(optional, sometimes helpful for local testing)*
   - **Production:**
     - `https://yourdomain.com` (exact origin, no trailing slash)
9. **Authorized redirect URIs:**
   - Not required for the GIS popup flow (`ux_mode: "popup"` with `postmessage` on the backend).
   - If you ever switch to a full-page redirect flow, add `http://localhost:5000/api/auth/google/callback` (local) and `https://api.yourdomain.com/api/auth/google/callback` (production).
10. Click **Create** and copy both the **Client ID** and **Client Secret**.
11. Paste them into `backend/.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) and paste **only** the Client ID into `dsa-platform/.env` (`VITE_GOOGLE_CLIENT_ID`).
12. Restart both the backend and Vite dev server.

---

## 3. Production Deployment Notes

- Set `NODE_ENV=production` on the backend so `dsa_token` is issued with `Secure: true` and `SameSite: "none"` (over HTTPS).
- Set `CLIENT_URL` to your exact HTTPS frontend origin (no trailing slash).
- If you configure `Cross-Origin-Opener-Policy` headers on your frontend host, use `same-origin-allow-popups` (not `same-origin`) so the Google popup can communicate back to the app.

---

## 4. Account Linking Behavior

| Scenario | Result |
|---|---|
| New Google email | Creates a new `users` document with `authProvider: "google"` and no password (`201`) |
| Existing Google account | Logs into the existing document by `googleId`; no duplicate (`200`) |
| Existing email/password account with same verified Google email | Safely links `googleId`, sets `authProvider: "both"`, **keeps original password untouched**, preserves all progress/bookmarks/activity (`200`, `linked: true`) |
| Existing email already linked to a *different* Google account | Rejects with `409 Conflict` |
| Google-only account tries email/password login | Rejects with `401` and prompts to click **Continue with Google** |
| Invalid or expired Google token / code | Rejects with `401` |
| Unverified Google email | Rejects with `403` |
