import mongoose from 'mongoose';

// A blog post (decision B.1): written by admins in Markdown, shown at
// /blog/<slug> as server-rendered HTML with the byline "TICSTO".
export const POST_STATUSES = ['draft', 'published'];

const postSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    // Fixed once the post is published, so links keep working
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    summary: { type: String, trim: true, maxlength: 300 },
    body: { type: String, required: true, maxlength: 50_000 },
    status: { type: String, enum: POST_STATUSES, default: 'draft' },
    publishedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

postSchema.index({ status: 1, publishedAt: -1 });

export const Post = mongoose.model('Post', postSchema);
