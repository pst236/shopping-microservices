'use strict';

// Deterministic sample data: every replica generates the same 50 products, so
// replicas that start at the same time and all seed write identical values.
const CATEGORIES = [
  {
    name: 'Electronics',
    priceRange: [29, 249],
    blurb: 'Built for everyday use at home or on the go.',
    items: ['Headphones', 'Speaker', 'Keyboard', 'Mouse', 'Webcam', 'Charger', 'Smartwatch', 'Monitor', 'Router', 'Earbuds'],
  },
  {
    name: 'Home',
    priceRange: [9, 89],
    blurb: 'A small upgrade that makes any room feel finished.',
    items: ['Lamp', 'Mug', 'Blanket', 'Vase', 'Candle', 'Clock', 'Cushion', 'Kettle', 'Planter', 'Rug'],
  },
  {
    name: 'Outdoors',
    priceRange: [19, 299],
    blurb: 'Tested on trails, campsites and rainy weekends.',
    items: ['Backpack', 'Tent', 'Water Bottle', 'Hammock', 'Headlamp', 'Sleeping Bag', 'Trekking Poles', 'Cooler', 'Camp Stove', 'Compass'],
  },
  {
    name: 'Books',
    priceRange: [7, 39],
    blurb: 'A good pick for a quiet evening or a long flight.',
    items: ['Cookbook', 'Novel', 'Field Guide', 'Atlas', 'Journal', 'Sketchbook', 'Poetry Collection', 'Biography', 'Puzzle Book', 'Travel Guide'],
  },
  {
    name: 'Clothing',
    priceRange: [12, 129],
    blurb: 'Comfortable, durable and easy to layer.',
    items: ['Hoodie', 'T-Shirt', 'Rain Jacket', 'Beanie', 'Scarf', 'Sneakers', 'Socks', 'Fleece', 'Cap', 'Gloves'],
  },
];

const BRANDS = ['Aurora', 'Summit', 'Harbor', 'Nimbus', 'Cedar', 'Ember', 'Polar', 'Velvet', 'Atlas', 'Juniper'];
const TRAITS = ['lightweight', 'compact', 'premium', 'classic', 'durable', 'minimalist', 'cozy', 'versatile', 'handcrafted', 'eco-friendly'];

function buildProducts(imageBaseUrl) {
  const products = [];
  CATEGORIES.forEach((category, c) => {
    category.items.forEach((item, i) => {
      const n = c * category.items.length + i + 1;
      const brand = BRANDS[(i * 3 + c) % BRANDS.length];
      const trait = TRAITS[(i + c * 7) % TRAITS.length];
      const [min, max] = category.priceRange;
      const price = Number((min + ((n * 37) % (max - min)) + 0.99).toFixed(2));
      products.push({
        id: String(n),
        name: `${brand} ${item}`,
        description: `${/^[aeiou]/.test(trait) ? 'An' : 'A'} ${trait} ${item.toLowerCase()} from ${brand}. ${category.blurb}`,
        price,
        category: category.name,
        imageUrl: `${imageBaseUrl}/seed/shop-product-${n}/480/360`,
      });
    });
  });
  return products;
}

module.exports = { buildProducts };
