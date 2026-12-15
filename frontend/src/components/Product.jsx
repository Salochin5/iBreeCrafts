import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useDispatch, useSelector } from "react-redux";
import { Card } from "react-bootstrap";
import Rating from "./Rating";
import useMoney from "../hooks/useMoney";
import { addToCart } from "../slices/cartSlice";

// A small label on the picture, when there's something worth saying.
const tagFor = (product) => {
 const type = product.type ?? "physical";
 if (type === "physical" && product.countInStock <= 0) return ["Sold out", "tag-muted"];
 if (type === "digital") return ["Download", ""];
 if (type === "service") return ["Service", ""];
 if (type === "external") return ["Partner shop", ""];
 return null;
};

// Physical: up to the stock. Services: up to 10. Downloads: one.
const maxQty = (product, type) =>
 type === "physical" ? product.countInStock : type === "service" ? 10 : 1;

const Product = ({ product }) => {
 const { browsePrice } = useMoney();
 const dispatch = useDispatch();
 const inCart = useSelector((state) => state.cart.cartItems.find((x) => x.product === product._id));
 const [added, setAdded] = useState(false);
 const to = `/product/${product._id}`;
 const type = product.type ?? "physical";
 const canAdd = type !== "external" && (type !== "physical" || product.countInStock > 0);
 const tag = tagFor(product);

 // The "Added" note fades after a few seconds; the cart count in the header stays.
 useEffect(() => {
  if (!added) return undefined;
  const timer = setTimeout(() => setAdded(false), 4000);
  return () => clearTimeout(timer);
 }, [added]);

 // Add one to the cart and stay on this page, so the buyer can keep shopping.
 const add = () => {
  const qty = Math.min((inCart?.qty ?? 0) + 1, maxQty(product, type));
  dispatch(
   addToCart({
    product: product._id,
    name: product.name,
    image: product.image,
    price: product.price,
    type,
    countInStock: product.countInStock,
    qty,
   })
  );
  setAdded(true);
 };
 return (
  <Card className='product-card h-100'>
   <Link to={to} className='pic'>
    {tag && <span className={`tag ${tag[1]}`}>{tag[0]}</span>}
    <Card.Img src={product.image} alt={product.name} loading='lazy' />
   </Link>

   <Card.Body>
    {product.brand && <div className='src'>{product.brand}</div>}
    <Link to={to} className='stretched-name'>
     <Card.Title as='div'>{product.name}</Card.Title>
    </Link>
    <Rating value={product.rating} text={`(${product.numReviews})`} />
    <div className='card-foot'>
     <div className='price'>{browsePrice(product.price)}</div>
     {canAdd && (
      <button
       type='button'
       className='add-btn'
       aria-label={`Add ${product.name} to cart`}
       onClick={add}
      >
       <i className={`fas ${added ? "fa-check" : "fa-plus"}`}></i>
      </button>
     )}
    </div>
    {added && (
     <div className='added-note' role='status'>
      Added to cart. <Link to='/cart'>View cart</Link>
     </div>
    )}
   </Card.Body>
  </Card>
 );
};

export default Product;
