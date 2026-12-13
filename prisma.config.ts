import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prioritize PRISMA_DIRECT_URL / PRISMA_DATABASE_URL for Prisma Postgres schema management,
// falling back to SUPABASE_DATABASE_URL or Neon only when explicitly targeted.
const datasourceUrl =
  process.env.PRISMA_DIRECT_URL ||
  process.env.PRISMA_DATABASE_URL ||
  process.env.SUPABASE_DATABASE_URL ||
  process.env.DATABASE_URL_PREVIEW ||
  process.env.DATABASE_URL_DEVELOPMENT ||
  process.env.DATABASE_URL ||
  'postgresql://placeholder:placeholder@localhost:5432/shortlinku';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: datasourceUrl,
  },
});
