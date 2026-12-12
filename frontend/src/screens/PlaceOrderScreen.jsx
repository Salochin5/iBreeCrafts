import { Navigate, useNavigate } from "react-router";
import { Button, Row, Col, ListGroup, Card } from "react-bootstrap";
import { useDispatch, useSelector } from "react-redux";
import Message from "../components/Message";
import Loader from "../components/Loader";
import CheckoutSteps from "../components/CheckoutSteps";
import Meta from "../components/Meta";
import { OrderLines, SummaryRow } from "../components/OrderSummary";
import { clearCartItems, selectOrderLines } from "../slices/cartSlice";
import { useCreateOrderMutation, useGetQuoteQuery } from "../slices/ordersApi";
import { errorMessage } from "../utils/format";

const PlaceOrderScreen = () => {
 const dispatch = useDispatch();
 const navigate = useNavigate();
 const cart = useSelector((state) => state.cart);
 const lines = useSelector(selectOrderLines);

 // Every figure on this page is the server's quote, from the same code that
 // will price the order.
 const {
  data: quote,
  isLoading: quoting,
  error: quoteError,
 } = useGetQuoteQuery(lines, { skip: lines.length === 0 });
 const [createOrder, { isLoading: placing, error }] = useCreateOrderMutation();

 if (!cart.shippingAddress?.address) return <Navigate to='/shipping' replace />;
 if (!cart.paymentMethod) return <Navigate to='/payment' replace />;

 const placeOrderHandler = async () => {
  try {
   const order = await createOrder({
    orderItems: lines,
    shippingAddress: cart.shippingAddress,
    paymentMethod: cart.paymentMethod,
   }).unwrap();
   dispatch(clearCartItems());
   navigate(`/order/${order._id}`);
  } catch {
   // shown below
  }
 };

 const { address, city, postalCode, country } = cart.shippingAddress;

 return (
  <>
   <Meta title='Place Order | iBreeCrafts' />
   <CheckoutSteps step1 step2 step3 step4 />
   <Row>
    <Col md={8}>
     <ListGroup variant='flush'>
      <ListGroup.Item>
       <h2>SHIPPING</h2>
       <p>
        <strong>ADDRESS : </strong>
        {address}, {city}, {postalCode}, {country}
       </p>
      </ListGroup.Item>

      <ListGroup.Item>
       <h2>PAYMENT METHOD</h2>
       <strong>METHOD : </strong>
       {cart.paymentMethod}
      </ListGroup.Item>

      <ListGroup.Item>
       <h2>ORDER ITEMS</h2>
       {lines.length === 0 ? (
        <Message>Your cart is empty</Message>
       ) : quoting ? (
        <Loader />
       ) : quote ? (
        <OrderLines lines={quote.orderItems} />
       ) : null}
      </ListGroup.Item>
     </ListGroup>
    </Col>
    <Col md={4}>
     <Card>
      <ListGroup variant='flush'>
       <ListGroup.Item>
        <h2>ORDER SUMMARY</h2>
       </ListGroup.Item>
       {quote && (
        <>
         <SummaryRow label='ITEMS' value={quote.itemsPrice} testId='items-price' />
         <SummaryRow label='SHIPPING' value={quote.shippingPrice} testId='shipping-price' />
         <SummaryRow label='TAX' value={quote.taxPrice} testId='tax-price' />
         <SummaryRow label='TOTAL' value={quote.totalPrice} testId='total-price' />
        </>
       )}
       {(quoteError || error) && (
        <ListGroup.Item>
         <Message variant='danger'>{errorMessage(error || quoteError)}</Message>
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
       </ListGroup.Item>
      </ListGroup>
     </Card>
    </Col>
   </Row>
  </>
 );
};

export default PlaceOrderScreen;
