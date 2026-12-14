import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

// Same-origin requests carry the httpOnly login cookie automatically.
const rawBaseQuery = fetchBaseQuery({ baseUrl: "", credentials: "same-origin" });

// A 401 means the cookie expired or was cleared: re-check who is logged in.
const baseQuery = async (args, api, extra) => {
 const result = await rawBaseQuery(args, api, extra);
 if (result.error?.status === 401 && api.endpoint !== "getSession") {
  api.dispatch(apiSlice.util.invalidateTags(["Session"]));
 }
 return result;
};

export const apiSlice = createApi({
 baseQuery,
 tagTypes: ["Product", "Order", "User", "Session", "Quote", "Settings", "Request"],
 endpoints: () => ({}),
});
