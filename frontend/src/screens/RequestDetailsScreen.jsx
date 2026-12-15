import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useSelector } from "react-redux";
import { Row, Col, Card, ListGroup, Form, Button } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import RequestStatus from "../components/RequestStatus";
import useStore from "../hooks/useStore";
import { useGetSessionQuery } from "../slices/usersApi";
import {
 useGetRequestQuery,
 useQuoteRequestMutation,
 useDeclineRequestMutation,
 useCancelRequestMutation,
 useOrderRequestMutation,
 useRescoutRequestMutation,
} from "../slices/requestsApi";
import { useGetAdminSettingsQuery } from "../slices/settingsApi";
import { errorMessage, formatPrice, METHOD_KEYS, PAYMENT_LABELS, siteOf } from "../utils/format";


const OPEN = ["requested", "quoted"];

const Field = ({ id, label, value, onChange, ...rest }) => (
 <Form.Group controlId={id} className='mb-2'>
  <Form.Label>{label}</Form.Label>
  <Form.Control value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
 </Form.Group>
);

const timeOf = (iso) =>
 new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// Admin: what Millie, the scout agent, found, and whether she got the request.
const ScoutPanel = ({ request }) => {
 const { data: settings } = useGetAdminSettingsQuery();
 const [rescout, { isLoading, error }] = useRescoutRequestMutation();
 const name = settings?.scoutName || "Millie";
 const d = request.draft;
 if (!settings?.scoutConfigured && !d) return null;
 const waiting = request.status === "requested";

 return (
  <Card className='mt-3' data-testid='scout-draft'>
   <Card.Body>
    <h2 className='h5'>{name}'s draft</h2>
    {d?.unavailable ? (
     <Message variant='warning'>
      {name} couldn't price this: {d.note}
     </Message>
    ) : d?.draftedAt ? (
     <>
      <p className='mb-1'>
       Found {d.title ? <strong>{d.title}</strong> : "it"} at{" "}
       <strong>{formatPrice(d.sourcePrice, d.sourceCurrency)}</strong> per item
       {d.weightKg != null ? `, ${d.weightKg} kg each` : ", with no weight (minimum delivery used)"}.
      </p>
      <p className='mb-1'>
       Draft: {formatPrice(d.itemPrice, d.currency)} per item + {formatPrice(d.shipping, d.currency)} delivery ={" "}
       <strong data-testid='draft-total'>{formatPrice(d.total, d.currency)}</strong>
      </p>
      {d.note && <p className='mb-1 text-muted' style={{ whiteSpace: "pre-wrap" }}>{d.note}</p>}
      {waiting && (
       <p className='mb-0 small text-muted'>
        It's filled in below. Check it, change anything, then press Send price. The buyer sees nothing until you do.
       </p>
      )}
     </>
    ) : request.scout?.sentAt ? (
     <p className='mb-1'>
      {request.scout.delivered
       ? `Sent to ${name} at ${timeOf(request.scout.sentAt)}. Her draft will show here.`
       : `${name} didn't answer at ${timeOf(request.scout.sentAt)}.`}
     </p>
    ) : (
     <p className='mb-1'>Not sent to {name} yet.</p>
    )}
    {d?.draftedAt && <p className='mb-1 small text-muted'>Drafted {timeOf(d.draftedAt)}</p>}
    {error && <Message variant='danger'>{errorMessage(error)}</Message>}
    {waiting && settings?.scoutConfigured && (
     <Button variant='outline-secondary' size='sm' className='mt-1' disabled={isLoading} onClick={() => rescout(request._id)}>
      Ask {name} again
     </Button>
    )}
   </Card.Body>
  </Card>
 );
};

// Admin: give or change the all-in price, or say no. A draft from Millie
// fills the form until the shop has sent a price of its own.
const AdminPanel = ({ request, currency }) => {
 const draft = request.draft?.draftedAt && !request.draft.unavailable ? request.draft : null;
 const start = request.quote?.total != null ? request.quote : draft;
 const [itemPrice, setItemPrice] = useState(start?.itemPrice ?? "");
 const [shipping, setShipping] = useState(start?.shipping ?? "");
 const [note, setNote] = useState(request.quote?.note ?? "");
 const [validDays, setValidDays] = useState(7);
 const [reason, setReason] = useState("");
 const [quote, { isLoading: quoting, error: quoteError }] = useQuoteRequestMutation();
 const [decline, { isLoading: declining, error: declineError }] = useDeclineRequestMutation();
 const total =
  Number(itemPrice) > 0 ? Number(itemPrice) * request.qty + (Number(shipping) || 0) : null;

 const submitQuote = (e) => {
  e.preventDefault();
  quote({
   id: request._id,
   itemPrice: Number(itemPrice),
   shipping: Number(shipping) || 0,
   note,
   validDays: Number(validDays),
  }).catch(() => {});
 };
 const submitDecline = (e) => {
  e.preventDefault();
  decline({ id: request._id, reason }).catch(() => {});
 };

 return (
  <Card className='mt-3' data-testid='admin-quote'>
   <Card.Body>
    <h2>{request.quote ? "Change the price" : "Give a price"}</h2>
    {quoteError && <Message variant='danger'>{errorMessage(quoteError)}</Message>}
    <Form onSubmit={submitQuote}>
     <Row>
      <Col sm={6}>
       <Field
        id='quoteItemPrice'
        label={`Price per item, landed (${currency})`}
        type='number'
        step='any'
        min='0'
        required
        value={itemPrice}
        onChange={setItemPrice}
       />
      </Col>
      <Col sm={6}>
       <Field
        id='quoteShipping'
        label={`Delivery to the buyer (${currency})`}
        type='number'
        step='any'
        min='0'
        value={shipping}
        onChange={setShipping}
       />
      </Col>
     </Row>
     <Field
      id='quoteNote'
      label='Note for the buyer'
      as='textarea'
      rows={2}
      maxLength={1000}
      placeholder='e.g. Arrives in about 2 weeks'
      value={note}
      onChange={setNote}
     />
     <Field
      id='quoteValidDays'
      label='Price holds for (days)'
      type='number'
      min='1'
      max='60'
      value={validDays}
      onChange={setValidDays}
      style={{ maxWidth: "7rem" }}
     />
     <p className='mb-2'>
      Buyer pays: <strong>{total != null ? formatPrice(total, currency) : "-"}</strong> (no tax is added)
     </p>
     <Button type='submit' disabled={quoting}>
      Send price
     </Button>
    </Form>
    <hr />
    {declineError && <Message variant='danger'>{errorMessage(declineError)}</Message>}
    <Form onSubmit={submitDecline}>
     <Field
      id='declineReason'
      label="Can't get it? Tell the buyer why"
      maxLength={500}
      required
      value={reason}
      onChange={setReason}
     />
     <Button type='submit' variant='outline-danger' disabled={declining}>
      Decline
     </Button>
    </Form>
   </Card.Body>
  </Card>
 );
};

// Buyer: accept the price as an order.
const AcceptPanel = ({ request }) => {
 const navigate = useNavigate();
 const cart = useSelector((state) => state.cart);
 const { paymentMethods } = useStore();
 const available = Object.keys(METHOD_KEYS).filter((m) => paymentMethods[METHOD_KEYS[m]]);
 const [chosen, setChosen] = useState(cart.paymentMethod);
 const paymentMethod = available.includes(chosen) ? chosen : available[0];
 const saved = cart.shippingAddress ?? {};
 const [address, setAddress] = useState(saved.address ?? "");
 const [city, setCity] = useState(saved.city ?? "");
 const [postalCode, setPostalCode] = useState(saved.postalCode ?? "");
 const [country, setCountry] = useState(saved.country ?? "Kenya");
 const [orderRequest, { isLoading, error }] = useOrderRequestMutation();

 const submitHandler = async (e) => {
  e.preventDefault();
  try {
   const order = await orderRequest({
    id: request._id,
    paymentMethod,
    shippingAddress: { address, city, postalCode, country },
   }).unwrap();
   navigate(`/order/${order._id}`);
  } catch {
   // shown below
  }
 };

 return (
  <Card className='mt-3'>
   <Card.Body>
    <h2>Accept and order</h2>
    {error && <Message variant='danger'>{errorMessage(error)}</Message>}
    <Form onSubmit={submitHandler}>
     <Field id='address' label='Address' required value={address} onChange={setAddress} />
     <Row>
      <Col sm={4}>
       <Field id='city' label='Town' required value={city} onChange={setCity} />
      </Col>
      <Col sm={4}>
       <Field id='postalCode' label='Postal code' required value={postalCode} onChange={setPostalCode} />
      </Col>
      <Col sm={4}>
       <Field id='country' label='Country' required value={country} onChange={setCountry} />
      </Col>
     </Row>
     <Form.Label as='legend' className='fs-6 mt-2'>
      Pay with
     </Form.Label>
     {available.map((method) => (
      <Form.Check
       key={method}
       type='radio'
       label={PAYMENT_LABELS[method]}
       id={`request-pay-${method}`}
       name='paymentMethod'
       value={method}
       checked={paymentMethod === method}
       onChange={(e) => setChosen(e.target.value)}
      />
     ))}
     <Button type='submit' className='mt-3' disabled={isLoading || !paymentMethod}>
      Accept and place order
     </Button>
    </Form>
   </Card.Body>
  </Card>
 );
};

const RequestDetailsScreen = () => {
 const { id } = useParams();
 const { data: user } = useGetSessionQuery();
 // An admin sees Millie's draft arrive without reloading.
 const { data: request, isLoading, error } = useGetRequestQuery(id, {
  pollingInterval: user?.isAdmin ? 15_000 : 0,
  refetchOnFocus: true,
 });
 const { displayCurrency } = useStore();
 const [cancel, { isLoading: cancelling, error: cancelError }] = useCancelRequestMutation();

 if (isLoading) return <Loader />;
 if (error) return <Message variant='danger'>{errorMessage(error)}</Message>;

 const owner = (request.user?._id ?? request.user) === user?._id;
 const q = request.quote;
 const canAccept = owner && request.status === "quoted" && !request.expired;

 return (
  <>
   <Meta title='Request' />
   <Link className='btn btn-light my-3' to={user?.isAdmin && !owner ? "/admin/requests" : "/request"}>
    Go Back
   </Link>
   <Row>
    <Col md={7}>
     <h1 className='mb-1'>Request from {siteOf(request.url)}</h1>
     <p className='fs-6 mb-3'>
      <RequestStatus request={request} />
     </p>
     <ListGroup variant='flush'>
      <ListGroup.Item>
       <strong>Link: </strong>
       <a href={request.url} target='_blank' rel='noopener noreferrer nofollow' className='text-break'>
        {request.url}
       </a>
      </ListGroup.Item>
      {request.details && (
       <ListGroup.Item>
        <strong>Details: </strong>
        <span style={{ whiteSpace: "pre-wrap" }}>{request.details}</span>
       </ListGroup.Item>
      )}
      {request.screenshots?.length > 0 && (
       <ListGroup.Item>
        <strong>Screenshots of the choices:</strong>
        <div className='shot-previews mt-2' data-testid='request-screenshots'>
         {request.screenshots.map((shot, i) => (
          <a key={shot.url} href={shot.url} target='_blank' rel='noopener noreferrer' className='shot-preview'>
           <img src={shot.url} alt={`Screenshot ${i + 1} of the buyer's choices`} loading='lazy' />
          </a>
         ))}
        </div>
       </ListGroup.Item>
      )}
      <ListGroup.Item>
       <strong>Quantity: </strong>
       {request.qty}
      </ListGroup.Item>
      {user?.isAdmin && request.user?.name && (
       <ListGroup.Item>
        <strong>Buyer: </strong>
        {request.user.name} ({request.user.email})
       </ListGroup.Item>
      )}
      <ListGroup.Item>
       <strong>Asked on: </strong>
       {request.createdAt.substring(0, 10)}
      </ListGroup.Item>
     </ListGroup>

     {request.status === "requested" && owner && (
      <Message>We're checking the price and delivery. You'll see it here.</Message>
     )}
     {request.status === "declined" && (
      <Message variant='danger'>Sorry, we can't get this one: {request.declineReason}</Message>
     )}
     {request.status === "accepted" && request.order && (
      <Message variant='success'>
       Ordered. <Link to={`/order/${request.order}`}>See the order</Link>
      </Message>
     )}
     {request.status === "cancelled" && <Message>This request was cancelled.</Message>}
    </Col>

    <Col md={5}>
     {q?.total != null && (
      <Card data-testid='request-quote'>
       <ListGroup variant='flush'>
        <ListGroup.Item>
         <h2 className='mb-0'>Our price</h2>
        </ListGroup.Item>
        <ListGroup.Item>
         <Row>
          <Col>
           {request.qty} × item, delivered to Kenya
          </Col>
          <Col className='text-end'>{formatPrice(q.itemPrice * request.qty, q.currency)}</Col>
         </Row>
        </ListGroup.Item>
        <ListGroup.Item>
         <Row>
          <Col>Delivery to you</Col>
          <Col className='text-end'>{formatPrice(q.shipping, q.currency)}</Col>
         </Row>
        </ListGroup.Item>
        <ListGroup.Item>
         <Row>
          <Col>
           <strong>Total</strong>
          </Col>
          <Col className='text-end'>
           <strong data-testid='request-total'>{formatPrice(q.total, q.currency)}</strong>
          </Col>
         </Row>
        </ListGroup.Item>
        {q.note && <ListGroup.Item style={{ whiteSpace: "pre-wrap" }}>{q.note}</ListGroup.Item>}
        {OPEN.includes(request.status) && (
         <ListGroup.Item className={request.expired ? "text-danger" : "text-muted"}>
          {request.expired
           ? "This price has expired. Ask us again for a new one."
           : `Price holds until ${q.validUntil.substring(0, 10)}`}
         </ListGroup.Item>
        )}
       </ListGroup>
      </Card>
     )}

     {canAccept && <AcceptPanel request={request} />}

     {owner && OPEN.includes(request.status) && (
      <>
       {cancelError && <Message variant='danger'>{errorMessage(cancelError)}</Message>}
       <Button
        variant='outline-secondary'
        className='mt-3'
        disabled={cancelling}
        onClick={() => cancel(request._id)}
       >
        I don't want it any more
       </Button>
      </>
     )}

     {user?.isAdmin && request.status === "requested" && <ScoutPanel request={request} />}
     {user?.isAdmin && OPEN.includes(request.status) && (
      <AdminPanel
       key={request.draft?.draftedAt ?? "none"}
       request={request}
       currency={displayCurrency || q?.currency || ""}
      />
     )}
    </Col>
   </Row>
  </>
 );
};

export default RequestDetailsScreen;
