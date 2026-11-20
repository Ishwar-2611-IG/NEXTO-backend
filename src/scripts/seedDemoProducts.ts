import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { Product } from '../modules/products/product.model.js';
import { Category } from '../modules/categories/category.model.js';

/** Explicit, idempotent local-demo seed. Never run this against production data. */
const products = [
  { name: 'Orbit Graphic Hoodie', slug: 'orbit-graphic-hoodie', audience: 'men', category: 'Hoodies', price: 2999, image: 'photo-1556821840-3a63f95609a7', description: 'A relaxed heavyweight hoodie with a considered everyday fit.' },
  { name: 'Boxy Essential Tee', slug: 'boxy-essential-tee', audience: 'unisex', category: 'T-Shirts', price: 1799, image: 'photo-1521572163474-6864f9cf17ab', description: 'A soft cotton essential with an easy boxy silhouette.' },
  { name: 'Washed Denim Jacket', slug: 'washed-denim-jacket', audience: 'men', category: 'Jackets', price: 3499, image: 'photo-1523205771623-e0faa4d2813d', description: 'A washed denim layer designed for repeat wear.' },
  { name: 'Relaxed Cargo Trousers', slug: 'relaxed-cargo-trousers', audience: 'men', category: 'Bottoms', price: 2999, image: 'photo-1515886657613-9f3515b0c78f', description: 'Utility-inspired trousers with a relaxed, versatile shape.' },
  { name: 'Cropped Essential Tee', slug: 'cropped-essential-tee', audience: 'women', category: 'T-Shirts', price: 1799, image: 'photo-1503342217505-b0a15ec3261c', description: 'A clean cropped tee made for everyday layering.' },
  { name: 'Essential Everyday Hoodie', slug: 'essential-everyday-hoodie', audience: 'women', category: 'Hoodies', price: 2799, image: 'photo-1556821840-3a63f95609a7', description: 'A soft, easy hoodie with a modern relaxed fit.' },
  { name: 'Wide Leg Denim Jeans', slug: 'wide-leg-denim-jeans', audience: 'women', category: 'Bottoms', price: 3499, image: 'photo-1541099649105-f69ad21f3246', description: 'Wide-leg denim with a timeless mid-rise shape.' },
  { name: 'Minimal Shirt Dress', slug: 'minimal-shirt-dress', audience: 'women', category: 'Dresses', price: 2499, image: 'photo-1539008835657-9e8e9680c956', description: 'A versatile shirt dress with understated detailing.' },
  { name: 'NEXTO Everyday Cap', slug: 'nexto-everyday-cap', audience: 'accessories', category: 'Caps', price: 1299, image: 'photo-1588850561407-ed78c282e89b', description: 'A low-profile cap that finishes an everyday look.' },
  { name: 'Urban Frame Sunglasses', slug: 'urban-frame-sunglasses', audience: 'accessories', category: 'Sunglasses', price: 1999, image: 'photo-1511499767150-a48a237f0083', description: 'Minimal sunglasses with a clean, structured frame.' },
  { name: 'Utility Crossbody Bag', slug: 'utility-crossbody-bag', audience: 'accessories', category: 'Bags', price: 2499, image: 'photo-1548036328-c9fa89d128fa', description: 'A compact utility bag for everyday essentials.' },
  { name: 'Street Runner Sneakers', slug: 'street-runner-sneakers', audience: 'unisex', category: 'Footwear', price: 4999, image: 'photo-1542291026-7eec264c27ff', description: 'A versatile everyday sneaker with a streamlined profile.' },
] as const;
const sizesByAudience: Record<'men' | 'women' | 'unisex' | 'accessories', string[]> = { men: ['S', 'M', 'L', 'XL'], women: ['XS', 'S', 'M', 'L'], unisex: ['S', 'M', 'L', 'XL'], accessories: ['One Size'] };
const colors = ['Black', 'Ivory'];

async function seed() {
  await connectDatabase();
  try {
    for (const categoryName of [...new Set(products.map((product) => product.category))]) {
      const slug = categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      await Category.updateOne({ slug }, { $setOnInsert: { name: categoryName, slug, description: `${categoryName} from the NEXTO everyday collection.`, imageUrl: '', isActive: true } }, { upsert: true });
    }
    let created = 0;
    for (const item of products) {
      const imageUrl = `https://images.unsplash.com/${item.image}?auto=format&fit=crop&w=1000&q=85`;
      const variants = sizesByAudience[item.audience].flatMap((size) => colors.map((color) => ({
        sku: `${item.slug.slice(0, 12).toUpperCase().replace(/-/g, '')}-${size.toUpperCase().replace(/\s/g, '')}-${color.toUpperCase()}`,
        size, color, stock: item.audience === 'accessories' ? 24 : 12,
        images: [{ url: imageUrl, alt: item.name }],
      })));
      const result = await Product.updateOne({ slug: item.slug }, { $setOnInsert: {
        name: item.name, slug: item.slug, description: item.description, metaTitle: `${item.name} | NEXTO`,
        metaDescription: item.description, ogImage: imageUrl, price: item.price * 100,
        category: item.category, audience: item.audience, images: [{ url: imageUrl, alt: item.name }],
        variants, isActive: true,
      } }, { upsert: true });
      if (result.upsertedCount) created += 1;
    }
    console.info(`NEXTO demo seed complete: ${created} new products added; existing slugs were left unchanged.`);
  } finally { await disconnectDatabase(); }
}
seed().catch((error: unknown) => { console.error('Demo seed failed:', error instanceof Error ? error.message : error); process.exitCode = 1; });
