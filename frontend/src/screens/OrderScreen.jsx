import { useState } from "react";
import { useParams } from "react-router";
import { PayPalScriptProvider, PayPalButtons } from "@paypal/react-paypal-js";
import { Row, Col, ListGroup, Card, Button } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { OrderLines, SummaryRow } from "../components/OrderSummary";
import { useGetSessionQuery } from "../slices/usersApi";
import {
 useGetOrderDetailsQuery,
 useGetPayPalConfigQuery,
 useCreatePayPalOrderMutation,
 useCapturePayPalOrderMutation,
 useDeliverOrderMutation,
} from "../slices/ordersApi";
import { errorMessage } from "../utils/format";

// The server creates the PayPal order from the stored total and captures it
// after re-checking stock. The browser never sends an amount.
const PayPalCheckout = ({ orderId, onError }) => {
 const { data: config, isLoading, error } = useGetPayPalConfigQuery();
 const [createPayPalOrder] = useCreatePayPalOrderMutation();
 const [capturePayPalOrder, { isLoading: capturing }] = useCapturePayPalOrderMutation();

 if (isLoading) return <Loader />;
 if (error || !config?.clientId) {
  return <Message variant='danger'>PayPal is not available right now.</Message>;
 }

 return (
  <PayPalScriptProvider
   options={{ clientId: config.clientId, currency: config.currency, intent: "capture" }}
  >
   {capturing && <Loader />}
   <PayPalButtons
    style={{ layout: "vertical" }}
    createOrder={async () => {
     onError(null);
     try {
      const { id } = await createPayPalOrder(orderId).unwrap();
      return id;
     } catch (err) {
      onError(errorMessage(err));
      throw err;
     }
    }}
    onApprove={async (data, actions) => {
     try {
      await capturePayPalOrder({ orderId, paypalOrderId: data.orderID }).unwrap();
     } catch (err) {
      // A declined card: let the buyer pick another way to pay.
      if (err?.data?.issue === "INSTRUMENT_DECLINED") return actions.restart();
      onError(errorMessage(err));
     }
    }}
    onError={() => onError((msg) => msg ?? "PayPal could not complete the payment.")}
   />
  </PayPalScriptProvider>
 );
};

const OrderScreen = () => {
 const { id: orderId } = useParams();
 const [payError, setPayError] = useState(null);

 const { data: order, isLoading, error } = useGetOrderDetailsQuery(orderId);
 const { data: userInfo } = useGetSessionQuery();
 const [deliverOrder, { isLoading: loadingDeliver, error: deliverError }] =
  useDeliverOrderMutation();

 if (isLoading) return <Loader />;
 if (error) return <Message variant='danger'>{errorMessage(error)}</Message>;

 const isOwner = userInfo && order.user && userInfo._id === order.user._id;
 const { address, city, postalCode, country } = order.shippingAddress;

 return (
  <>
   <Meta title={`Order ${order._id} | iBreeCrafts`} />
   <h1 className='text-break'>ORDER : {order._id}</h1>
   <Row>
    <Col md={8}>
     <ListGroup variant='flush'>
      <ListGroup.Item>
       <h2>SHIPPING</h2>
       <p>
        <strong>NAME : </strong> {order.user?.name}
       </p>
       <p>
        <strong>EMAIL : </strong>{" "}
        <a href={`mailto:${order.user?.email}`}>{order.user?.email}</a>
       </p>
       <p>
        <strong>ADDRESS : </strong>
        {address}, {city}, {postalCode}, {country}
       </p>
       {order.isDelivered ? (
        <Message variant='success'>Delivered on : {order.deliveredAt}</Message>
       ) : (
        <Message variant='danger'>Not Delivered</Message>
       )}
      </ListGroup.Item>

      <ListGroup.Item>
       <h2>PAYMENT METHOD</h2>
       <p>
        <strong>METHOD : </strong>
        {order.paymentMethod}
       </p>
       {order.isPaid ? (
        <Message variant='success'>Paid on : {order.paidAt}</Message>
       ) : (
        <Message variant='danger'>Not Paid</Message>
       )}
      </ListGroup.Item>

      <ListGroup.Item>
       <h2>ORDER ITEMS</h2>
       {order.orderItems.length === 0 ? (
        <Message>Order is empty</Message>
       ) : (
        <OrderLines lines={order.orderItems} />
       )}
      </ListGroup.Item>
     </ListGroup>
    </Col>
    <Col md={4}>
     <Card>
      <ListGroup variant='flush'>
       <ListGroup.Item>
        <h2>ORDER SUMMARY</h2>
       </ListGroup.Item>
       <SummaryRow label='ITEMS' value={order.itemsPrice} testId='items-price' />
       <SummaryRow label='SHIPPING' value={order.shippingPrice} testId='shipping-price' />
       <SummaryRow label='TAX' value={order.taxPrice} testId='tax-price' />
       <SummaryRow label='TOTAL' value={order.totalPrice} testId='total-price' />
       {!order.isPaid && isOwner && (
        <ListGroup.Item data-testid='paypal-checkout'>
         {payError && <Message variant='danger'>{payError}</Message>}
         <PayPalCheckout orderId={order._id} onError={setPayError} />
        </ListGroup.Item>
       )}
       {loadingDeliver && <Loader />}
       {deliverError && (
        <ListGroup.Item>
         <Message variant='danger'>{errorMessage(deliverError)}</Message>
        </ListGroup.Item>
       )}
       {userInfo?.isAdmin && order.isPaid && !order.isDelivered && (
        <ListGroup.Item>
         <Button
          type='button'
          className='btn btn-block my-2'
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
