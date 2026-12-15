import { apiSlice } from "./apiSlice";

const orderTags = (id) => [
 { type: "Order", id },
 { type: "Order", id: "LIST" },
 { type: "Order", id: "MINE" },
];

export const ordersApi = apiSlice.injectEndpoints({
 endpoints: (builder) => ({
  // Server-side prices for a cart: [{ product, qty }]. Nothing is saved.
  // With delivery areas, add deliveryZone (its name) to price delivery.
  getQuote: builder.query({
   query: ({ orderItems, deliveryZone }) => ({
    url: "/api/orders/quote",
    method: "POST",
    body: { orderItems, deliveryZone },
   }),
   providesTags: ["Quote"],
   keepUnusedDataFor: 30,
  }),
  createOrder: builder.mutation({
   query: (body) => ({ url: "/api/orders", method: "POST", body }),
   invalidatesTags: [{ type: "Order", id: "MINE" }, { type: "Order", id: "LIST" }],
  }),
  getOrderDetails: builder.query({
   query: (id) => `/api/orders/${id}`,
   providesTags: (result, error, id) => [{ type: "Order", id }],
  }),
  getMyOrders: builder.query({
   query: () => "/api/orders/myorders",
   providesTags: [{ type: "Order", id: "MINE" }],
  }),
  getOrders: builder.query({
   query: () => "/api/orders",
   providesTags: [{ type: "Order", id: "LIST" }],
  }),
  getPayPalConfig: builder.query({
   query: () => "/api/config/paypal",
  }),
  // The server creates the PayPal order from the stored total.
  createPayPalOrder: builder.mutation({
   query: (orderId) => ({ url: `/api/orders/${orderId}/paypal`, method: "POST" }),
  }),
  // The server re-checks stock, then captures.
  capturePayPalOrder: builder.mutation({
   query: ({ orderId, paypalOrderId }) => ({
    url: `/api/orders/${orderId}/paypal/capture`,
    method: "POST",
    body: { paypalOrderId },
   }),
   invalidatesTags: (result, error, { orderId }) => [
    ...orderTags(orderId),
    { type: "Product", id: "LIST" },
    "Quote",
   ],
  }),
  // Sends the M-Pesa prompt (STK Push) to the buyer's phone.
  startMpesa: builder.mutation({
   query: ({ orderId, phone }) => ({
    url: `/api/orders/${orderId}/mpesa`,
    method: "POST",
    body: { phone },
   }),
  }),
  // How the newest prompt stands; the server asks Safaricom when needed.
  checkMpesa: builder.mutation({
   query: (orderId) => ({ url: `/api/orders/${orderId}/mpesa/check`, method: "POST" }),
  }),
  // Buyer: pay an unpaid order another way.
  changePaymentMethod: builder.mutation({
   query: ({ orderId, paymentMethod }) => ({
    url: `/api/orders/${orderId}/payment-method`,
    method: "PUT",
    body: { paymentMethod },
   }),
   invalidatesTags: (result, error, { orderId }) => orderTags(orderId),
  }),
  // Buyer: "I've sent the payment" on a WhatsApp or bank transfer order.
  reportPaymentSent: builder.mutation({
   query: ({ orderId, note }) => ({
    url: `/api/orders/${orderId}/payment-sent`,
    method: "POST",
    body: { note },
   }),
   invalidatesTags: (result, error, { orderId }) => orderTags(orderId),
  }),
  // Admin: a "WhatsApp or bank transfer" order has been paid.
  markOrderPaid: builder.mutation({
   query: ({ orderId, note }) => ({
    url: `/api/orders/${orderId}/mark-paid`,
    method: "POST",
    body: { note },
   }),
   invalidatesTags: (result, error, { orderId }) => [
    ...orderTags(orderId),
    { type: "Product", id: "LIST" },
   ],
  }),
  // A short-lived signed link for one digital line of a paid order.
  createDownloadLink: builder.mutation({
   query: ({ orderId, itemId }) => ({
    url: `/api/orders/${orderId}/items/${itemId}/download`,
    method: "POST",
   }),
  }),
  // Admin: where a paid order is now, with an optional note and date.
  updateOrderStatus: builder.mutation({
   query: ({ orderId, ...body }) => ({ url: `/api/orders/${orderId}/status`, method: "PUT", body }),
   invalidatesTags: (result, error, { orderId }) => orderTags(orderId),
  }),
  deliverOrder: builder.mutation({
   query: (orderId) => ({ url: `/api/orders/${orderId}/deliver`, method: "PUT" }),
   invalidatesTags: (result, error, orderId) => orderTags(orderId),
  }),
 }),
});

export const {
 useGetQuoteQuery,
 useCreateOrderMutation,
 useGetOrderDetailsQuery,
 useGetMyOrdersQuery,
 useGetOrdersQuery,
 useGetPayPalConfigQuery,
 useCreatePayPalOrderMutation,
 useCapturePayPalOrderMutation,
 useMarkOrderPaidMutation,
 useChangePaymentMethodMutation,
 useReportPaymentSentMutation,
 useCreateDownloadLinkMutation,
 useDeliverOrderMutation,
 useUpdateOrderStatusMutation,
 useStartMpesaMutation,
 useCheckMpesaMutation,
} = ordersApi;
