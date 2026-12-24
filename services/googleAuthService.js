const { OAuth2Client } = require("google-auth-library");

const VALID_ISSUERS = new Set([
  "accounts.google.com",
  "https://accounts.google.com",
]);

function createAuthError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function getGoogleConfig() {
  return {
    clientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
  };
}

function createOAuthClient({ requireSecret = false } = {}) {
  const { clientId, clientSecret } = getGoogleConfig();

  if (!clientId) {
    throw createAuthError(
      "Google Sign-In is not configured on the server yet (missing GOOGLE_CLIENT_ID).",
      503
    );
  }

  if (requireSecret && !clientSecret) {
    throw createAuthError(
      "Google Sign-In is not configured on the server yet (missing GOOGLE_CLIENT_SECRET).",
      503
    );
  }

  return {
    clientId,
    client: new OAuth2Client(clientId, clientSecret || undefined, "postmessage"),
  };
}

function normalizeDisplayName(name, email) {
  const trimmed = String(name || "").trim();
  if (trimmed.length >= 2) {
    return trimmed.slice(0, 80);
  }

  const localPart = String(email || "").split("@")[0] || "Student";
  const cleaned = localPart.replace(/[._-]+/g, " ").trim();
  const candidate = cleaned.length >= 2 ? cleaned : "Student";
  return candidate.slice(0, 80);
}

function sanitizeProfilePicture(url) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? trimmed : "";
  } catch {
    return "";
  }
}

/**
 * Exchanges a Google Identity Services popup authorization code for an ID token.
 * Access tokens and refresh tokens are intentionally discarded and never stored.
 */
async function exchangeGoogleCode(code) {
  const { client } = createOAuthClient({ requireSecret: true });

  try {
    const { tokens } = await client.getToken(code);
    if (!tokens || !tokens.id_token) {
      throw createAuthError(
        "Google did not return an identity token. Please try again.",
        401
      );
    }
    return tokens.id_token;
  } catch (err) {
    if (err.statusCode) throw err;

    const detail = String(err.response?.data?.error || err.message || "").toLowerCase();
    const errorDesc = String(err.response?.data?.error_description || "").trim();
    console.error(
      `[Google Auth] Token exchange failed: ${detail}${errorDesc ? ` (${errorDesc})` : ""}`
    );
    if (detail.includes("invalid_grant") || detail.includes("expired")) {
      throw createAuthError(
        "Your Google sign-in session expired or was already used. Please try again.",
        401
      );
    }

    throw createAuthError(
      "Could not complete Google authentication. Please try again.",
      401
    );
  }
}

/**
 * Cryptographically verifies a Google ID token and returns trusted identity claims.
 * Checks signature, audience, issuer, expiration, and verified email status.
 */
async function verifyGoogleIdToken(idToken) {
  if (!idToken || typeof idToken !== "string") {
    throw createAuthError("Missing Google identity token.", 400);
  }

  const { client, clientId } = createOAuthClient({ requireSecret: false });

  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken,
      audience: clientId,
    });
    payload = ticket.getPayload();
  } catch (err) {
    const msg = String(err.message || "").toLowerCase();
    console.error(`[Google Auth] ID token verification failed: ${err.message}`);
    if (msg.includes("used too late") || msg.includes("expired")) {
      throw createAuthError(
        "Your Google sign-in token has expired. Please try again.",
        401
      );
    }
    throw createAuthError(
      "Invalid Google identity token. Please try signing in again.",
      401
    );
  }

  if (!payload || !payload.sub) {
    throw createAuthError("Google identity token is missing required user data.", 401);
  }

  if (!VALID_ISSUERS.has(payload.iss)) {
    throw createAuthError("Google identity token has an invalid issuer.", 401);
  }

  if (payload.aud !== clientId) {
    throw createAuthError("Google identity token audience mismatch.", 401);
  }

  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    throw createAuthError("Your Google sign-in token has expired. Please try again.", 401);
  }

  if (payload.email_verified !== true || !payload.email) {
    throw createAuthError(
      "Your Google account email must be verified before signing in.",
      403
    );
  }

  const email = String(payload.email).trim().toLowerCase();

  return {
    googleId: String(payload.sub).trim(),
    email,
    name: normalizeDisplayName(payload.name, email),
    profilePicture: sanitizeProfilePicture(payload.picture),
    emailVerified: true,
  };
}

/**
 * Supports either the GIS authorization code flow ({ code }) or direct ID token verification ({ credential }).
 */
async function verifyGoogleAuthPayload({ code, credential }) {
  const hasCode = typeof code === "string" && code.trim().length > 0;
  const hasCredential = typeof credential === "string" && credential.trim().length > 0;

  if (!hasCode && !hasCredential) {
    throw createAuthError(
      "Missing Google authentication credential. Please try again.",
      400
    );
  }

  const idToken = hasCode ? await exchangeGoogleCode(code.trim()) : credential.trim();
  return verifyGoogleIdToken(idToken);
}

module.exports = {
  getGoogleConfig,
  exchangeGoogleCode,
  verifyGoogleIdToken,
  verifyGoogleAuthPayload,
};
