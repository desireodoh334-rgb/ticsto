// Sets a new password for an existing TICSTO account and signs it out on every
// device. Run on the server, in a terminal: npm run reset-password
// There is no web route for this. The password is typed hidden, twice, and is
// never printed, logged or stored anywhere but as a hash.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { resetPassword } from '../src/services/passwordReset.js';
import { User } from '../src/models/index.js';
import { ask, askHidden, fail } from './prompt.js';

async function main() {
  if (!process.stdin.isTTY) fail('Run this in an interactive terminal so the password can be typed safely.');

  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 }).catch((err) => {
    fail(`Could not connect to MongoDB (check MONGO_URI in server/.env): ${err.message}`);
  });

  const email = (await ask('Account email: ')).toLowerCase();
  const user = await User.findOne({ email });
  if (!user) fail(`No account uses ${email || 'that email'}. Nothing was changed.`);

  const password = await askHidden('New password (8–128 characters, hidden): ');
  const confirm = await askHidden('Repeat the new password: ');
  if (password !== confirm) fail('The passwords did not match. Nothing was changed.');

  try {
    const done = await resetPassword(email, password);
    console.log(`Password changed for ${done.email} (${done.role}) at ${done.changedAt.toISOString()}. They are signed out on every device.`);
  } catch (err) {
    fail(err.message.endsWith('Nothing was changed.') ? err.message : `${err.message} Nothing was changed.`);
  }
}

main()
  .catch((err) => fail(err.message))
  .finally(() => mongoose.disconnect());
