import { Link, useNavigate, useParams } from "react-router";
import { Table, Button, Row, Col } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Paginate from "../components/Paginate";
import Meta from "../components/Meta";
import {
 useGetProductsQuery,
 useCreateProductMutation,
 useDeleteProductMutation,
} from "../slices/productsApi";
import { errorMessage, formatPrice } from "../utils/format";
import useStore from "../hooks/useStore";

const ProductListScreen = () => {
 const { pageNumber = 1 } = useParams();
 const navigate = useNavigate();

 // Admins see drafts too.
 const { data, isLoading, error } = useGetProductsQuery({ pageNumber, drafts: true });
 const { displayCurrency } = useStore();
 const [deleteProduct, { isLoading: loadingDelete, error: errorDelete }] =
  useDeleteProductMutation();
 const [createProduct, { isLoading: loadingCreate, error: errorCreate }] =
  useCreateProductMutation();

 const deleteHandler = (id) => {
  if (window.confirm("Are you sure you want to delete this product?")) {
   deleteProduct(id);
  }
 };

 const createProductHandler = async () => {
  try {
   const product = await createProduct().unwrap();
   navigate(`/admin/product/${product._id}/edit`);
  } catch {
   // shown below
  }
 };

 return (
  <>
   <Meta title='Admin: Products' />
   <Row className='align-items-center'>
    <Col>
     <h1>PRODUCTS</h1>
    </Col>
    <Col className='text-end'>
     <Button className='my-3' onClick={createProductHandler} disabled={loadingCreate}>
      CREATE A PRODUCT <i className='fas fa-plus'></i>
     </Button>
    </Col>
   </Row>
   {loadingDelete && <Loader />}
   {errorDelete && <Message variant='danger'>{errorMessage(errorDelete)}</Message>}
   {loadingCreate && <Loader />}
   {errorCreate && <Message variant='danger'>{errorMessage(errorCreate)}</Message>}
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <>
     <Table striped bordered hover responsive className='table-sm'>
      <thead>
       <tr>
        <th>ID</th>
        <th>NAME</th>
        <th>PRICE</th>
        <th>TYPE</th>
        <th>STATUS</th>
        <th>CATEGORY</th>
        <th>BRAND</th>
        <th></th>
       </tr>
      </thead>
      <tbody>
       {data.products.map((product) => (
        <tr key={product._id}>
         <td>{product._id}</td>
         <td>{product.name}</td>
         <td>{formatPrice(product.price, displayCurrency)}</td>
         <td>{product.type ?? "physical"}</td>
         <td>
          {product.isPublished === false ? (
           <span className='badge bg-secondary'>Draft</span>
          ) : (
           <span className='badge bg-success'>Published</span>
          )}
         </td>
         <td>{product.category}</td>
         <td>{product.brand}</td>
         <td>
          <Button
           as={Link}
           to={`/admin/product/${product._id}/edit`}
           variant='light'
           className='btn-sm my-2'
           aria-label={`Edit ${product.name}`}
          >
           <i className='fas fa-edit'></i>
          </Button>
          <Button
           variant='danger'
           className='btn-sm my-2'
           aria-label={`Delete ${product.name}`}
           onClick={() => deleteHandler(product._id)}
          >
           <i className='fas fa-trash'></i>
          </Button>
         </td>
        </tr>
       ))}
      </tbody>
     </Table>
     <Paginate pages={data.pages} page={data.page} isAdmin={true} />
    </>
   )}
  </>
 );
};

export default ProductListScreen;
