import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Row, Col, Button, Form } from "react-bootstrap";
import Rating from "../components/Rating";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import Product from "../components/Product";
import {
 useGetProductDetailsQuery,
 useCreateReviewMutation,
 useGetSimilarProductsQuery,
} from "../slices/productsApi";
import { useGetSessionQuery } from "../slices/usersApi";
import { errorMessage } from "../utils/format";
import useMoney from "../hooks/useMoney";
import useStore from "../hooks/useStore";

const TYPE_NOTES = {
 digital: "Instant download once paid",
 service: "A service: nothing is shipped",
};

// "M-Pesa, PayPal or card or bank transfer", from what the store takes.
const PAY_NAMES = { mpesa: "M-Pesa", paypal: "PayPal or card", manual: "bank transfer" };
const payList = (methods) => {
 const names = Object.keys(PAY_NAMES)
  .filter((k) => methods?.[k])
  .map((k) => PAY_NAMES[k]);
 if (names.length <= 1) return names[0] ?? "";
 return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
};

// The buy box: add to cart, or a link out for external products.
const BuyBox = ({ product, qty, setQty, onAdd }) => {
 const { view, displayCurrency } = useMoney();
 const { deliveryZones = [], paymentMethods } = useStore();
 const type = product.type ?? "physical";
 const physical = type === "physical";
 const available = !physical || product.countInStock > 0;
 const maxQty = physical ? product.countInStock : type === "service" ? 10 : 1;
 const days = deliveryZones.length
  ? [Math.min(...deliveryZones.map((z) => z.minDays)), Math.max(...deliveryZones.map((z) => z.maxDays))]
  : null;
 const pays = payList(paymentMethods);

 if (type === "external") {
  return (
   <div className='buy-box'>
    <Button
     as='a'
     href={product.externalUrl}
     target='_blank'
     rel='noopener noreferrer'
     size='lg'
     className='w-100'
    >
     Buy on {product.externalLabel || "the seller's site"} <i className='fas fa-external-link-alt ms-1'></i>
    </Button>
    <p className='buy-note'>You'll finish buying on the seller's own site.</p>
   </div>
  );
 }

 return (
  <div className='buy-box'>
   <div className='buy-line'>
    <span>Availability</span>
    <b className={available ? "text-ok" : "text-danger"}>
     {physical ? (
      available ? (
       <>
        <i className='fas fa-circle me-1 small'></i>In Stock
        {product.countInStock <= 5 && ` · ${product.countInStock} left`}
       </>
      ) : (
       "Out Of Stock"
      )
     ) : (
      TYPE_NOTES[type]
     )}
    </b>
   </div>
   {physical && days && (
    <div className='buy-line'>
     <span>Delivery</span>
     <b>
      {days[0] === days[1] ? days[0] : `${days[0]}-${days[1]}`} days, area chosen at checkout
     </b>
    </div>
   )}
   {view && (
    <div className='buy-line'>
     <span>You pay in</span>
     <b>{displayCurrency}</b>
    </div>
   )}
   <div className='buy-row'>
    {available && maxQty > 1 && (
     <Form.Select
      aria-label='Quantity'
      className='qty-select'
      value={qty}
      onChange={(e) => setQty(Number(e.target.value))}
     >
      {[...Array(maxQty).keys()].map((x) => (
       <option key={x + 1} value={x + 1}>
        {x + 1}
       </option>
      ))}
     </Form.Select>
    )}
    <Button onClick={onAdd} size='lg' className='flex-grow-1' type='button' disabled={!available}>
     Add To Cart
    </Button>
   </div>
   {pays && <p className='buy-note'>Pay with {pays}</p>}
  </div>
 );
};

// Up to four similar products, under the reviews.
const AlsoLike = ({ productId }) => {
 const { data: similar } = useGetSimilarProductsQuery(productId);
 if (!similar?.length) return null;
 return (
  <section className='also-like' aria-labelledby='also-like-title'>
   <h2 className='section-title' id='also-like-title'>
    You may also like
   </h2>
   <Row className='g-3 g-md-4'>
    {similar.map((p) => (
     <Col key={p._id} xs={6} md={4} lg={3}>
      <Product product={p} />
     </Col>
    ))}
   </Row>
  </section>
 );
};

const ProductScreen = () => {
 const { id: productId } = useParams();
 const navigate = useNavigate();

 const [qty, setQty] = useState(1);
 const [rating, setRating] = useState("");
 const [comment, setComment] = useState("");

 const { data: product, isLoading, error } = useGetProductDetailsQuery(productId);
 const { data: userInfo } = useGetSessionQuery();
 const { browsePrice } = useMoney();
 const [createReview, { error: errorProductReview, isLoading: loadingReview }] =
  useCreateReviewMutation();

 const addToCartHandler = () => {
  navigate(`/cart/${productId}?qty=${qty}`);
 };

 const submitHandler = async (e) => {
  e.preventDefault();
  try {
   await createReview({ productId, rating: Number(rating), comment }).unwrap();
   alert("Review Submitted");
   setRating("");
   setComment("");
  } catch {
   // shown below from errorProductReview
  }
 };

 return (
  <div className='product-page'>
   <nav className='crumbs' aria-label='Breadcrumb'>
    <Link to='/'>Home</Link>
    <span aria-hidden='true'>/</span>
    {product?.category?.trim() && product.category !== "Sample category" && (
     <>
      <Link to={`/category/${encodeURIComponent(product.category.trim())}`}>{product.category.trim()}</Link>
      <span aria-hidden='true'>/</span>
     </>
    )}
    <span>{product?.name ?? "Product"}</span>
   </nav>
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <>
     <Meta title={product.name} description={product.description} />
     <Row className='g-4 g-lg-5'>
      <Col lg={6}>
       <div className='product-pic'>
        <img src={product.image} alt={product.name} />
       </div>
      </Col>
      <Col lg={6}>
       <div className='product-info'>
        {product.brand && <div className='src'>{product.brand}</div>}
        <h1 className='product-title'>{product.name}</h1>
        <Rating
         value={product.rating}
         text={`${Number(product.rating || 0).toFixed(1)} · ${product.numReviews} reviews`}
        />
        <div className='big-price'>{browsePrice(product.price)}</div>
        <BuyBox product={product} qty={qty} setQty={setQty} onAdd={addToCartHandler} />
        {product.description && (
         <div className='product-desc'>
          <h2>About this item</h2>
          <p>{product.description}</p>
         </div>
        )}
       </div>
      </Col>
     </Row>
     <section className='reviews'>
      <h2 className='section-title'>Reviews</h2>
      <Row className='g-4'>
       <Col lg={7}>
        {product.reviews.length === 0 && <p className='text-secondary'>No reviews yet.</p>}
        <div className='review-list'>
         {product.reviews.map((review) => (
          <div key={review._id} className='review'>
           <Rating value={review.rating} />
           <p>{review.comment}</p>
           <small>
            {review.name} · {review.createdAt.substring(0, 10)}
           </small>
          </div>
         ))}
        </div>
       </Col>
       <Col lg={5}>
        <div className='panel'>
         <h3>Write a review</h3>
         {errorProductReview && <Message variant='danger'>{errorMessage(errorProductReview)}</Message>}
         {userInfo && !product.canReview ? (
          <p className='text-secondary mb-0'>
           Only customers who have bought and paid for this product can review it.
          </p>
         ) : userInfo ? (
          <Form onSubmit={submitHandler}>
           <Form.Group controlId='rating' className='mb-3'>
            <Form.Label>Rating</Form.Label>
            <Form.Select required value={rating} onChange={(e) => setRating(e.target.value)}>
             <option value=''>Select...</option>
             <option value='1'>1 - Poor</option>
             <option value='2'>2 - Fair</option>
             <option value='3'>3 - Good</option>
             <option value='4'>4 - Very Good</option>
             <option value='5'>5 - Excellent</option>
            </Form.Select>
           </Form.Group>
           <Form.Group controlId='comment' className='mb-3'>
            <Form.Label>Comment</Form.Label>
            <Form.Control
             as='textarea'
             rows={3}
             required
             value={comment}
             onChange={(e) => setComment(e.target.value)}
            ></Form.Control>
           </Form.Group>
           <Button type='submit' variant='primary' disabled={loadingReview}>
            Submit
           </Button>
          </Form>
         ) : (
          <p className='text-secondary mb-0'>
           Please <Link to={`/login?redirect=product/${productId}`}>Sign In</Link> to review
          </p>
         )}
        </div>
       </Col>
      </Row>
     </section>
     <AlsoLike productId={productId} />
    </>
   )}
  </div>
 );
};

export default ProductScreen;
