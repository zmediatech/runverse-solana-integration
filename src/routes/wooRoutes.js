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
  };

  try {
    const products = await getProductsFromWooCommerce(queryParams);

    // Map the products to include only the required data
    const filteredProducts = products.map(product => ({
      name: product.name, // Adjust according to the actual field name in the API response
      price: product.price, // Adjust according to the actual field name in the API response
      original_price: product.original_price, // Adjust according to the actual field name in the API response
      image_url: product.image_url, // Adjust according to the actual field name in the API response
      rating: product.rating, // Adjust according to the actual field name in the API response
      reviews: product.reviews, // Adjust according to the actual field name in the API response
      category: product.category, // Adjust according to the actual field name in the API response
      discount: `${((product.original_price - product.price) / product.original_price * 100).toFixed(0)}% OFF`, // Assuming original_price and price are available
      description: product.description, // Adjust according to the actual field name in the API response
    }));

    res.json(filteredProducts);
  } catch (error) {
    res.status(500).send('Failed to fetch products.');
  }
});


export default router;