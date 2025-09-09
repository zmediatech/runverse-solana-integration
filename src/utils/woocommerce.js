import WooCommerceRestApiPkg from "@woocommerce/woocommerce-rest-api";
import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const WooCommerceRestApi = WooCommerceRestApiPkg.default || WooCommerceRestApiPkg;


const api = new WooCommerceRestApi({
  url: process.env.WORDPRESS_SITE_URL, 
  consumerKey: process.env.WC_CONSUMER_KEY,
  consumerSecret: process.env.WC_CONSUMER_SECRET,
  version: "wc/v3",
  queryStringAuth: true,
});

/**
 * Create WooCommerce customer
 * @param {string} email 
 * @param {string} firstName 
 * @param {string} lastName 
 * @param {string} username
 * @returns {number} WooCommerce customer ID
 */
export async function createWooCommerceCustomer(email, firstName, lastName, username) {
  try {
    const response = await api.post("customers", {
      email,
      first_name: firstName,
      last_name: lastName,
      username,
      password: Math.random().toString(36).slice(-8) // random password if you want
    });

    return response.data.id;
  } catch (error) {
    console.error("Error creating WooCommerce customer:", error.response?.data || error.message);
    throw error;
  }
}

export async function getAllProducts() {
  try {
    const response = await api.get('products', { per_page: 100 });
    return response.data.map(product => ({
      productId: product.id,
      productName: product.name,
      picture: product.images.length > 0 ? product.images[0].src : null,
      gallery: product.images.map(img => img.src)
    }));
  } catch (error) {
    console.error("WooCommerce API Error:", error.response?.data || error.message);
    throw error;
  }
}

export async function getAllVendors() {
  try {
    const response = await axios.get('https://multivendor.zmedia.com.pk/wp-json/dokan/v1/stores');
    const vendors = response.data.map(store => ({
      vendorId: store.id,
      vendorName: store.store_name,
      shopUrl: store.shop_url,
    }));
    return vendors;
  } catch (error) {
    console.error('Failed to fetch vendors:', error);
    throw error;
  }
}

export async function getVendorById(vendorId) {
  try {
    const response = await axios.get(`https://multivendor.zmedia.com.pk/wp-json/dokan/v1/stores/${vendorId}`);
    // The response should be a single vendor/store object
    return {
      shopUrl: response.data.shop_url,
    };
  } catch (error) {
    console.error(`Failed to fetch vendor with ID ${vendorId}:`, error.response?.data || error.message);
    throw error;
  }
}

export async function getProductsFromWooCommerce(queryParams) {
  try {
    const page = Number(queryParams.page) > 0 ? Number(queryParams.page) : 1;
    const per_page =
      Number(queryParams.per_page) > 0 && Number(queryParams.per_page) <= 100
        ? Number(queryParams.per_page)
        : 20; // pick your default

    // Pass through all filters, but ensure page/per_page are set
    const params = { ...queryParams, page, per_page };

    const res = await api.get('products', params);

    // WooCommerce REST gives totals in headers
    const total = Number(res.headers?.['x-wp-total'] ?? 0);
    const totalPages = Number(res.headers?.['x-wp-totalpages'] ?? 0);

    return {
      items: res.data || [],
      meta: {
        page,
        per_page,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  } catch (error) {
    console.error('WooCommerce API Error:', error.response?.data || error.message);
    throw error;
  }
}


/**
 * NEW: Categories with pagination/filters.
 * Mirrors the { items, meta } shape used by getProductsFromWooCommerce.
 * Supports Woo params like: page, per_page, search, parent, hide_empty, slug, include, exclude, order, orderby.
 */
export async function getCategoriesFromWooCommerce(queryParams = {}) {
  try {
    const page = Number(queryParams.page) > 0 ? Number(queryParams.page) : 1;
    const per_page =
      Number(queryParams.per_page) > 0 && Number(queryParams.per_page) <= 100
        ? Number(queryParams.per_page)
        : 50; // sensible default for categories

    // Normalize boolean-like string for hide_empty if provided
    let hide_empty = queryParams.hide_empty;
    if (typeof hide_empty === 'string') {
      hide_empty = hide_empty === 'true' || hide_empty === '1';
    }

    const params = {
      ...queryParams,
      page,
      per_page,
      ...(hide_empty !== undefined ? { hide_empty } : {}),
    };

    const res = await api.get('products/categories', params);

    const total = Number(res.headers?.['x-wp-total'] ?? 0);
    const totalPages = Number(res.headers?.['x-wp-totalpages'] ?? 0);

    return {
      items: res.data || [],
      meta: {
        page,
        per_page,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  } catch (error) {
    console.error('WooCommerce API Error (categories):', error.response?.data || error.message);
    throw error;
  }
}

/**
 * (Optional) Fetch a single category by ID.
 */
export async function getCategoryById(id) {
  try {
    const res = await api.get(`products/categories/${id}`);
    return res.data;
  } catch (error) {
    console.error(`WooCommerce API Error (category ${id}):`, error.response?.data || error.message);
    throw error;
  }
}


// ...top of file already has: import axios from 'axios'; dotenv.config(); etc.

// NEW: Fetch product reviews via WooCommerce Store API (no auth required)
export async function getProductReviewsFromStore(product_id, page = 1, per_page = 10) {
  try {
    const base = (process.env.WORDPRESS_SITE_URL || '').replace(/\/$/, '');
    if (!base) throw new Error('WORDPRESS_SITE_URL is not set');

    const url = `${base}/wp-json/wc/store/v1/products/reviews`;

    const res = await axios.get(url, {
      params: { product_id, page, per_page },
    });

    const total = Number(res.headers?.['x-wp-total'] ?? 0);
    const totalPages = Number(res.headers?.['x-wp-totalpages'] ?? 0);

    const items = (res.data || []).map((r) => ({
      id: r.id,
      product_id: r.product_id ?? product_id,
      name: r.name || r.reviewer || 'Anonymous',
      rating: r.rating ?? 0,
      verified: !!r.verified,
      // Store API returns HTML in `review`
      review_html: r.review || '',
      // Prefer GMT if present, normalize to ISO with Z
      date: r.date_created_gmt ? `${r.date_created_gmt}Z` : r.date_created || null,
    }));

    return {
      items,
      meta: {
        page: Number(page),
        per_page: Number(per_page),
        total,
        totalPages,
        hasNext: Number(page) < totalPages,
        hasPrev: Number(page) > 1,
      },
    };
  } catch (error) {
    console.error('WooCommerce Store API (reviews) Error:', error.response?.data || error.message);
    throw error;
  }
}

