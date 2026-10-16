// Import this first in every test file: it sets test config before the app loads.
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
process.env.JWT_EXPIRES_IN = '7d';

let mongo;

// Starts a throwaway MongoDB. Where MongoDB's download site is unreachable, set
// MONGOMS_SYSTEM_BINARY to a local mongod binary.
export async function startDb() {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}

export async function stopDb() {
  await mongoose.disconnect();
  await mongo?.stop();
}

export async function clearDb() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

// The session cookie from a supertest response, ready for a Cookie header.
export function sessionCookie(res) {
  const header = res.headers['set-cookie']?.find((c) => c.startsWith('ticsto_session='));
  return header?.split(';')[0];
}

export const validBuyer = Object.freeze({
  name: 'Ada Buyer',
  email: 'ada@example.com',
  password: 'correct horse battery',
  country: 'NG',
});
