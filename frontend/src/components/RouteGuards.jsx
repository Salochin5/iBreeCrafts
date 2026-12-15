import { Navigate, Outlet, useLocation } from "react-router";
import Loader from "./Loader";
import { useGetSessionQuery } from "../slices/usersApi";

const useGuard = (allowed) => {
 const { data: user, isLoading } = useGetSessionQuery();
 const location = useLocation();
 if (isLoading) return <Loader />;
 if (allowed(user)) return <Outlet />;
 // Keep the query too, so /request?q=... comes back with its words.
 const redirect = encodeURIComponent(location.pathname.slice(1) + location.search);
 return <Navigate to={`/login?redirect=${redirect}`} replace />;
};

// Logged-in users only; others go to /login and come back afterwards.
export const PrivateRoute = () => useGuard((user) => Boolean(user));

export const AdminRoute = () => useGuard((user) => Boolean(user?.isAdmin));
