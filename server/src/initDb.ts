// Creates the SQLite schema and the seed accounts, then exits.
import { config } from './config';
import { db, seed } from './db';

seed();
const n = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
console.log(`Database ready at ${config.dbFile} (${n} users)`);
db.close();
