import { appRoot } from '@prisma/composer';
import service, { database } from './service.mjs';

export default appRoot('prisma-postgres-fuchsia-lighthouse', ({ provision }) => {
  const db = provision(database);
  provision(service, { deps: { db } });
});
