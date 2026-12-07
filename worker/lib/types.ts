export type WorkerEnv = Env & {
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_FORCE_RESET?: string;
  AI_SECRET_ENCRYPTION_KEY?: string;
  SESSION_SECRET?: string;
};

export type AuthenticatedAdmin = {
  id: string;
  email: string;
  displayName: string;
  role: string;
  sessionId: string;
};
