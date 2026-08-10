import passport from "passport";
import { Express, RequestHandler } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import jwksClient from "jwks-rsa";
import { storage } from "./storage";
import { User, users, insertUserSchema } from "@shared/schema";
import { z } from "zod";
import connectPg from "connect-pg-simple";
import { sendPasswordResetEmail } from "./emailService";
import { getAuth, createClerkClient } from "@clerk/express";
import { eq } from "drizzle-orm";
import { db } from "./db";

// Clerk Backend SDK — used to fetch user data and revoke sessions server-side
export const clerkClient = createClerkClient({
  secretKey: process.env.CLERK_SECRET_KEY,
});

// Google ID-token verifier
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || "";
const GOOGLE_IOS_CLIENT_ID = "389653262932-j2dt5jj7emlf972jtqqv8t6i5jdrt7oe.apps.googleusercontent.com";
const GOOGLE_AUDIENCES = Array.from(
  new Set([GOOGLE_CLIENT_ID, GOOGLE_IOS_CLIENT_ID].filter(Boolean)),
);
const googleAuthClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null;
if (!GOOGLE_CLIENT_ID) {
  console.warn("[Auth] GOOGLE_CLIENT_ID not set — Google sign-in disabled.");
}

// Apple Sign-In identity-token verifier
const APPLE_BUNDLE_ID = "com.fayaflex.app";
const APPLE_SERVICE_ID = process.env.APPLE_SIGN_IN_SERVICE_ID || "";
const ALLOWED_APPLE_AUDIENCES = [APPLE_BUNDLE_ID, APPLE_SERVICE_ID].filter(Boolean);

export function normalizePemPrivateKey(raw: string | undefined): string {
  if (!raw) return "";
  if (raw.includes("\n")) return raw;
  if (raw.includes("\\n")) return raw.replace(/\\n/g, "\n");
  const m = raw.match(/-----BEGIN ([^-]+?)-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END \1-----/);
  if (!m) return raw;
  const label = m[1].trim();
  const body = m[2].replace(/\s+/g, "");
  const wrapped = body.match(/.{1,64}/g)?.join("\n") ?? body;
  return `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----\n`;
}

const appleJwksClient = jwksClient({
  jwksUri: "https://appleid.apple.com/auth/keys",
  cache: true,
  cacheMaxAge: 24 * 60 * 60 * 1000,
  rateLimit: true,
});

function getAppleSigningKey(kid: string): Promise<string> {
  return new Promise((resolve, reject) => {
    appleJwksClient.getSigningKey(kid, (err, key) => {
      if (err || !key) return reject(err || new Error("Apple signing key not found"));
      resolve(key.getPublicKey());
    });
  });
}

async function verifyAppleIdentityToken(idToken: string): Promise<{
  sub: string;
  email?: string;
  email_verified?: boolean | string;
}> {
  const decodedHeader = jwt.decode(idToken, { complete: true });
  if (!decodedHeader || typeof decodedHeader === "string" || !decodedHeader.header.kid) {
    throw new Error("Invalid Apple identity token (no kid).");
  }
  const publicKey = await getAppleSigningKey(decodedHeader.header.kid as string);
  const verifyOptions: jwt.VerifyOptions = {
    algorithms: ["RS256"],
    issuer: "https://appleid.apple.com",
    audience: ALLOWED_APPLE_AUDIENCES as [string, ...string[]],
  };
  const verified = jwt.verify(idToken, publicKey, verifyOptions) as { sub: string; email?: string; email_verified?: boolean | string };
  if (!verified.sub) throw new Error("Apple identity token missing subject.");
  return verified;
}

export async function generateUniqueUsernameFromEmail(email: string): Promise<string> {
  const base = email
    .split("@")[0]
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 20) || "user";
  let candidate = base;
  let suffix = 0;
  while (await storage.getUserByUsername(candidate)) {
    suffix += 1;
    candidate = `${base}${suffix}`;
    if (suffix > 9999) {
      candidate = `${base}${Math.floor(Math.random() * 1_000_000)}`;
      break;
    }
  }
  return candidate;
}

declare global {
  namespace Express {
    interface User {
      id: string;
      username: string | null;
      password: string | null;
      email: string | null;
      firstName: string | null;
      lastName: string | null;
      profileImageUrl: string | null;
      avatarId: string | null;
      createdAt: Date | null;
      updatedAt: Date | null;
    }
  }
}

const scryptAsync = promisify(scrypt);

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

async function comparePasswords(supplied: string, stored: string | null) {
  if (!stored) return false;
  const [hashed, salt] = stored.split(".");
  if (!hashed || !salt) return false;
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

function sanitizeUser(user: User): Omit<User, "password"> {
  const { password, ...sanitized } = user;
  return sanitized;
}

const registerSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters").max(100),
  password: z.string().min(6, "Password must be at least 6 characters"),
  email: z.string().email().optional().nullable(),
  firstName: z.string().optional().nullable(),
  lastName: z.string().optional().nullable(),
  continentId: z.string().optional().nullable(),
  countryId: z.string().optional().nullable(),
  regionId: z.string().optional().nullable(),
  townId: z.string().optional().nullable(),
});

const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

const migrateAccountSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  username: z.string().min(3, "Username must be at least 3 characters").max(100),
  password: z.string().min(6, "Password must be at least 6 characters"),
  lastName: z.string().optional().nullable(),
});

const JWT_SECRET = process.env.SESSION_SECRET || "fallback-secret-change-in-production";
const JWT_EXPIRES_IN = "30d";

export function generateAuthToken(userId: string): string {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyAuthToken(token: string): { userId: string } | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string };
    return decoded;
  } catch (error) {
    return null;
  }
}

// JIT provision a local user row for a Clerk-authenticated user.
// Uses the Clerk Backend API to get verified email/name — NOT sessionClaims,
// which do not include email by default in standard Clerk session tokens.
async function findOrProvisionUser(userId: string): Promise<User | null> {
  // 1. Fast path: existing local row (migrated users or previously provisioned)
  const existing = await storage.getUser(userId);
  if (existing) return existing;

  // 2. Fetch verified user data from Clerk Backend API
  let clerkUser: Awaited<ReturnType<typeof clerkClient.users.getUser>>;
  try {
    clerkUser = await clerkClient.users.getUser(userId);
  } catch (err) {
    console.error(`[Auth] Failed to fetch Clerk user ${userId} from Backend API:`, err);
    return null;
  }

  const email = clerkUser.emailAddresses?.[0]?.emailAddress?.toLowerCase();
  if (!email) {
    console.warn(`[Auth] Clerk user ${userId} has no verified email — cannot provision local row`);
    return null;
  }

  // 3. Email-based link: existing local account (e.g., signed up with Google before Clerk)
  const byEmail = await storage.getUserByEmail(email);
  if (byEmail) return byEmail;

  // 4. Provision a fresh local row
  const username = await generateUniqueUsernameFromEmail(email);
  const firstName = clerkUser.firstName ?? null;
  const lastName = clerkUser.lastName ?? null;

  try {
    const [inserted] = await db
      .insert(users)
      .values({ id: userId, username, email, password: null, firstName, lastName })
      .onConflictDoNothing()
      .returning();

    if (inserted) return inserted;

    // Race condition: row was inserted by a concurrent request
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[Auth] JIT provisioning failed:", err);
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return row ?? null;
  }
}

export function setupAuth(app: Express) {
  const sessionTtl = 30 * 24 * 60 * 60 * 1000;
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });

  // Trust proxy so secure cookies work behind Replit's proxy
  app.set("trust proxy", 1);

  // Session middleware — kept for Garmin OAuth state and passkey challenge storage.
  // Web authentication is now handled by Clerk; this session is NOT used for
  // login/logout of regular users.
  app.use(session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    name: 'connect.sid',
    cookie: {
      httpOnly: true,
      secure: true,
      sameSite: 'none' as const,
      maxAge: sessionTtl,
      path: '/',
    },
  }));

  // Passport — kept only for passkey authentication flow
  app.use(passport.initialize());
  app.use(passport.session());

  passport.serializeUser((user, done) => done(null, (user as any).id));
  passport.deserializeUser(async (id: string, done) => {
    try {
      const user = await storage.getUser(id);
      if (!user || !user.username) return done(null, false);
      done(null, user);
    } catch (error) {
      done(null, false);
    }
  });

  // ── JWT Bearer global middleware ─────────────────────────────────────────────
  // Populates req.user from a JWT Bearer token (mobile clients).
  // ALWAYS runs — JWT takes priority over any existing passport session, so we
  // do NOT gate on isAuthenticated(). This enforces the declared order:
  // JWT Bearer → Clerk session → passport session (passkeys).
  app.use(async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      const decoded = verifyAuthToken(token);
      if (decoded) {
        try {
          const user = await storage.getUser(decoded.userId);
          if (user) {
            (req as any).user = user;  // overrides any passport-deserialized user
          }
        } catch (error) {
          console.error('[JWT Auth] Error fetching user:', error);
        }
      }
    }
    next();
  });

  // ── /api/login — mobile JWT login (web uses Clerk sign-in) ──────────────────
  app.post("/api/login", async (req, res) => {
    try {
      const validationResult = loginSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({
          message: "Validation failed",
          errors: validationResult.error.errors,
        });
      }
      const { username, password } = validationResult.data;
      console.log(`[Auth] Login attempt for: "${username}"`);

      let user = await storage.getUserByUsername(username);
      if (!user) user = await storage.getUserByEmail(username);
      if (!user) {
        console.log(`[Auth] User not found: "${username}"`);
        return res.status(401).json({ message: "Invalid username or password" });
      }
      if (!await comparePasswords(password, user.password)) {
        console.log(`[Auth] Password mismatch for: "${username}"`);
        return res.status(401).json({ message: "Invalid username or password" });
      }
      console.log(`[Auth] Login successful for: "${username}"`);
      const token = generateAuthToken(user.id);
      res.status(200).json({ ...sanitizeUser(user), token });
    } catch (error) {
      console.error("[Auth] Login error:", error);
      res.status(500).json({ message: "An error occurred" });
    }
  });

  // ── /api/register — mobile registration (web uses Clerk sign-up) ─────────────
  app.post("/api/register", async (req, res) => {
    try {
      const validationResult = registerSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({
          message: "Validation failed",
          errors: validationResult.error.errors,
        });
      }
      const { username, password, email, firstName, lastName, continentId, countryId, regionId, townId } = validationResult.data;

      const existingUser = await storage.getUserByUsername(username);
      if (existingUser) {
        return res.status(400).json({ message: "Username already taken. Please choose a different one." });
      }
      if (email) {
        const existingEmail = await storage.getUserByEmail(email);
        if (existingEmail) {
          return res.status(400).json({ message: "An account with this email already exists. Please log in instead." });
        }
      }

      const user = await storage.createUser({
        username,
        password: await hashPassword(password),
        email: email ?? undefined,
        firstName: firstName ?? undefined,
        lastName: lastName ?? undefined,
        continentId: continentId ?? undefined,
        countryId: countryId ?? undefined,
        regionId: regionId ?? undefined,
        townId: townId ?? undefined,
      });

      const token = generateAuthToken(user.id);
      res.status(201).json({ ...sanitizeUser(user), token });
    } catch (error: any) {
      console.error("Error during registration:", error);
      const msg: string = error?.message ?? "";
      if (msg.includes("users_email_unique") || (msg.includes("duplicate key") && msg.includes("email"))) {
        return res.status(400).json({ message: "An account with this email already exists. Please log in instead." });
      }
      if (msg.includes("users_username_unique") || (msg.includes("duplicate key") && msg.includes("username"))) {
        return res.status(400).json({ message: "Username already taken. Please choose a different one." });
      }
      res.status(500).json({ message: "Registration failed" });
    }
  });

  // ── /api/logout — clears passport session if present (mobile) ────────────────
  app.post("/api/logout", (req, res) => {
    if ((req as any).logout) {
      (req as any).logout((err: any) => {
        if (err) console.error("[Auth] Logout error:", err);
      });
    }
    res.sendStatus(200);
  });

  // ── /api/auth/user — returns the current authenticated user ──────────────────
  // Supports Clerk (web cookies), JWT Bearer (mobile), and passport session (passkeys)
  app.get("/api/auth/user", async (req, res) => {
    // Already set by JWT Bearer middleware (mobile) or passport (passkeys)
    if ((req as any).user) {
      return res.json(sanitizeUser((req as any).user as User));
    }

    // Clerk session (web)
    const clerkAuth = getAuth(req);
    if (clerkAuth?.userId) {
      // Use the externalId (original UUID for migrated users) when present;
      // otherwise fall back to the native Clerk user ID for new sign-ups.
      const userId = (clerkAuth.sessionClaims?.userId as string) || clerkAuth.userId;
      const user = await findOrProvisionUser(userId);
      if (user) {
        return res.json(sanitizeUser(user));
      }
    }

    return res.status(401).json({ message: "Not authenticated" });
  });

  // ── Google Sign-In — mobile social auth ──────────────────────────────────────
  app.post("/api/auth/google", async (req, res, next) => {
    try {
      if (!googleAuthClient) {
        return res.status(503).json({ message: "Google sign-in is not configured on this server." });
      }
      const schema = z.object({ idToken: z.string().min(10) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Missing Google ID token." });
      }
      const ticket = await googleAuthClient.verifyIdToken({
        idToken: parsed.data.idToken,
        audience: GOOGLE_AUDIENCES,
      });
      const payload = ticket.getPayload();
      if (!payload || !payload.email) {
        return res.status(401).json({ message: "Could not verify Google account." });
      }
      if (payload.email_verified === false) {
        return res.status(401).json({ message: "Your Google email is not verified." });
      }
      const email = payload.email.toLowerCase();
      let user = await storage.getUserByEmail(email);
      if (!user) {
        const username = await generateUniqueUsernameFromEmail(email);
        user = await storage.createUser({
          username,
          email,
          password: null,
          firstName: payload.given_name ?? undefined,
          lastName: payload.family_name ?? undefined,
          profileImageUrl: payload.picture ?? undefined,
        });
        console.log(`[Auth] Google sign-in created new user: ${username} <${email}>`);
      } else {
        console.log(`[Auth] Google sign-in matched existing user: ${user.username} <${email}>`);
      }
      const token = generateAuthToken(user.id);
      res.status(200).json({ ...sanitizeUser(user), token });
    } catch (error: any) {
      console.error("[Auth] Google sign-in error:", error?.message || error);
      const msg = String(error?.message || "");
      if (msg.toLowerCase().includes("token used too late") || msg.toLowerCase().includes("invalid token")) {
        return res.status(401).json({ message: "Google sign-in expired. Please try again." });
      }
      return res.status(401).json({ message: "Google sign-in failed. Please try again." });
    }
  });

  // ── Apple Sign-In — mobile social auth ───────────────────────────────────────
  app.post("/api/auth/apple", async (req, res, next) => {
    try {
      const schema = z.object({
        identityToken: z.string().min(20),
        givenName: z.string().optional().nullable(),
        familyName: z.string().optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Missing Apple identity token." });
      }
      const claims = await verifyAppleIdentityToken(parsed.data.identityToken);
      const appleSub = claims.sub;
      const claimEmail = claims.email?.toLowerCase();

      let user = await storage.getUserByAppleId(appleSub);

      if (!user && claimEmail) {
        user = await storage.getUserByEmail(claimEmail);
        if (user && !user.appleId) {
          await storage.setUserAppleId(user.id, appleSub);
        }
      }
      if (!user) {
        if (!claimEmail) {
          return res.status(400).json({
            message:
              "Apple did not return an email for this account. Please sign out of FayaFlex on your Apple ID, then try again.",
          });
        }
        const username = await generateUniqueUsernameFromEmail(claimEmail);
        user = await storage.createUser({
          username,
          email: claimEmail,
          password: null,
          firstName: parsed.data.givenName ?? undefined,
          lastName: parsed.data.familyName ?? undefined,
        });
        await storage.setUserAppleId(user.id, appleSub);
        console.log(`[Auth] Apple sign-in created new user: ${username} <${claimEmail}>`);
      } else {
        console.log(`[Auth] Apple sign-in matched existing user: ${user.username}`);
      }
      const token = generateAuthToken(user.id);
      res.status(200).json({ ...sanitizeUser(user), token });
    } catch (error: any) {
      console.error("[Auth] Apple sign-in error:", error?.message || error);
      const msg = String(error?.message || "");
      if (msg.toLowerCase().includes("jwt expired")) {
        return res.status(401).json({ message: "Apple sign-in expired. Please try again." });
      }
      if (msg.toLowerCase().includes("jwt audience")) {
        return res.status(401).json({ message: "Apple sign-in misconfigured (audience mismatch)." });
      }
      return res.status(401).json({ message: "Apple sign-in failed. Please try again." });
    }
  });

  // ── /api/migrate-account — legacy account claim ───────────────────────────────
  app.post("/api/migrate-account", async (req, res, next) => {
    try {
      const validationResult = migrateAccountSchema.safeParse(req.body);
      if (!validationResult.success) {
        return res.status(400).json({
          message: "Validation failed",
          errors: validationResult.error.errors,
        });
      }
      const { firstName, username, password, lastName } = validationResult.data;

      let legacyUser: User | undefined;
      if (lastName) {
        legacyUser = await storage.getLegacyUserByFullName(firstName, lastName);
        if (!legacyUser) {
          return res.status(404).json({
            message: "No legacy account found with this first and last name. Please check the name or create a new account.",
          });
        }
      } else {
        try {
          legacyUser = await storage.getLegacyUserByFirstName(firstName);
        } catch (error: any) {
          if (error.message?.includes("Multiple accounts")) {
            return res.status(400).json({
              message: "Multiple accounts found with this first name. Please provide your last name to identify your account.",
            });
          }
          throw error;
        }
        if (!legacyUser) {
          return res.status(404).json({
            message: "No legacy account found with this first name. Please check the name or create a new account.",
          });
        }
      }

      const existingUser = await storage.getUserByUsername(username);
      if (existingUser) {
        return res.status(400).json({ message: "Username already exists" });
      }

      const updatedUser = await storage.updateUser(legacyUser.id, {
        username,
        password: await hashPassword(password),
        lastName: lastName || legacyUser.lastName,
      });

      const token = generateAuthToken(updatedUser.id);
      res.status(200).json({ ...sanitizeUser(updatedUser), token });
    } catch (error) {
      next(error);
    }
  });

  // ── /api/auth/mobile-token — generate JWT for mobile after passkey auth ───────
  app.post("/api/auth/mobile-token", (req, res, next) => {
    const validationResult = loginSchema.safeParse(req.body);
    if (!validationResult.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: validationResult.error.errors,
      });
    }

    // Re-use passport authenticate for passkey-style token generation
    // This is only called from mobile clients that need a JWT
    const { username, password } = validationResult.data;
    storage.getUserByUsername(username).then(async (user) => {
      if (!user) user = await storage.getUserByEmail(username) ?? undefined;
      if (!user || !await comparePasswords(password, user.password)) {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      const token = generateAuthToken(user.id);
      res.status(200).json({ token, user: sanitizeUser(user) });
    }).catch(next);
  });

  // ── Forgot / reset password ───────────────────────────────────────────────────
  app.post("/api/auth/forgot-password", async (req, res) => {
    try {
      const { email } = req.body;
      if (!email || typeof email !== 'string') {
        return res.status(400).json({ message: "Email is required" });
      }
      await storage.deleteExpiredPasswordResetTokens();
      const user = await storage.getUserByEmail(email);
      if (!user) {
        return res.status(200).json({
          message: "If an account with that email exists, a password reset link has been sent.",
        });
      }
      const resetToken = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await storage.createPasswordResetToken(user.id, resetToken, expiresAt);
      const baseUrl = process.env.APP_URL ||
        (process.env.NODE_ENV === 'production' ? 'https://fayaflex.com' : 'http://localhost:5000');
      const resetLink = `${baseUrl}/reset-password?token=${resetToken}`;
      const emailSent = await sendPasswordResetEmail(email, resetLink);
      if (emailSent) {
        console.log(`[Password Reset] Email sent to ${email}`);
      } else {
        console.log(`[Password Reset] Email not sent. Reset link: ${resetLink}`);
      }
      res.status(200).json({
        message: "If an account with that email exists, a password reset link has been sent.",
      });
    } catch (error) {
      console.error("Error in forgot password:", error);
      res.status(500).json({ message: "An error occurred. Please try again." });
    }
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { token, password } = req.body;
      if (!token || typeof token !== 'string') {
        return res.status(400).json({ message: "Reset token is required" });
      }
      if (!password || typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({ message: "Password must be at least 6 characters" });
      }
      const resetToken = await storage.getPasswordResetToken(token);
      if (!resetToken) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }
      if (new Date() > resetToken.expiresAt) {
        return res.status(400).json({ message: "Reset token has expired" });
      }
      if (resetToken.used) {
        return res.status(400).json({ message: "This reset link has already been used" });
      }
      const hashedPassword = await hashPassword(password);
      await storage.updateUser(resetToken.userId, { password: hashedPassword });
      await storage.markPasswordResetTokenUsed(resetToken.id);
      console.log(`[Password Reset] Password successfully reset for user: ${resetToken.userId}`);
      res.status(200).json({ message: "Password has been reset successfully" });
    } catch (error) {
      console.error("Error in reset password:", error);
      res.status(500).json({ message: "An error occurred. Please try again." });
    }
  });

  app.get("/api/auth/validate-reset-token", async (req, res) => {
    try {
      const token = req.query.token as string;
      if (!token) {
        return res.status(400).json({ valid: false, message: "Token is required" });
      }
      const resetToken = await storage.getPasswordResetToken(token);
      if (!resetToken) {
        return res.status(400).json({ valid: false, message: "Invalid reset token" });
      }
      if (resetToken.used) {
        return res.status(410).json({ valid: false, message: "This reset link has already been used" });
      }
      if (new Date() > resetToken.expiresAt) {
        return res.status(410).json({ valid: false, message: "Reset token has expired" });
      }
      res.status(200).json({ valid: true });
    } catch (error) {
      console.error("Error validating reset token:", error);
      res.status(500).json({ valid: false, message: "An error occurred" });
    }
  });
}

// ── requireAuth middleware ────────────────────────────────────────────────────
// Checks (in order): JWT Bearer (mobile) → Clerk session (web) → passport session (passkeys)
export const isAuthenticated: RequestHandler = async (req, res, next) => {
  // 1. JWT Bearer — set by the global middleware in setupAuth
  if ((req as any).user) return next();

  // 2. Clerk session (web)
  const clerkAuth = getAuth(req);
  if (clerkAuth?.userId) {
    const userId = (clerkAuth.sessionClaims?.userId as string) || clerkAuth.userId;
    const dbUser = await findOrProvisionUser(userId);
    if (dbUser) {
      (req as any).user = dbUser;
      return next();
    }
  }

  // 3. Passport session (used by passkeys)
  const isPassportAuth = (req as any).isAuthenticated?.();
  if (isPassportAuth) return next();

  return res.status(401).json({ message: "Unauthorized" });
};

export { isAuthenticated as requireAuth };
