import { apiSlice } from "./apiSlice";

export const settingsApi = apiSlice.injectEndpoints({
 endpoints: (builder) => ({
  // Store name, logo, colours, currencies, payment methods... (public)
  getSettings: builder.query({
   query: () => "/api/settings",
   providesTags: ["Settings"],
   keepUnusedDataFor: 3600,
  }),
  getAdminSettings: builder.query({
   query: () => "/api/settings/admin",
   providesTags: ["Settings"],
  }),
  updateSettings: builder.mutation({
   query: (body) => ({ url: "/api/settings/admin", method: "PUT", body }),
   invalidatesTags: ["Settings", "Quote"],
  }),
 }),
});

export const { useGetSettingsQuery, useGetAdminSettingsQuery, useUpdateSettingsMutation } =
 settingsApi;
