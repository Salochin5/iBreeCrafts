import { useEffect } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useDispatch, useSelector } from "react-redux";
import { Row, Col, ListGroup, Image, Form, Button, Card } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import {
 addToCart,
 removeFromCart,
 setCartQty,
 selectOrderLines,
} from "../slices/cartSlice";
import { useGetProductDetailsQuery } from "../slices/productsApi";
import { useGetQuoteQuery } from "../slices/ordersApi";
import { errorMessage, formatPrice } from "../utils/format";
import useMoney from "../hooks/useMoney";

// Physical: up to the stock. Services: up to 10. Downloads: one.
const maxQty = (item) => {
 const type = item.type ?? "physical";
 return type === "physical" ? item.countInStock : type === "service" ? 10 : 1;
};

const CartScreen = () => {
 const { id: productId } = useParams();
 const [searchParams] = useSearchParams();
 const qty = Number(searchParams.get("qty")) || 1;
 const navigate = useNavigate();
 const dispatch = useDispatch();

 const { cartItems } = useSelector((state) => state.cart);
 const { displayCurrency, view } = useMoney();
 const lines = useSelector(selectOrderLines);

 // /cart/:id?qty=n adds the product, then settles on /cart.
 const { data: product } = useGetProductDetailsQuery(productId, { skip: !productId });
 useEffect(() => {
  // After the redirect below productId is gone; a skipped query can still
  // hand back its last data, so check both.
  if (!productId || product?._id !== productId) return;
  dispatch(
   addToCart({
    product: product._id,
    name: product.name,
    image: product.image,
    price: product.price,
    type: product.type ?? "physical",
    countInStock: product.countInStock,
    qty: product.type === "digital" ? 1 : qty,
   })
  );
  navigate("/cart", { replace: true });
 }, [dispatch, navigate, product, productId, qty]);

 // The subtotal is the server's.
 const {
  data: quote,
  error: quoteError,
  isFetching: quoting,
 } = useGetQuoteQuery({ orderItems: lines }, { skip: lines.length === 0 });

 const checkoutHandler = () => {
  navigate("/login?redirect=shipping");
 };

 const itemCount = cartItems.reduce((n, item) => n + item.qty, 0);

 return (
  <Row>
   <Meta title='Shopping Cart' />
   <Col md={8}>
    <h1>Shopping Cart</h1>
    {cartItems.length === 0 ? (
     <Message>
      Your cart is empty <Link to='/'>Go Back</Link>
     </Message>
    ) : (
     <ListGroup variant='flush'>
      {cartItems.map((item) => (
       <ListGroup.Item key={item.product}>
        <Row>
         <Col md={2}>
          <Image src={item.image} alt={item.name} fluid rounded />
         </Col>
         <Col md={3}>
          <Link to={`/product/${item.product}`}>{item.name}</Link>
         </Col>
         <Col md={2}>{formatPrice(item.price, displayCurrency)}</Col>
         <Col md={2}>
          {maxQty(item) > 1 ? (
           <Form.Select
            aria-label={`Quantity of ${item.name}`}
            value={item.qty}
            onChange={(e) =>
             dispatch(setCartQty({ product: item.product, qty: Number(e.target.value) }))
            }
           >
            {[...Array(Math.max(maxQty(item), item.qty)).keys()].map((x) => (
             <option key={x + 1} value={x + 1}>
              {x + 1}
             </option>
            ))}
           </Form.Select>
          ) : (
           <span>Qty {item.qty}</span>
          )}
         </Col>
         <Col md={2}>
          <Button
           type='button'
           variant='light'
           className='my-2'
           aria-label={`Remove ${item.name}`}
           onClick={() => dispatch(removeFromCart(item.product))}
          >
           <i className='fas fa-trash'></i>
          </Button>
         </Col>
        </Row>
       </ListGroup.Item>
      ))}
     </ListGroup>
    )}
   </Col>
   <Col md={4}>
    <Card>
     <ListGroup variant='flush'>
      <ListGroup.Item>
       <h2>Subtotal ({itemCount}) items</h2>
       {cartItems.length === 0 ? (
        formatPrice(0, displayCurrency)
       ) : quoting && !quote ? (
        <Loader />
       ) : quoteError ? (
        <Message variant='danger'>{errorMessage(quoteError)}</Message>
       ) : (
        <span data-testid='cart-subtotal'>{formatPrice(quote?.itemsPrice, quote?.currency)}</span>
       )}
       {view && (
        <div className='small text-muted'>The cart and checkout are in {displayCurrency}.</div>
       )}
      </ListGroup.Item>
      <ListGroup.Item>
       <Button
        type='button'
        className='btn btn-block my-2'
        disabled={cartItems.length === 0 || Boolean(quoteError)}
        onClick={checkoutHandler}
       >
        Proceed To Checkout
       </Button>
      </ListGroup.Item>
     </ListGroup>
    </Card>
   </Col>
  </Row>
 );
};

export default CartScreen;
