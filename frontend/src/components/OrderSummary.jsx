import { Link } from "react-router";
import { Row, Col, ListGroup, Image } from "react-bootstrap";
import { formatPrice } from "../utils/format";
import { daysText } from "../utils/tracking";

// Amounts here are always the server's (quote or stored order): display only.
export const SummaryRow = ({ label, value, currency, testId }) => (
 <ListGroup.Item>
  <Row>
   <Col>{label}</Col>
   <Col data-testid={testId}>{formatPrice(value, currency)}</Col>
  </Row>
 </ListGroup.Item>
);

// The PayPal charge, when it is in another currency than the prices.
export const ChargeRow = ({ currency, amount, rate, displayCurrency }) =>
 currency && currency !== displayCurrency ? (
  <ListGroup.Item className='small text-muted'>
   PayPal charges{" "}
   <strong data-testid='charge-total'>{formatPrice(amount, currency)}</strong>
   <br />
   (1 {currency} = {rate} {displayCurrency})
  </ListGroup.Item>
 ) : null;

// What M-Pesa will ask for: the total in whole shillings, rounded up.
export const MpesaRow = ({ amount, currency }) =>
 amount != null ? (
  <ListGroup.Item className='small text-muted'>
   M-Pesa charges <strong data-testid='mpesa-total'>{formatPrice(amount, currency)}</strong>
  </ListGroup.Item>
 ) : null;

export const OrderLines = ({ lines, currency, renderExtra }) => (
 <ListGroup variant='flush'>
  {lines.map((item) => (
   <ListGroup.Item key={item._id ?? item.product}>
    <Row>
     <Col md={1}>
      <Image src={item.image} alt={item.name} fluid rounded />
     </Col>
     <Col>
      <Link to={item.request ? `/request/${item.request}` : `/product/${item.product}`}>{item.name}</Link>
     </Col>
     <Col md={4}>
      {item.qty} X {formatPrice(item.price, currency)} = {formatPrice(item.lineTotal, currency)}
      {renderExtra?.(item)}
     </Col>
    </Row>
   </ListGroup.Item>
  ))}
 </ListGroup>
);

// Where the order goes: an address if anything ships, else contact details.
export const DetailsBlock = ({ requiresShipping, shippingAddress, contact, deliveryZone }) =>
 requiresShipping ? (
  <>
   <h2>SHIPPING</h2>
   <p>
    <strong>ADDRESS : </strong>
    {shippingAddress?.address}, {shippingAddress?.city}, {shippingAddress?.postalCode},{" "}
    {shippingAddress?.country}
   </p>
   {deliveryZone && (
    <p data-testid='delivery-area'>
     <strong>DELIVERY AREA : </strong>
     {deliveryZone.name} ({daysText(deliveryZone)})
    </p>
   )}
  </>
 ) : (
  <>
   <h2>YOUR DETAILS</h2>
   <p className='mb-1'>
    <strong>NAME : </strong> {contact?.name}
   </p>
   <p className='mb-1'>
    <strong>EMAIL : </strong> {contact?.email}
   </p>
   <p>
    <strong>WHATSAPP : </strong> {contact?.whatsapp}
   </p>
  </>
 );
