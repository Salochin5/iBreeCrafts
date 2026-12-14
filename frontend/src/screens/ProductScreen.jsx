import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Row, Col, Image, ListGroup, Card, Button, Form } from "react-bootstrap";
import Rating from "../components/Rating";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { useGetProductDetailsQuery, useCreateReviewMutation } from "../slices/productsApi";
import { useGetSessionQuery } from "../slices/usersApi";
import { errorMessage } from "../utils/format";
import useMoney from "../hooks/useMoney";

const TYPE_NOTES = {
 digital: "Instant download once paid",
 service: "A service: nothing is shipped",
};

// The right-hand box: add to cart, or a link out for external products.
const BuyBox = ({ product, qty, setQty, onAdd }) => {
 const { browsePrice, view, displayCurrency } = useMoney();
 const type = product.type ?? "physical";
 const physical = type === "physical";
 const available = !physical || product.countInStock > 0;
 const maxQty = physical ? product.countInStock : type === "service" ? 10 : 1;
 return (
  <Card>
   <ListGroup variant='flush'>
    <ListGroup.Item>
     <Row>
      <Col>Price:</Col>
      <Col>
       <strong>{browsePrice(product.price)}</strong>
       {view && <div className='small text-muted'>You pay in {displayCurrency}</div>}
      </Col>
     </Row>
    </ListGroup.Item>
    {type === "external" ? (
     <ListGroup.Item>
      <Button
       as='a'
       href={product.externalUrl}
       target='_blank'
       rel='noopener noreferrer'
       className='btn-block my-2'
      >
       Buy on {product.externalLabel || "the seller's site"}{" "}
       <i className='fas fa-external-link-alt'></i>
      </Button>
     </ListGroup.Item>
    ) : (
     <>
      <ListGroup.Item>
       <Row>
        <Col>Status:</Col>
        <Col>{physical ? (available ? "In Stock" : "Out Of Stock") : TYPE_NOTES[type]}</Col>
       </Row>
      </ListGroup.Item>
      {available && maxQty > 1 && (
       <ListGroup.Item>
        <Row>
         <Col>Qty</Col>
         <Col>
          <Form.Select
           aria-label='Quantity'
           value={qty}
           onChange={(e) => setQty(Number(e.target.value))}
          >
           {[...Array(maxQty).keys()].map((x) => (
            <option key={x + 1} value={x + 1}>
             {x + 1}
            </option>
           ))}
          </Form.Select>
         </Col>
        </Row>
       </ListGroup.Item>
      )}
      <ListGroup.Item>
       <Button onClick={onAdd} className='btn-block my-2' type='button' disabled={!available}>
        Add To Cart
       </Button>
      </ListGroup.Item>
     </>
    )}
   </ListGroup>
  </Card>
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
  <>
   <Link className='btn btn-dark my-3' to='/'>
    Go Back
   </Link>
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <>
     <Meta title={product.name} description={product.description} />
     <Row>
      <Col md={6}>
       <Image src={product.image} alt={product.name} fluid />
      </Col>
      <Col md={3}>
       <ListGroup variant='flush'>
        <ListGroup.Item>
         <h2>{product.name}</h2>
        </ListGroup.Item>
        <ListGroup.Item>
         <Rating value={product.rating} text={`${product.numReviews} reviews`} />
        </ListGroup.Item>
        <ListGroup.Item>Price: {browsePrice(product.price)}</ListGroup.Item>
        <ListGroup.Item>Description: {product.description}</ListGroup.Item>
       </ListGroup>
      </Col>
      <Col md={3}>
       <BuyBox
        product={product}
        qty={qty}
        setQty={setQty}
        onAdd={addToCartHandler}
       />
      </Col>
     </Row>
     <Row>
      <Col md={6}>
       <h2>REVIEWS</h2>
       {product.reviews.length === 0 && <Message>No Reviews</Message>}
       <ListGroup variant='flush'>
        {product.reviews.map((review) => (
         <ListGroup.Item key={review._id}>
          <strong>{review.name}</strong>
          <Rating value={review.rating} />
          <p>{review.createdAt.substring(0, 10)}</p>
          <p>{review.comment}</p>
         </ListGroup.Item>
        ))}
        <ListGroup.Item>
         <h2>Write a Customer Review</h2>
         {errorProductReview && (
          <Message variant='danger'>{errorMessage(errorProductReview)}</Message>
         )}
         {userInfo && !product.canReview ? (
          <Message>Only customers who have bought and paid for this product can review it.</Message>
         ) : userInfo ? (
          <Form onSubmit={submitHandler}>
           <Form.Group controlId='rating'>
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
           <Form.Group controlId='comment'>
            <Form.Label>Comment</Form.Label>
            <Form.Control
             as='textarea'
             rows={3}
             required
             value={comment}
             onChange={(e) => setComment(e.target.value)}
            ></Form.Control>
           </Form.Group>
           <Button type='submit' variant='primary' className='my-2' disabled={loadingReview}>
            Submit
           </Button>
          </Form>
         ) : (
          <Message>
           Please <Link to={`/login?redirect=product/${productId}`}>Sign In</Link> to
           review
          </Message>
         )}
        </ListGroup.Item>
       </ListGroup>
      </Col>
     </Row>
    </>
   )}
  </>
 );
};

export default ProductScreen;
