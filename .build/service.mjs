import { compute } from '@prisma/composer-prisma-cloud';
import nodeBuild from '@prisma/composer/node';
import { dataContract, postgres } from '@prisma/composer-prisma-cloud/orm';
import contractJson from './src/prisma/contract.json' with { type: 'json' };

const contract = dataContract(contractJson);

/** The resource end: provisioned by module.mjs and wired into the service. */
export const database = postgres({
  name: 'database',
  contract,
  config: './prisma.config.ts',
  targetRef: '@contract',
});

export default compute({
  name: 'web',
  deps: {
    db: postgres(contract),
  },
  build: nodeBuild({
    module: import.meta.url,
    dir: './.build',
    entry: './server.mjs',
    dependencies: 'external',
  }),
});
