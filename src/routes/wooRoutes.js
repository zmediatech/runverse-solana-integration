import express from 'express';
import { getAllProducts, getAllVendors, getVendorById, getProductsFromWooCommerce } from '../utils/woocommerce.js';   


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
    search,
    slug,
    after,
    before,
    exclude,
    include,
    offset,
    order,
    orderby,
    type,
    sku,
    featured,
    category,
    brand,
    tag,
    attributes,
    on_sale,
    min_price,
    max_price,
    stock_status,
    catalog_visibility,
    rating,
    return_price_range,
    return_attribute_counts,
    return_rating_counts,
    per_page,
    page,
  } = req.query;

  const queryParams = {
    search,
    slug,
    after,
    before,
    exclude,
    include,
    offset,
    order,
    orderby,
    type,
    sku,
    featured,
    category,
    brand,
    tag,
    attributes,
    on_sale,
    min_price,
    max_price,
    stock_status,
    catalog_visibility,
    rating,
    return_price_range,
    return_attribute_counts,
    return_rating_counts,
    per_page,
    page,
  };

  try {
    const products = await getProductsFromWooCommerce(queryParams);

    const filteredProducts = products.map(product => {
      const regular = product.prices?.regular_price
        ? Number(product.prices.regular_price)
        : null;

      const sale = product.prices?.sale_price && product.prices.sale_price !== "0"
        ? Number(product.prices.sale_price)
        : null;

      const current = product.prices?.price
        ? Number(product.prices.price)
        : null;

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
        currency_symbol: product.prices?.currency_symbol || '',
        image_url: product.images?.[0]?.src || null,
        thumbnail: product.images?.[0]?.thumbnail || null,
        rating: product.average_rating,
        review_count: product.review_count,
        category: product.categories?.map(c => c.name) || [],
        brand: product.brands?.map(b => b.name) || [],
        description: product.short_description,
        full_description: product.description,
        in_stock: product.is_in_stock,
        stock_text: product.stock_availability?.text || '',
      };
    });

    res.json(filteredProducts);
  } catch (error) {
    console.error(error);
    res.status(500).send('Failed to fetch products.');
  }
});


export default router;