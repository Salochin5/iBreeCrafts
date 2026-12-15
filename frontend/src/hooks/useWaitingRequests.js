import { useGetRequestCountQuery } from "../slices/requestsApi";

// Shoppers send requests from their own browsers, so the admin's copy is
// checked every minute and whenever the tab comes back into focus.
const LIVE = { pollingInterval: 60_000, refetchOnFocus: true, refetchOnMountOrArgChange: true };

/** How many product requests wait for the shop's price (admins only). */
export default function useWaitingRequests(enabled) {
 const { data } = useGetRequestCountQuery(undefined, { ...LIVE, skip: !enabled });
 return enabled && data ? data.waiting : 0;
}
