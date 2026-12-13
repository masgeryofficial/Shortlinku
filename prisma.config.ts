import { definePrismaConfig } from 'prisma/config';
import { defineConfig as ormConfig, postgres18, postgresDriver, prisma7Schema } from '@prisma/orm-postgres/config';
import { defineConfig as composer } from '@prisma/composer/config';
import { nodeBuild } from '@prisma/composer/node/control';
import { prismaCloud, prismaState } from '@prisma/composer-prisma-cloud/control';

import 'dotenv/config';

// On Prisma Compute DATABASE_URL is "-", and the deploy passes the provisioned
// database to the ORM itself, so only a real local URL is used here.
const localDbUrl =
  process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== '-'
    ? process.env.DATABASE_URL
    : undefined;

export default definePrismaConfig({
  orm: ormConfig({
    contract: prisma7Schema('prisma/schema.prisma', {
      requiredCapabilities: [...postgres18, ...postgresDriver],
    }),
    output: 'src/prisma',
    db: { connection: localDbUrl },
  }),
  composer: composer({
    entry: './module.mjs',
    extensions: [prismaCloud(), nodeBuild()],
    state: prismaState(),
  }),
});
