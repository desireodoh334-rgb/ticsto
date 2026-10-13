// Creates the first TICSTO admin, or promotes an existing account to admin.
// Run on the server: npm run create-admin
// The password is typed in the terminal (hidden) and never stored in a file.
import { createInterface } from 'node:readline/promises';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { User } from '../src/models/index.js';
import { hashPassword } from '../src/utils/password.js';
import { registerSchema } from '../src/validators/auth.schemas.js';

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim();
}

// Reads a line without echoing it.
function askHidden(question) {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write('\n');
          return resolve(value);
        }
        if (ch === '\u0003') process.exit(130); // Ctrl+C
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

async function main() {
  if (!process.stdin.isTTY) fail('Run this in an interactive terminal so the password can be typed safely.');

  const defaultEmail = process.env.ADMIN_EMAIL || '';
  const emailInput = (await ask(`Admin email${defaultEmail ? ` [${defaultEmail}]` : ''}: `)) || defaultEmail;
  const email = registerSchema.shape.email.safeParse(emailInput);
  if (!email.success) fail('That email address is not valid.');

  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 }).catch((err) => {
    fail(`Could not connect to MongoDB (check MONGO_URI in server/.env): ${err.message}`);
  });

  const existing = await User.findOne({ email: email.data });
  if (existing) {
    if (existing.role === 'admin') {
      console.log(`${existing.email} is already an admin. Nothing changed.`);
    } else {
      const confirm = await ask(`${existing.email} exists as a ${existing.role}. Make them an admin? (yes/no): `);
      if (confirm.toLowerCase() !== 'yes') fail('Cancelled. Nothing changed.');
      existing.role = 'admin';
      await existing.save();
      console.log(`${existing.email} is now an admin. Their password is unchanged.`);
    }
    return;
  }

  const name = await ask('Full name: ');
  const country = await ask('Country code (2 letters, e.g. NG): ');
  const password = await askHidden('Password (8–128 characters, hidden): ');
  const confirm = await askHidden('Repeat password: ');
  if (password !== confirm) fail('The passwords did not match. Nothing was created.');

  const parsed = registerSchema.safeParse({ name, email: email.data, password, country });
  if (!parsed.success) fail(parsed.error.issues.map((i) => `- ${i.message}`).join('\n'));

  await User.create({
    name: parsed.data.name,
    email: parsed.data.email,
    country: parsed.data.country,
    passwordHash: await hashPassword(parsed.data.password),
    role: 'admin',
  });
  console.log(`Admin account created for ${parsed.data.email}. Sign in at ${env.clientUrl}/login`);
}

main()
  .catch((err) => fail(err.message))
  .finally(() => mongoose.disconnect());
