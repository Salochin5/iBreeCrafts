import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Form, Button, Row, Col, Table } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import RequestStatus from "../components/RequestStatus";
import VerifyEmail from "../components/VerifyEmail";
import useStore from "../hooks/useStore";
import { useGetSessionQuery } from "../slices/usersApi";
import { useCreateRequestMutation, useGetMyRequestsQuery } from "../slices/requestsApi";
import { errorMessage, formatPrice, siteOf } from "../utils/format";

const SHOT_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_SHOTS = 3;
const MAX_SHOT_BYTES = 5 * 1024 * 1024;

// Screenshots of the buyer's choices on the shop's page, with previews.
const Screenshots = ({ files, setFiles }) => {
 const [problem, setProblem] = useState("");
 const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
 useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

 const add = (e) => {
  const picked = [...e.target.files];
  e.target.value = "";
  const bad = picked.find((f) => !SHOT_TYPES.includes(f.type));
  const tooBig = picked.find((f) => f.size > MAX_SHOT_BYTES);
  const ok = picked.filter((f) => SHOT_TYPES.includes(f.type) && f.size <= MAX_SHOT_BYTES);
  const next = [...files, ...ok].slice(0, MAX_SHOTS);
  setProblem(
   bad
    ? "Screenshots must be pictures: jpg, png or webp."
    : tooBig
    ? "Each screenshot must be under 5 MB."
    : files.length + ok.length > MAX_SHOTS
    ? `Add up to ${MAX_SHOTS} screenshots.`
    : ""
  );
  setFiles(next);
 };

 return (
  <Form.Group controlId='requestScreenshots' className='mb-3'>
   <Form.Label>Screenshots of your choices (optional)</Form.Label>
   <Form.Text as='p' className='d-block mt-0 mb-2'>
    On the shop's page, pick the colour, size and anything else, then take a screenshot. It shows us exactly
    what you want. Up to {MAX_SHOTS}.
   </Form.Text>
   {previews.length > 0 && (
    <div className='shot-previews'>
     {previews.map((src, i) => (
      <figure key={src} className='shot-preview'>
       <img src={src} alt={`Screenshot ${i + 1}`} />
       <button
        type='button'
        className='shot-remove'
        aria-label={`Remove screenshot ${i + 1}`}
        onClick={() => setFiles(files.filter((_, j) => j !== i))}
       >
        <i className='fas fa-times'></i>
       </button>
      </figure>
     ))}
    </div>
   )}
   {files.length < MAX_SHOTS && (
    <Form.Control type='file' accept={SHOT_TYPES.join(",")} multiple onChange={add} />
   )}
   {problem && <div className='text-danger small mt-1'>{problem}</div>}
  </Form.Group>
 );
};

// The one thing to do next with a request, as a button.
const RequestAction = ({ request }) => {
 const to = `/request/${request._id}`;
 if (request.status === "quoted" && !request.expired)
  return (
   <Link to={to} className='btn btn-primary btn-sm text-nowrap'>
    View and pay
   </Link>
  );
 if (request.status === "accepted" && request.order)
  return (
   <Link to={`/order/${request.order._id ?? request.order}`} className='btn btn-outline-secondary btn-sm text-nowrap'>
    View order
   </Link>
  );
 return (
  <Link to={to} className='btn btn-outline-secondary btn-sm'>
   View
  </Link>
 );
};

const RequestScreen = () => {
 const navigate = useNavigate();
 const { storeName, productRequests, emailCodes, isLoading: storeLoading } = useStore();
 const { data: userInfo } = useGetSessionQuery();
 const isAdmin = Boolean(userInfo?.isAdmin);
 // New buyers confirm their email before their first request.
 const needsCode = Boolean(emailCodes && userInfo && !isAdmin && !userInfo.emailVerified);
 const [url, setUrl] = useState("");
 // From a search that found nothing: start the details with those words.
 const [searchParams] = useSearchParams();
 const searched = (searchParams.get("q") ?? "").trim().slice(0, 100);
 const [details, setDetails] = useState(searched ? `Looking for: ${searched}` : "");
 const [qty, setQty] = useState(1);
 const [files, setFiles] = useState([]);
 const [createRequest, { isLoading: sending, error: sendError }] = useCreateRequestMutation();
 const { data: requests, isLoading, error } = useGetMyRequestsQuery(undefined, { skip: !productRequests || isAdmin });

 if (storeLoading) return <Loader />;
 if (!productRequests) return <Message>This shop doesn't take requests right now.</Message>;
 // The shop prices requests; it doesn't send them to itself.
 if (isAdmin)
  return (
   <>
    <Meta title='Request a product' />
    <h1>Request a product</h1>
    <Message>
     This is where shoppers paste a link to ask for a price. Their requests wait for you in{" "}
     <Link to='/admin/requests'>Requests to price</Link>.
    </Message>
   </>
  );

 const submitHandler = async (e) => {
  e.preventDefault();
  try {
   let body = { url: url.trim(), details, qty: Number(qty) };
   if (files.length) {
    // With pictures, the form goes as multipart.
    const form = new FormData();
    form.append("url", body.url);
    form.append("details", details);
    form.append("qty", String(body.qty));
    files.forEach((f) => form.append("screenshots", f, f.name));
    body = form;
   }
   const created = await createRequest(body).unwrap();
   navigate(`/request/${created._id}`);
  } catch {
   // shown below
  }
 };

 return (
  <>
   <Meta title='Request a product' />
   <Row>
    <Col md={5}>
     <h1>Request a product</h1>
     <p className='text-muted'>
      Seen something on Amazon, eBay, AliExpress or another shop abroad? Paste the link.
      {storeName ? ` ${storeName}` : " We"} will reply with one price that covers the item and delivery to you,
      and you pay only if you accept it.
     </p>
     {needsCode ? (
      <VerifyEmail email={userInfo.email} intro='Before your first request, confirm your email.' />
     ) : (
      <>
      {sendError && <Message variant='danger'>{errorMessage(sendError)}</Message>}
      <Form onSubmit={submitHandler}>
       <Form.Group controlId='requestUrl' className='mb-2'>
        <Form.Label>Link to the product</Form.Label>
        <Form.Control
         type='url'
         required
         placeholder='https://www.amazon.com/...'
         value={url}
         onChange={(e) => setUrl(e.target.value)}
        />
       </Form.Group>
       <Form.Group controlId='requestDetails' className='mb-2'>
        <Form.Label>Size, colour, model or anything else</Form.Label>
        <Form.Control
         as='textarea'
         rows={3}
         maxLength={1000}
         value={details}
         onChange={(e) => setDetails(e.target.value)}
        />
       </Form.Group>
       <Form.Group controlId='requestQty' className='mb-3'>
        <Form.Label>How many</Form.Label>
        <Form.Control
         type='number'
         min={1}
         max={20}
         value={qty}
         onChange={(e) => setQty(e.target.value)}
         style={{ maxWidth: "7rem" }}
        />
       </Form.Group>
       <Screenshots files={files} setFiles={setFiles} />
       <Button type='submit' disabled={sending}>
        {sending && files.length ? "Sending..." : "Ask for a price"}
       </Button>
      </Form>
      </>
     )}
    </Col>
    <Col md={7}>
     <h2>Your requests</h2>
     {isLoading ? (
      <Loader />
     ) : error ? (
      <Message variant='danger'>{errorMessage(error)}</Message>
     ) : requests.length === 0 ? (
      <Message>You haven't asked for anything yet.</Message>
     ) : (
      <Table striped hover responsive className='table-sm'>
       <thead>
        <tr>
         <th>DATE</th>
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
          <td>
           <Link to={`/request/${r._id}`}>{siteOf(r.url)}</Link>
          </td>
          <td>{r.qty}</td>
          <td>{r.quote?.total != null ? formatPrice(r.quote.total, r.quote.currency) : ""}</td>
          <td>
           <RequestStatus request={r} />
          </td>
          <td className='text-end'>
           <RequestAction request={r} />
          </td>
         </tr>
        ))}
       </tbody>
      </Table>
     )}
    </Col>
   </Row>
  </>
 );
};

export default RequestScreen;
