import { apiSlice } from "./apiSlice";

// "Get me this from abroad": buyer asks, shop quotes, buyer orders.
const tags = (id) => [
 { type: "Request", id },
 { type: "Request", id: "MINE" },
 { type: "Request", id: "LIST" },
];

export const requestsApi = apiSlice.injectEndpoints({
 endpoints: (builder) => ({
  createRequest: builder.mutation({
   query: (body) => ({ url: "/api/requests", method: "POST", body }),
   invalidatesTags: [{ type: "Request", id: "MINE" }, { type: "Request", id: "LIST" }],
  }),
  getMyRequests: builder.query({
   query: () => "/api/requests/mine",
   providesTags: [{ type: "Request", id: "MINE" }],
  }),
  getRequests: builder.query({
   query: (status) => (status ? `/api/requests?status=${status}` : "/api/requests"),
   providesTags: [{ type: "Request", id: "LIST" }],
  }),
  // Requests waiting for a price, for the admin's badge.
  getRequestCount: builder.query({
   query: () => "/api/requests/count",
   providesTags: [{ type: "Request", id: "LIST" }],
  }),
  getRequest: builder.query({
   query: (id) => `/api/requests/${id}`,
   providesTags: (result, error, id) => [{ type: "Request", id }],
  }),
  quoteRequest: builder.mutation({
   query: ({ id, ...body }) => ({ url: `/api/requests/${id}/quote`, method: "PUT", body }),
   invalidatesTags: (result, error, { id }) => tags(id),
  }),
  declineRequest: builder.mutation({
   query: ({ id, reason }) => ({ url: `/api/requests/${id}/decline`, method: "PUT", body: { reason } }),
   invalidatesTags: (result, error, { id }) => tags(id),
  }),
  // Send a request to Millie, the scout agent, again.
  rescoutRequest: builder.mutation({
   query: (id) => ({ url: `/api/requests/${id}/scout`, method: "POST" }),
   invalidatesTags: (result, error, id) => [{ type: "Request", id }],
  }),
  cancelRequest: builder.mutation({
   query: (id) => ({ url: `/api/requests/${id}/cancel`, method: "PUT" }),
   invalidatesTags: (result, error, id) => tags(id),
  }),
  // Accepting the price creates an order at exactly that price.
  orderRequest: builder.mutation({
   query: ({ id, ...body }) => ({ url: `/api/requests/${id}/order`, method: "POST", body }),
   invalidatesTags: (result, error, { id }) => [
    ...tags(id),
    { type: "Order", id: "MINE" },
    { type: "Order", id: "LIST" },
   ],
  }),
 }),
});

export const {
 useCreateRequestMutation,
 useGetMyRequestsQuery,
 useGetRequestsQuery,
 useGetRequestCountQuery,
 useGetRequestQuery,
 useQuoteRequestMutation,
 useDeclineRequestMutation,
 useCancelRequestMutation,
 useRescoutRequestMutation,
 useOrderRequestMutation,
} = requestsApi;
