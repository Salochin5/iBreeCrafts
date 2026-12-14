import { useGetMyRequestsQuery } from "../slices/requestsApi";

/** How many of the buyer's requests have a price waiting for them. */
export default function useMyRequestsBadge(enabled) {
 const { data } = useGetMyRequestsQuery(undefined, { skip: !enabled });
 return enabled && data ? data.filter((r) => r.status === "quoted" && !r.expired).length : 0;
}
