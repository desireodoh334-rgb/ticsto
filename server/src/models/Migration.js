import mongoose from 'mongoose';

// One-time data migrations that have run (src/migrations). Each name is
// recorded once, so running the server again never repeats one.
const migrationSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  ranAt: { type: Date, default: Date.now },
  details: mongoose.Schema.Types.Mixed,
});

export const Migration = mongoose.model('Migration', migrationSchema);
