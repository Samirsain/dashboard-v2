import "dotenv/config";

function optional(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

function requiredAtRuntime(name: string): string | undefined {
  const value = process.env[name];
  return value && value.length > 0 ? value : undefined;
}

export const env = {
  nodeEnv: optional("NODE_ENV", "development"),
  port: Number(optional("PORT", "4000")),
  corsOrigin: optional("CORS_ORIGIN", "*"),

  jwt: {
    secret: optional("JWT_SECRET", "dev-insecure-secret-change-me"),
    expiresIn: optional("JWT_EXPIRES_IN", "8h"),
  },

  // Shared secret an external scheduler (e.g. a free GitHub Actions cron) must
  // present to trigger POST /api/backup/run. If unset, that endpoint is disabled.
  backupToken: requiredAtRuntime("BACKUP_TOKEN"),

  supabase: {
    // The project URL, e.g. https://xxxx.supabase.co
    url: requiredAtRuntime("SUPABASE_URL"),
    // The service_role (secret) key. Server-side only — bypasses RLS. Never
    // expose to the browser. SUPABASE_SERVICE_ROLE_KEY is the primary name;
    // SUPABASE_SECRET_KEY is accepted as a fallback (Supabase's newer key UI).
    serviceRoleKey:
      requiredAtRuntime("SUPABASE_SERVICE_ROLE_KEY") ??
      requiredAtRuntime("SUPABASE_SECRET_KEY"),
  },

  google: {
    // Preferred: full service account JSON as a single env var (escaped).
    serviceAccountJson: requiredAtRuntime("GOOGLE_SERVICE_ACCOUNT_JSON"),
    // Alternative: separate email / private key pair.
    serviceAccountEmail: requiredAtRuntime("GOOGLE_SERVICE_ACCOUNT_EMAIL"),
    privateKey: requiredAtRuntime("GOOGLE_PRIVATE_KEY")?.replace(/\\n/g, "\n"),
    // Alternative: path to a service account key file on disk.
    // GOOGLE_SERVICE_ACCOUNT_PATH is the primary name; GOOGLE_APPLICATION_CREDENTIALS
    // (the standard Google Cloud SDK env var) is accepted as a fallback.
    applicationCredentialsPath:
      requiredAtRuntime("GOOGLE_SERVICE_ACCOUNT_PATH") ??
      requiredAtRuntime("GOOGLE_APPLICATION_CREDENTIALS"),
  },

  scheduler: {
    enabled: optional("SCHEDULER_ENABLED", "true") === "true",
    // Cron expression for the daily checklist/overdue job. Default: 00:01 every day.
    dailyCron: optional("SCHEDULER_DAILY_CRON", "1 0 * * *"),
    // Supabase -> Google Sheets backup. Default: every 6 hours.
    backupCron: optional("SCHEDULER_BACKUP_CRON", "0 */6 * * *"),
    timezone: optional("SCHEDULER_TIMEZONE", "Asia/Kolkata"),
  },

  // Web Push (browser/phone notifications). Generate once with
  // `npx web-push generate-vapid-keys`. Unset = notifications switched off.
  push: {
    publicKey: requiredAtRuntime("VAPID_PUBLIC_KEY"),
    privateKey: requiredAtRuntime("VAPID_PRIVATE_KEY"),
    // Contact for the push services, "mailto:you@company.com" or an https URL.
    subject: optional("VAPID_SUBJECT", "mailto:admin@example.com"),
  },

  logLevel: optional("LOG_LEVEL", "info"),
};

export function hasPushCredentials(): boolean {
  return Boolean(env.push.publicKey && env.push.privateKey);
}

export function hasSupabaseCredentials(): boolean {
  return Boolean(env.supabase.url && env.supabase.serviceRoleKey);
}

export function hasGoogleCredentials(): boolean {
  return Boolean(
    env.google.serviceAccountJson ||
      (env.google.serviceAccountEmail && env.google.privateKey) ||
      env.google.applicationCredentialsPath
  );
}
