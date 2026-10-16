# Home page photos

The home page uses these four files. The ones here now are placeholders: drop
real photos in with the same names and nothing else needs to change.

| File | What it should show | Size |
|---|---|---|
| `hero.jpg` | African professionals and entrepreneurs meeting and discussing business together. Keep the left side calm: the headline sits there. | 1920 × 1080 |
| `buyers.jpg` | A shopper buying from or receiving an order from a local business. | 1200 × 900 |
| `sellers.jpg` | A small business owner at work: packing orders, in a workshop or shop. | 1200 × 900 |
| `community.jpg` | Entrepreneurs or makers working together. | 1200 × 900 |

Rules:

- JPEG, under 300 KB each (`npm run check:images` checks this). Export at about 75–80% quality.
- Same aspect ratio as above (16:9 for the hero, 4:3 for the others), or the crop will cut in.
- Only use photos you have the rights to, and with permission from the people in them.
- If a photo shows something different from the table, update its alt text in `src/features/home/HomePage.jsx`.
