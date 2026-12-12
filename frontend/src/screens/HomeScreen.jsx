import { Link, useParams } from "react-router";
import { Row, Col } from "react-bootstrap";
import Product from "../components/Product";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Paginate from "../components/Paginate";
import ProductCarousel from "../components/ProductCarousel";
import Meta from "../components/Meta";
import { useGetProductsQuery } from "../slices/productsApi";
import { errorMessage } from "../utils/format";

const HomeScreen = () => {
 const { keyword = "", pageNumber = 1 } = useParams();
 const { data, isLoading, error } = useGetProductsQuery({ keyword, pageNumber });

 return (
  <>
   <Meta />
   {!keyword ? (
    <ProductCarousel />
   ) : (
    <Link to='/' className='btn btn-light'>
     Go Back
    </Link>
   )}
   <h1>Latest Products</h1>
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <>
     <Row>
      {data.products.map((product) => (
       <Col key={product._id} sm={12} md={6} lg={4} xl={3}>
        <Product product={product} />
       </Col>
      ))}
     </Row>
     <Paginate pages={data.pages} page={data.page} keyword={keyword} />
    </>
   )}
  </>
 );
};

export default HomeScreen;
