import { lazy, Suspense, useState } from "react";
import { useParams } from "react-router";
import { Row, Col, ListGroup, Card, Button, Form } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { ChargeRow, DetailsBlock, MpesaRow, OrderLines, SummaryRow } from "../components/OrderSummary";
import MpesaCheckout from "../components/MpesaCheckout";
import { OrderTracking, StatusForm } from "../components/OrderTracking";
import { useGetSessionQuery } from "../slices/usersApi";
import {
 useGetOrderDetailsQuery,
 useMarkOrderPaidMutation,
 useChangePaymentMethodMutation,
 useReportPaymentSentMutation,
 useCreateDownloadLinkMutation,
 useDeliverOrderMutation,
} from "../slices/ordersApi";
import useStore from "../hooks/useStore";
import { errorMessage, formatPrice, METHOD_KEYS, paymentLabel, whatsappLink } from "../utils/format";

// The PayPal SDK wrapper loads only when an unpaid PayPal order is shown.
const PayPalCheckout = lazy(() => import("../components/PayPalCheckout"));

// A button that copies a short text, e.g. the order number.
const CopyButton = ({ text, label }) => {
 const [copied, setCopied] = useState(false);
 return (
  <Button
   size='sm'
   variant='outline-secondary'
   aria-label={label}
   onClick={async () => {
    try {
     await navigator.clipboard.writeText(text);
    } catch {
     // Older browsers: select the text so a long press copies it.
     window.prompt("Copy your order number", text);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
   }}
  >
   <i className={`fas ${copied ? "fa-check" : "fa-copy"}`}></i> {copied ? "Copied" : "Copy"}
  </Button>
 );
};

// "WhatsApp or bank transfer": what the buyer does next, step by step.
const ManualInstructions = ({ order, currency }) => {
 const { manualPaymentInstructions, contact, storeName } = useStore();
 const [note, setNote] = useState("");
 const [reportSent, { isLoading, error }] = useReportPaymentSentMutation();
 const total = formatPrice(order.totalPrice, currency);
 const message =
  `Hello ${storeName}, I'd like to pay for order ${order._id} (${total}).` +
  (order.orderItems.length ? ` Items: ${order.orderItems.map((i) => `${i.qty} × ${i.name}`).join(", ")}.` : "");
 const link = whatsappLink(contact.whatsapp, message);
 const mail = contact.email
  ? `mailto:${contact.email}?subject=${encodeURIComponent(`Payment for order ${order._id}`)}&body=${encodeURIComponent(message)}`
  : "";
 return (
  <div data-testid='manual-instructions'>
   <h3 className='h5 pt-0'>How to pay</h3>
   <ol className='ps-3 mb-0 pay-steps'>
    <li className='mb-3'>
     <div className='small'>Your order number</div>
     <div className='d-flex align-items-center gap-2 flex-wrap'>
      <strong className='text-break' data-testid='order-number'>
       {order._id}
      </strong>
      <CopyButton text={order._id} label='Copy order number' />
     </div>
    </li>
    <li className='mb-3'>
     Pay <strong>{total}</strong>
     {manualPaymentInstructions ? (
      <p className='small mb-0 mt-1' style={{ whiteSpace: "pre-line" }}>
       {manualPaymentInstructions}
      </p>
     ) : (
      <span className='small'> as {storeName} tells you on WhatsApp.</span>
     )}
    </li>
    <li className='mb-3'>
     Send us the order number{manualPaymentInstructions ? " and your payment proof" : ""}.
     {link ? (
      <Button as='a' href={link} target='_blank' rel='noopener noreferrer' variant='success' className='w-100 mt-2'>
       <i className='fab fa-whatsapp'></i> Open WhatsApp
      </Button>
     ) : mail ? (
      <Button as='a' href={mail} variant='success' className='w-100 mt-2'>
       <i className='fas fa-envelope'></i> Email us
      </Button>
     ) : null}
    </li>
    <li>
     {order.paymentReportedAt ? (
      <Message variant='info'>Thanks. We're checking your payment and will confirm it here.</Message>
     ) : (
      <Form
       onSubmit={(e) => {
        e.preventDefault();
        reportSent({ orderId: order._id, note });
       }}
      >
       {error && <Message variant='danger'>{errorMessage(error)}</Message>}
       <Form.Group controlId='paymentSentNote'>
        <Form.Label className='small'>Paid already? Add the reference (optional)</Form.Label>
        <Form.Control
         size='sm'
         maxLength={300}
         placeholder='e.g. M-Pesa code QX12AB34'
         value={note}
         onChange={(e) => setNote(e.target.value)}
        />
       </Form.Group>
       <Button type='submit' variant='primary' className='w-100 mt-2' disabled={isLoading}>
        I've sent the payment
       </Button>
      </Form>
     )}
    </li>
   </ol>
  </div>
 );
};

// Pay another way: any other method the shop takes right now.
const ChangePayment = ({ order }) => {
 const { paymentMethods } = useStore();
 const [open, setOpen] = useState(false);
 const [change, { isLoading, error }] = useChangePaymentMethodMutation();
 const others = Object.keys(METHOD_KEYS).filter(
  (m) => m !== order.paymentMethod && paymentMethods?.[METHOD_KEYS[m]]
 );
 if (others.length === 0) return null;
 if (!open)
  return (
   <Button variant='outline-secondary' size='sm' onClick={() => setOpen(true)}>
    Change payment method
   </Button>
  );
 return (
  <div data-testid='change-payment'>
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   <div className='d-flex gap-2 flex-wrap'>
    {others.map((m) => (
     <Button
      key={m}
      variant='outline-primary'
      size='sm'
      disabled={isLoading}
      onClick={async () => {
       try {
        await change({ orderId: order._id, paymentMethod: m }).unwrap();
        setOpen(false);
       } catch {
        // shown above
       }
      }}
     >
      Pay with {paymentLabel(m)}
     </Button>
    ))}
    <Button variant='link' size='sm' onClick={() => setOpen(false)}>
     Keep {paymentLabel(order.paymentMethod)}
    </Button>
   </div>
  </div>
 );
};

const MarkPaidForm = ({ orderId }) => {
 const [note, setNote] = useState("");
 const [markPaid, { isLoading, error }] = useMarkOrderPaidMutation();
 return (
  <Form
   onSubmit={(e) => {
    e.preventDefault();
    markPaid({ orderId, note });
   }}
  >
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   <Form.Group controlId='paidNote'>
    <Form.Label>Payment note (admin)</Form.Label>
    <Form.Control
     as='textarea'
     rows={2}
     required
     maxLength={500}
     placeholder='e.g. Bank transfer ref 12345, received 14 Dec'
     value={note}
     onChange={(e) => setNote(e.target.value)}
    />
   </Form.Group>
   <Button type='submit' className='w-100 my-2' disabled={isLoading || !note.trim()}>
    Mark As Paid
   </Button>
  </Form>
 );
};

const DownloadButton = ({ orderId, itemId, name }) => {
 const [createLink, { isLoading, error }] = useCreateDownloadLinkMutation();
 return (
  <div className='mt-2'>
   <Button
    size='sm'
    variant='success'
    disabled={isLoading}
    aria-label={`Download ${name}`}
    onClick={async () => {
     try {
      const { url } = await createLink({ orderId, itemId }).unwrap();
      window.location.assign(url); // a short-lived link; sent as an attachment
     } catch {
      // shown below
     }
    }}
   >
    <i className='fas fa-download'></i> Download
   </Button>
   {error && <div className='text-danger small'>{errorMessage(error)}</div>}
  </div>
 );
};

const OrderScreen = () => {
 const { id: orderId } = useParams();
 const [payError, setPayError] = useState(null);

 const { data: order, isLoading, error } = useGetOrderDetailsQuery(orderId);
 const { data: userInfo } = useGetSessionQuery();
 const { displayCurrency } = useStore();
 const [deliverOrder, { isLoading: loadingDeliver, error: deliverError }] =
  useDeliverOrderMutation();

 if (isLoading) return <Loader />;
 if (error) return <Message variant='danger'>{errorMessage(error)}</Message>;

 const isOwner = userInfo && order.user && userInfo._id === order.user._id;
 const currency = order.currency ?? displayCurrency;
 const ships = order.requiresShipping !== false;
 const isManual = order.paymentMethod === "Manual";
 const isPayPal = order.paymentMethod === "PayPal";
 const isMpesa = order.paymentMethod === "M-Pesa";
 const mpesaAmount = Math.ceil(Math.round(order.totalPrice * 100) / 100);

 return (
  <>
   <Meta title={`Order ${order._id}`} />
   <h1 className='order-title text-break'>
    Order <span>{order._id}</span>
   </h1>
   <Row>
    <Col md={8}>
     <ListGroup variant='flush'>
      <ListGroup.Item>
       <DetailsBlock
        requiresShipping={ships}
        shippingAddress={order.shippingAddress}
        contact={order.contact ?? { name: order.user?.name, email: order.user?.email }}
        deliveryZone={order.deliveryZone}
       />
       {ships && <OrderTracking order={order} />}
      </ListGroup.Item>

      <ListGroup.Item>
       <h2>Payment method</h2>
       <p>
        <strong>Method: </strong>
        {paymentLabel(order.paymentMethod)}
       </p>
       {order.isPaid ? (
        <Message variant='success'>Paid on {new Date(order.paidAt).toLocaleString()}</Message>
       ) : isManual && order.paymentReportedAt ? (
        <Message variant='info'>Payment sent: waiting for the shop to confirm</Message>
       ) : isManual ? (
        <Message variant='warning'>Waiting for your payment</Message>
       ) : (
        <Message variant='danger'>Not Paid</Message>
       )}
       {!order.isPaid && isOwner && <ChangePayment order={order} />}
       {!order.isPaid && userInfo?.isAdmin && order.paymentReportedAt && (
        <p className='small mt-2'>
         <strong>Buyer says paid:</strong> {new Date(order.paymentReportedAt).toLocaleString()}
         {order.paymentReportNote ? ` (${order.paymentReportNote})` : ""}
        </p>
       )}
       {order.isPaid && order.paymentResult?.receipt && (
        <p className='small'>
         <strong>M-Pesa receipt:</strong> {order.paymentResult.receipt}
        </p>
       )}
       {order.isPaid && userInfo?.isAdmin && order.paymentResult?.note && (
        <p className='small'>
         <strong>Payment note:</strong> {order.paymentResult.note}
        </p>
       )}
      </ListGroup.Item>

      {order.afterPayment?.serviceNotes?.length > 0 && (
       <ListGroup.Item data-testid='service-notes'>
        <h2>What happens next</h2>
        {order.afterPayment.serviceNotes.map((s) => (
         <Message key={s.name} variant='info'>
          <strong>{s.name}:</strong> {s.note}
         </Message>
        ))}
       </ListGroup.Item>
      )}

      <ListGroup.Item>
       <h2>Order items</h2>
       {order.orderItems.length === 0 ? (
        <Message>Order is empty</Message>
       ) : (
        <OrderLines
         lines={order.orderItems}
         currency={currency}
         renderExtra={(item) =>
          item.type === "digital" ? (
           order.isPaid && isOwner ? (
            <DownloadButton orderId={order._id} itemId={item._id} name={item.name} />
           ) : !order.isPaid ? (
            <div className='small text-muted mt-1'>Download available once paid</div>
           ) : null
          ) : null
         }
        />
       )}
      </ListGroup.Item>
     </ListGroup>
    </Col>
    <Col md={4}>
     <Card>
      <ListGroup variant='flush'>
       <ListGroup.Item>
        <h2>Order summary</h2>
       </ListGroup.Item>
       <SummaryRow label='Items' value={order.itemsPrice} currency={currency} testId='items-price' />
       {ships && (
        <SummaryRow label='Shipping' value={order.shippingPrice} currency={currency} testId='shipping-price' />
       )}
       <SummaryRow label='Tax' value={order.taxPrice} currency={currency} testId='tax-price' />
       <SummaryRow label='Total' value={order.totalPrice} currency={currency} testId='total-price' />
       {isMpesa && !order.isPaid && mpesaAmount !== order.totalPrice && (
        <MpesaRow amount={mpesaAmount} currency={currency} />
       )}
       {isPayPal && (
        <ChargeRow
         currency={order.chargeCurrency}
         amount={order.chargeTotal}
         rate={order.exchangeRate}
         displayCurrency={currency}
        />
       )}
       {!order.isPaid && isOwner && isMpesa && (
        <ListGroup.Item>
         <MpesaCheckout order={order} />
        </ListGroup.Item>
       )}
       {!order.isPaid && isOwner && isPayPal && (
        <ListGroup.Item data-testid='paypal-checkout'>
         {payError && <Message variant='danger'>{payError}</Message>}
         <Suspense fallback={<Loader />}>
          <PayPalCheckout
           orderId={order._id}
           currency={order.chargeCurrency ?? order.currency ?? "USD"}
           onError={setPayError}
          />
         </Suspense>
        </ListGroup.Item>
       )}
       {!order.isPaid && isManual && isOwner && (
        <ListGroup.Item>
         <ManualInstructions order={order} currency={currency} />
        </ListGroup.Item>
       )}
       {!order.isPaid && isManual && userInfo?.isAdmin && (
        <ListGroup.Item>
         <MarkPaidForm orderId={order._id} />
        </ListGroup.Item>
       )}
       {loadingDeliver && <Loader />}
       {deliverError && (
        <ListGroup.Item>
         <Message variant='danger'>{errorMessage(deliverError)}</Message>
        </ListGroup.Item>
       )}
       {userInfo?.isAdmin && ships && order.isPaid && !order.isDelivered && (
        <ListGroup.Item>
         <StatusForm key={order.status ?? "paid"} order={order} />
         <Button
          type='button'
          variant='outline-success'
          className='w-100 mt-2'
          onClick={() => deliverOrder(order._id)}
         >
          Mark As Delivered
         </Button>
        </ListGroup.Item>
       )}
      </ListGroup>
     </Card>
    </Col>
   </Row>
  </>
 );
};

export default OrderScreen;
