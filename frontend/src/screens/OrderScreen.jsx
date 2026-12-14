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
 useCreateDownloadLinkMutation,
 useDeliverOrderMutation,
} from "../slices/ordersApi";
import useStore from "../hooks/useStore";
import { errorMessage, paymentLabel, whatsappLink } from "../utils/format";

// The PayPal SDK wrapper loads only when an unpaid PayPal order is shown.
const PayPalCheckout = lazy(() => import("../components/PayPalCheckout"));

// "WhatsApp or bank transfer": what the buyer does next.
const ManualInstructions = ({ order }) => {
 const { manualPaymentInstructions, contact, storeName } = useStore();
 const link = whatsappLink(
  contact.whatsapp,
  `Hello ${storeName}, I'd like to pay for order ${order._id}.`
 );
 return (
  <div data-testid='manual-instructions'>
   <h3 className='h5 pt-0'>How to pay</h3>
   <p style={{ whiteSpace: "pre-line" }}>{manualPaymentInstructions}</p>
   <p className='small'>
    Your order number: <strong>{order._id}</strong>
   </p>
   {link && (
    <Button as='a' href={link} target='_blank' rel='noopener noreferrer' variant='success' className='w-100'>
     <i className='fab fa-whatsapp'></i> Message us on WhatsApp
    </Button>
   )}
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
       ) : (
        <Message variant='danger'>Not Paid</Message>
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
         <ManualInstructions order={order} />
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
