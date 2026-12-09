import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import { config } from '../config.js';
import * as schema from './schema.js';

export const pool = mysql.createPool({
  uri: config.DATABASE_URL,
  connectionLimit: 10,
  timezone: 'Z', // dates are stored and read as UTC
  charset: 'utf8mb4',
  waitForConnections: true,
});

export const db = drizzle(pool, { schema, mode: 'default' });
export type Db = typeof db;
export { schema };
