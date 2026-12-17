import { apiSlice } from "./apiSlice";

const LIST = { type: "User", id: "LIST" };
const PROFILE = { type: "User", id: "PROFILE" };

// After login, register or a profile update the server has set the cookie;
// put the returned user straight into the session cache.
const setSessionFromResponse = async (arg, { dispatch, queryFulfilled }) => {
 try {
  const { data } = await queryFulfilled;
  dispatch(apiSlice.util.upsertQueryData("getSession", undefined, data));
  dispatch(apiSlice.util.invalidateTags(["Order", PROFILE]));
 } catch {
  // The error is shown by the screen that called the mutation.
 }
};

export const usersApi = apiSlice.injectEndpoints({
 endpoints: (builder) => ({
  // Who is logged in (null if nobody). The only source of login state.
  getSession: builder.query({
   query: () => "/api/users/session",
   transformResponse: (res) => res.user,
   providesTags: ["Session"],
  }),
  login: builder.mutation({
   query: (body) => ({ url: "/api/users/login", method: "POST", body }),
   onQueryStarted: setSessionFromResponse,
  }),
  register: builder.mutation({
   query: (body) => ({ url: "/api/users", method: "POST", body }),
   onQueryStarted: setSessionFromResponse,
  }),
  // The caller leaves any private page, then calls forgetLogin() (below).
  logout: builder.mutation({
   query: () => ({ url: "/api/users/logout", method: "POST" }),
  }),
  // Email the buyer a 6-digit code to confirm their address.
  sendEmailCode: builder.mutation({
   query: () => ({ url: "/api/users/verify-email/send", method: "POST" }),
  }),
  verifyEmail: builder.mutation({
   query: (code) => ({ url: "/api/users/verify-email", method: "POST", body: { code } }),
   onQueryStarted: setSessionFromResponse,
  }),
  getProfile: builder.query({
   query: () => "/api/users/profile",
   providesTags: [PROFILE],
  }),
  updateProfile: builder.mutation({
   query: (body) => ({ url: "/api/users/profile", method: "PUT", body }),
   onQueryStarted: setSessionFromResponse,
  }),
  getUsers: builder.query({
   query: () => "/api/users",
   providesTags: [LIST],
  }),
  getUserDetails: builder.query({
   query: (id) => `/api/users/${id}`,
   providesTags: (result, error, id) => [{ type: "User", id }],
  }),
  updateUser: builder.mutation({
   query: ({ _id, ...body }) => ({
    url: `/api/users/${_id}`,
    method: "PUT",
    body,
   }),
   invalidatesTags: (result, error, { _id }) => [{ type: "User", id: _id }, LIST],
  }),
  deleteUser: builder.mutation({
   query: (id) => ({ url: `/api/users/${id}`, method: "DELETE" }),
   invalidatesTags: [LIST],
  }),
 }),
});

export const {
 useGetSessionQuery,
 useLoginMutation,
 useRegisterMutation,
 useLogoutMutation,
 useGetProfileQuery,
 useUpdateProfileMutation,
 useSendEmailCodeMutation,
 useVerifyEmailMutation,
 useGetUsersQuery,
 useGetUserDetailsQuery,
 useUpdateUserMutation,
 useDeleteUserMutation,
} = usersApi;

// Drop everything cached for the old login (orders, profile, user lists).
// Call it after navigating away from private pages, so none of them refetch.
export const forgetLogin = () => apiSlice.util.resetApiState();
