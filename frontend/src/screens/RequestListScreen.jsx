import { useState } from "react";
import { Link } from "react-router";
import { Table, Button, Form, Badge } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import RequestStatus from "../components/RequestStatus";
import useWaitingRequests from "../hooks/useWaitingRequests";
import { useGetRequestsQuery } from "../slices/requestsApi";
import { errorMessage, formatPrice, siteOf } from "../utils/format";

const FILTERS = [
 ["requested", "Waiting for a price"],
 ["quoted", "Priced"],
 ["accepted", "Ordered"],
 ["declined", "Declined"],
 ["cancelled", "Cancelled"],
 ["", "All"],
];

const RequestListScreen = () => {
 const [status, setStatus] = useState("requested");
 // New requests come from shoppers' browsers, not this one: fetch fresh on
 // opening the page, when the tab regains focus, and every 30 seconds.
 const { data: requests, isLoading, error } = useGetRequestsQuery(status, {
  refetchOnMountOrArgChange: true,
  refetchOnFocus: true,
  pollingInterval: 30_000,
 });
 // Opening the list also refreshes the waiting count in the header.
 useWaitingRequests(true);

 return (
  <>
   <Meta title='Admin: Requests' />
   <div className='d-flex align-items-center justify-content-between flex-wrap gap-2'>
    <h1>Requests</h1>
    <Form.Select
     aria-label='Show requests'
     value={status}
     onChange={(e) => setStatus(e.target.value)}
     style={{ width: "auto" }}
    >
     {FILTERS.map(([value, label]) => (
      <option key={value} value={value}>
       {label}
      </option>
     ))}
    </Form.Select>
   </div>
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : requests.length === 0 ? (
    <Message>Nothing here.</Message>
   ) : (
    <Table striped bordered hover responsive className='table-sm'>
     <thead>
      <tr>
       <th>DATE</th>
       <th>BUYER</th>
       <th>FROM</th>
       <th>QTY</th>
       <th>PRICE</th>
       <th>STATUS</th>
       <th></th>
      </tr>
     </thead>
     <tbody>
      {requests.map((r) => (
       <tr key={r._id}>
        <td>{r.createdAt.substring(0, 10)}</td>
        <td>{r.user?.name}</td>
        <td>
         {siteOf(r.url)}
         {r.screenshots?.length > 0 && (
          <span className='text-muted ms-1 text-nowrap' title='Screenshots of the choices'>
           <i className='fas fa-camera'></i> {r.screenshots.length}
          </span>
         )}
        </td>
        <td>{r.qty}</td>
        <td>
         {r.quote?.total != null ? (
          formatPrice(r.quote.total, r.quote.currency)
         ) : r.draft?.total != null ? (
          <span className='text-muted' title='Draft, not sent yet'>
           {formatPrice(r.draft.total, r.draft.currency)} (draft)
          </span>
         ) : (
          ""
         )}
        </td>
        <td>
         <RequestStatus request={r} />
         {r.status === "requested" && r.draft?.draftedAt && (
          <Badge
           bg={r.draft.unavailable ? "danger" : "info"}
           text={r.draft.unavailable ? undefined : "dark"}
           className='ms-1'
           data-testid='draft-badge'
          >
           {r.draft.unavailable ? "Price by hand" : "Draft ready"}
          </Badge>
         )}
        </td>
        <td>
         <Button as={Link} to={`/request/${r._id}`} className='btn-sm my-1'>
          {r.status === "requested" ? "Price it" : "Details"}
         </Button>
        </td>
       </tr>
      ))}
     </tbody>
    </Table>
   )}
  </>
 );
};

export default RequestListScreen;
