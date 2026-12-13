import service from '../service.mjs';

/**
 * The database the service declaration provides. On Prisma Compute (and under
 * `prisma dev`) `service.load()` hydrates the provisioned Postgres binding;
 * outside that runtime it throws, and the app falls back to its in-memory
 * store as before.
 */
let binding: { url: string; connection: unknown; client: unknown } | null = null;
try {
  binding = service.load() as unknown as { url: string; connection: unknown; client: unknown };
} catch {
  binding = null;
}

export function getServiceDatabase(): { url: string; connection: unknown; client: unknown } | null {
  return binding;
}

export function getServiceDatabaseUrl(): string {
  return binding?.url || '';
}
