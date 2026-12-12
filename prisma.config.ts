import 'dotenv/config';
import { defineConfig } from 'prisma/config';

const datasourceUrl =
  process.env.DATABASE_URL ||
  process.env.DATABASE_URL_PREVIEW ||
  process.env.DATABASE_URL_DEVELOPMENT ||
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
