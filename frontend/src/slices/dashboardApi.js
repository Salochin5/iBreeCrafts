import { apiSlice } from "./apiSlice";

export const dashboardApi = apiSlice.injectEndpoints({
 endpoints: (builder) => ({
  // What needs the shop today (admins only).
  getDashboard: builder.query({
   query: () => "/api/dashboard",
   providesTags: ["Order", "Request", "Product"],
   keepUnusedDataFor: 0,
  }),
 }),
});

export const { useGetDashboardQuery } = dashboardApi;
