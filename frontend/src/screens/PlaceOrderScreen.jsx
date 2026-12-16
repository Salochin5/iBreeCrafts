import { useState } from "react";
import { Link, Navigate } from "react-router";
import { Button, Row, Col, ListGroup, Card } from "react-bootstrap";
import { useDispatch, useSelector } from "react-redux";
import Message from "../components/Message";
import Loader from "../components/Loader";
import CheckoutSteps from "../components/CheckoutSteps";
import Meta from "../components/Meta";
import { ChargeRow, DetailsBlock, MpesaRow, OrderLines, SummaryRow } from "../components/OrderSummary";
import { clearCartItems, selectOrderLines } from "../slices/cartSlice";
import { useCreateOrderMutation, useGetQuoteQuery } from "../slices/ordersApi";
import { errorMessage, paymentLabel } from "../utils/format";

const PlaceOrderScreen = () => {
 const dispatch = useDispatch();
 // Set once the order exists; checked before the empty-cart redirect below.
 const [placedId, setPlacedId] = useState(null);
 const cart = useSelector((state) => state.cart);
 const lines = useSelector(selectOrderLines);

 // Every figure on this page is the server's quote, from the same code that
 // will price the order, including what PayPal will charge.
 const {
  data: quote,
  isLoading: quoting,
  error: quoteError,
 } = useGetQuoteQuery(
  { orderItems: lines, deliveryZone: cart.shippingAddress?.zone },
  { skip: lines.length === 0 }
 );
 const [createOrder, { isLoading: placing, error }] = useCreateOrderMutation();

 if (placedId) return <Navigate to={`/order/${placedId}`} replace />;
 if (lines.length === 0) return <Navigate to='/cart' replace />;
 if (quoting) return <Loader />;
 if (quote) {
  const hasDetails = quote.requiresShipping
   ? cart.shippingAddress?.address
   : cart.contactDetails?.whatsapp;
  if (!hasDetails || quote.deliveryPending) return <Navigate to='/shipping' replace />;
 }
 if (!cart.paymentMethod) return <Navigate to='/payment' replace />;

 const placeOrderHandler = async () => {
  try {
   const order = await createOrder({
    orderItems: lines,
    paymentMethod: cart.paymentMethod,
    ...(quote.requiresShipping
     ? { shippingAddress: cart.shippingAddress, deliveryZone: cart.shippingAddress.zone }
     : { contact: cart.contactDetails }),
   }).unwrap();
   setPlacedId(order._id);
   dispatch(clearCartItems());
  } catch {
   // shown below
  }
 };

 return (
  <>
   <Meta title='Place Order' />
   <CheckoutSteps step1 step2 step3 step4 />
   <Row>
    <Col md={8}>
     <ListGroup variant='flush'>
      {quote && (
       <ListGroup.Item>
        <DetailsBlock
         requiresShipping={quote.requiresShipping}
         shippingAddress={cart.shippingAddress}
         contact={cart.contactDetails}
         deliveryZone={quote.deliveryZone}
        />
       </ListGroup.Item>
      )}

      <ListGroup.Item>
       <h2>Payment method</h2>
       <strong>Method: </strong>
       {paymentLabel(cart.paymentMethod)}
      </ListGroup.Item>

      <ListGroup.Item>
       <h2>Order items</h2>
       {quote ? <OrderLines lines={quote.orderItems} currency={quote.currency} /> : null}
      </ListGroup.Item>
     </ListGroup>
    </Col>
    <Col md={4}>
     <Card>
      <ListGroup variant='flush'>
       <ListGroup.Item>
        <h2>Order summary</h2>
       </ListGroup.Item>
       {quote && (
        <>
         <SummaryRow label='Items' value={quote.itemsPrice} currency={quote.currency} testId='items-price' />
         {quote.requiresShipping && (
          <SummaryRow label='Shipping' value={quote.shippingPrice} currency={quote.currency} testId='shipping-price' />
         )}
         <SummaryRow label='Tax' value={quote.taxPrice} currency={quote.currency} testId='tax-price' />
         <SummaryRow label='Total' value={quote.totalPrice} currency={quote.currency} testId='total-price' />
         {cart.paymentMethod === "PayPal" && (
          <ChargeRow {...quote.charge} displayCurrency={quote.currency} />
         )}
         {cart.paymentMethod === "M-Pesa" && quote.mpesa && quote.mpesa.amount !== quote.totalPrice && (
          <MpesaRow {...quote.mpesa} />
         )}
        </>
       )}
       {(quoteError || error) && (
        <ListGroup.Item>
         <Message variant='danger'>{errorMessage(error || quoteError)}</Message>
         {cart.shippingAddress?.zone && <Link to='/shipping'>Change delivery area</Link>}
        </ListGroup.Item>
       )}
       <ListGroup.Item>
        <Button
         type='button'
         className='btn-block my-2'
         disabled={!quote || Boolean(quoteError) || placing}
         onClick={placeOrderHandler}
        >
         Place Order
        </Button>
        <p className='form-note mb-0'>
         By placing your order you agree to our <Link to='/info/terms'>Terms of sale</Link> and{" "}
         <Link to='/info/returns'>Returns and refunds</Link>.
        </p>
       </ListGroup.Item>
      </ListGroup>
     </Card>
    </Col>
   </Row>
  </>
 );
};

export default PlaceOrderScreen;
