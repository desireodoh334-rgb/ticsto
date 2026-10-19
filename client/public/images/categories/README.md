# Category tile photos (optional)

The "Shop by category" tiles on the home page use a photo when one is here,
and a bold icon tile when it isn't. Add any, all or none.

Exact filenames (lower case, `.jpg`):

| Category | File |
|---|---|
| Fashion | `fashion.jpg` |
| Electronics | `electronics.jpg` |
| Phones & Accessories | `phones-accessories.jpg` |
| Beauty | `beauty.jpg` |
| Home & Kitchen | `home-kitchen.jpg` |
| Furniture | `furniture.jpg` |
| Shoes & Bags | `shoes-bags.jpg` |
| Health & Personal Care | `health-personal-care.jpg` |
| Baby & Kids | `baby-kids.jpg` |
| Sports | `sports.jpg` |
| Automotive | `automotive.jpg` |
| Books | `books.jpg` |
| Food | `food.jpg` |
| Agricultural Products | `agricultural-products.jpg` |
| Other | `other.jpg` |

Rules:

- JPEG, **under 150 KB** each (`npm run check:images` checks this). Export at about 70–75% quality.
- Fashion, Electronics and Food are the large, wide tiles: use about **1200 × 700**. All others are almost square: about **600 × 500**.
- The photo is cropped to fill the tile, and the label sits bottom-left over a dark gradient: keep the subject in the centre or upper half.
- Only use photos you have the rights to, and with permission from anyone in them.
- After adding or removing a photo, restart `npm run dev` if the tile doesn't change, and rebuild for production.
