import { User } from '../models/index.js';
import { hashPassword } from '../utils/password.js';
import { registerSchema } from '../validators/auth.schemas.js';

// Sets a new password for an account and signs it out everywhere. Used only by
// the command-line script `npm run reset-password` (there is no HTTP route).
// Throws an Error with a message safe to print; the password never appears in it.
export async function resetPassword(emailInput, password) {
  const email = registerSchema.shape.email.safeParse(emailInput);
  if (!email.success) throw new Error('That email address is not valid.');
  const parsed = registerSchema.shape.password.safeParse(password);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(' '));

  const passwordHash = await hashPassword(parsed.data);
  const user = await User.findOneAndUpdate(
    { email: email.data },
    { $set: { passwordHash, passwordChangedAt: new Date() }, $inc: { sessionVersion: 1 } },
    { returnDocument: 'after' }
  );
  if (!user) throw new Error(`No account uses ${email.data}. Nothing was changed.`);
  return { email: user.email, role: user.role, changedAt: user.passwordChangedAt };
}
