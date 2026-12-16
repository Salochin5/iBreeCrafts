import { apiSlice } from "./apiSlice";

const LIST = { type: "Product", id: "LIST" };

export const productsApi = apiSlice.injectEndpoints({
 endpoints: (builder) => ({
  getProducts: builder.query({
   query: ({
    keyword = "",
    category = "",
    pageNumber = 1,
    drafts = false,
    sort = "",
    minPrice = "",
    maxPrice = "",
    inStock = false,
   } = {}) => ({
    url: "/api/products",
    params: {
     keyword,
     pageNumber,
     ...(category ? { category } : {}),
     ...(sort ? { sort } : {}),
     ...(minPrice !== "" ? { minPrice } : {}),
     ...(maxPrice !== "" ? { maxPrice } : {}),
     ...(inStock ? { inStock: 1 } : {}),
     ...(drafts ? { drafts: 1 } : {}),
    },
   }),
   providesTags: [LIST],
  }),
  // [{ name, count }], most products first.
  getBrands: builder.query({
   query: () => "/api/products/brands",
   providesTags: [LIST],
  }),
  // [{ name, count, image }], most products first.
  getCategories: builder.query({
   query: () => "/api/products/categories",
   providesTags: [LIST],
  }),
  // Up to 4 products like this one, for "You may also like".
  getSimilarProducts: builder.query({
   query: (id) => `/api/products/${id}/similar`,
   providesTags: [LIST],
  }),
  // A few products matching what the shopper is typing in the search box.
  suggestProducts: builder.query({
   query: (q) => ({ url: "/api/products/suggest", params: { q } }),
   keepUnusedDataFor: 30,
  }),
  getTopProducts: builder.query({
   query: () => "/api/products/top",
   providesTags: [LIST],
  }),
  getProductDetails: builder.query({
   query: (id) => `/api/products/${id}`,
   providesTags: (result, error, id) => [{ type: "Product", id }],
  }),
  createProduct: builder.mutation({
   query: () => ({ url: "/api/products", method: "POST" }),
   invalidatesTags: [LIST, "Quote"],
  }),
  updateProduct: builder.mutation({
   query: ({ _id, ...body }) => ({
    url: `/api/products/${_id}`,
    method: "PUT",
    body,
   }),
   invalidatesTags: (result, error, { _id }) => [
    { type: "Product", id: _id },
    LIST,
    "Quote",
   ],
  }),
  deleteProduct: builder.mutation({
   query: (id) => ({ url: `/api/products/${id}`, method: "DELETE" }),
   invalidatesTags: [LIST, "Quote"],
  }),
  createReview: builder.mutation({
   query: ({ productId, ...body }) => ({
    url: `/api/products/${productId}/reviews`,
    method: "POST",
    body,
   }),
   invalidatesTags: (result, error, { productId }) => [
    { type: "Product", id: productId },
    LIST,
   ],
  }),
  // Admin: a file for a digital product (kept private on the server).
  uploadDigitalFile: builder.mutation({
   query: (formData) => ({ url: "/api/upload/digital", method: "POST", body: formData }),
  }),
  uploadProductImage: builder.mutation({
   query: (formData) => ({
    url: "/api/upload",
    method: "POST",
    body: formData,
    responseHandler: "text",
   }),
  }),
 }),
});

export const {
 useGetProductsQuery,
 useGetTopProductsQuery,
 useGetCategoriesQuery,
 useGetBrandsQuery,
 useGetSimilarProductsQuery,
 useSuggestProductsQuery,
 useGetProductDetailsQuery,
 useCreateProductMutation,
 useUpdateProductMutation,
 useDeleteProductMutation,
 useCreateReviewMutation,
 useUploadProductImageMutation,
 useUploadDigitalFileMutation,
} = productsApi;
