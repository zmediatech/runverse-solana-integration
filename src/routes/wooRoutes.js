import express from 'express';
import { getAllProducts, getAllVendors, getVendorById, getProductsFromWooCommerce, getCategoriesFromWooCommerce, getProductReviewsFromStore } from '../utils/woocommerce.js';   



const router = express.Router();

router.get('/get-products', async (req, res) => {
  try {
    const products = await getAllProducts();
    res.json(products);
  } catch {
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

router.get('/get-vendors', async (req, res) => {
  try {
    const vendors = await getAllVendors();
    res.json(vendors);
  } catch {
    res.status(500).json({ error: 'Failed to fetch vendors' });
  }
});

// Add this route to handle GET /vendors/:vendorId
router.get('/get-url/:vendorId', async (req, res) => {
  try {
    const vendorId = req.params.vendorId;
    const vendor = await getVendorById(vendorId);
    res.json(vendor);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch vendor' });
  }
});

router.get('/products', async (req, res) => {
  const {
    search, slug, after, before, exclude, include, offset, order, orderby, type,
    sku, featured, category, brand, tag, attributes, on_sale, min_price, max_price,
    stock_status, catalog_visibility, rating, return_price_range, return_attribute_counts,
    return_rating_counts,
    // NEW:
    page,
    per_page,
  } = req.query;

  const queryParams = {
    search, slug, after, before, exclude, include, offset, order, orderby, type,
    sku, featured, category, brand, tag, attributes, on_sale, min_price, max_price,
    stock_status, catalog_visibility, rating, return_price_range, return_attribute_counts,
    return_rating_counts,
    page,
    per_page,
    status: 'publish', // optional: ensure only published products
  };

  try {
    const { items, meta } = await getProductsFromWooCommerce(queryParams);

    const data = items.map((product) => {
      const regular = product.regular_price ? Number(product.regular_price) : null;
      const sale = product.sale_price && product.sale_price !== '0' ? Number(product.sale_price) : null;
      let discount = null;
      if (regular && sale && regular > sale) {
        discount = `${(((regular - sale) / regular) * 100).toFixed(0)}% OFF`;
      }

      return {
        id: product.id,
        name: product.name,
        slug: product.slug,
        permalink: product.permalink,
        price: product.price,
        regular_price: product.regular_price,
        sale_price: product.sale_price,
        discount,
        currency_symbol: '', // REST API doesn’t return symbol here
        image_url: product.images?.[0]?.src || null,
        images: product.images?.map(img => img.src) || [],
        thumbnail: product.images?.[0]?.src || null, // REST has no 'thumbnail' field; reuse src
        rating: product.average_rating,
        review_count: product.rating_count,
        category: product.categories?.map((c) => c.name) || [],
        brand: product.brands?.map(b => b.name) || [], // REST core doesn’t include brands unless a plugin exposes it
        description: product.short_description,
        full_description: product.description,
        in_stock: product.stock_status === 'instock',
        stock_text: product.stock_status || '',
      };
    });

    res.json({ data, meta });
  } catch (error) {
    console.error(error);
    res.status(500).send('Failed to fetch products.');
  }
});

/**
 * NEW: Categories route
 * Supports common WC params: page, per_page, search, parent, hide_empty, slug, include, exclude, order, orderby
 * Example: GET /api/categories?parent=0&per_page=50&hide_empty=true
 */
router.get('/categories', async (req, res) => {
  const {
    page,
    per_page,
    search,
    parent,         // category parent id (0 for top-level)
    hide_empty,     // true/false
    slug,
    include,
    exclude,
    order,
    orderby,        // 'name' | 'id' | 'slug' | 'menu_order' | 'include'
  } = req.query;

  const queryParams = {
    page,
    per_page,
    search,
    parent,
    hide_empty,
    slug,
    include,
    exclude,
    order,
    orderby,
  };

  try {
    const { items, meta } = await getCategoriesFromWooCommerce(queryParams);

    const data = items.map((cat) => ({
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      description: cat.description || '',
      parent: cat.parent,
      count: cat.count, // number of products
      image_url: cat.image?.src || null,
      menu_order: cat.menu_order ?? 0,
    }));

    res.json({ data, meta });
  } catch (error) {
    console.error(error);
    res.status(500).send('Failed to fetch categories.');
  }
});

router.get('/reviews', async (req, res) => {
  try {
    const product_id = req.query.product_id;
    const page = req.query.page ? Number(req.query.page) : 1;
    const per_page = req.query.per_page ? Number(req.query.per_page) : 10;

    if (!product_id) {
      return res.status(400).json({ error: 'product_id is required' });
    }

    const { items, meta } = await getProductReviewsFromStore(product_id, page, per_page);

    // Forward pagination hints & allow short caching
    res.set('x-wp-total', String(meta.total || ''));
    res.set('x-wp-totalpages', String(meta.totalPages || ''));
    res.set('Cache-Control', 'public, max-age=60');

    return res.json({ data: items, meta });
  } catch (error) {
    console.error('Failed to fetch reviews:', error.response?.data || error.message);
    return res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});


export default router;