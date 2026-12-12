import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Form, Button } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import FormContainer from "../components/FormContainer";
import Meta from "../components/Meta";
import {
 useGetProductDetailsQuery,
 useUpdateProductMutation,
 useUploadProductImageMutation,
} from "../slices/productsApi";
import { errorMessage } from "../utils/format";

const TextField = ({ id, label, value, onChange, type = "text", placeholder }) => (
 <Form.Group controlId={id}>
  <Form.Label>{label}</Form.Label>
  <Form.Control
   type={type}
   placeholder={placeholder ?? `Enter ${label}`}
   value={value}
   onChange={(e) => onChange(e.target.value)}
  ></Form.Control>
 </Form.Group>
);

const ProductForm = ({ product }) => {
 const navigate = useNavigate();
 const [name, setName] = useState(product.name);
 const [price, setPrice] = useState(product.price);
 const [image, setImage] = useState(product.image);
 const [brand, setBrand] = useState(product.brand);
 const [category, setCategory] = useState(product.category);
 const [countInStock, setCountInStock] = useState(product.countInStock);
 const [description, setDescription] = useState(product.description);

 const [updateProduct, { isLoading: loadingUpdate, error: errorUpdate }] =
  useUpdateProductMutation();
 const [uploadImage, { isLoading: uploading, error: errorUpload }] =
  useUploadProductImageMutation();

 const uploadFileHandler = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const formData = new FormData();
  formData.append("image", file);
  try {
   setImage(await uploadImage(formData).unwrap());
  } catch {
   // shown below
  }
 };

 const submitHandler = async (e) => {
  e.preventDefault();
  try {
   await updateProduct({
    _id: product._id,
    name,
    price: Number(price),
    image,
    brand,
    category,
    description,
    countInStock: Number(countInStock),
   }).unwrap();
   navigate("/admin/productlist");
  } catch {
   // shown below
  }
 };

 return (
  <>
   {loadingUpdate && <Loader />}
   {errorUpdate && <Message variant='danger'>{errorMessage(errorUpdate)}</Message>}
   <Form onSubmit={submitHandler}>
    <TextField id='name' label='Name' value={name} onChange={setName} placeholder='Enter name' />
    <TextField id='price' label='Price' type='number' value={price} onChange={setPrice} />

    <Form.Group controlId='image'>
     <Form.Label>Image</Form.Label>
     <Form.Control
      type='text'
      placeholder='Enter Image url'
      value={image}
      onChange={(e) => setImage(e.target.value)}
     ></Form.Control>
    </Form.Group>
    <Form.Group controlId='image-file' className='mt-2'>
     <Form.Label>Choose Image</Form.Label>
     <Form.Control type='file' accept='image/jpeg,image/png,image/webp' onChange={uploadFileHandler} />
     {uploading && <Loader />}
     {errorUpload && <Message variant='danger'>{errorMessage(errorUpload)}</Message>}
    </Form.Group>

    <TextField id='brand' label='Brand' value={brand} onChange={setBrand} />
    <TextField
     id='countInStock'
     label='count In Stock'
     type='number'
     value={countInStock}
     onChange={setCountInStock}
     placeholder='Enter countInStock'
    />
    <TextField id='category' label='Category' value={category} onChange={setCategory} />
    <TextField id='description' label='Description' value={description} onChange={setDescription} />

    <Button type='submit' variant='primary' className='my-2' disabled={loadingUpdate || uploading}>
     Update
    </Button>
   </Form>
  </>
 );
};

const ProductEditScreen = () => {
 const { id: productId } = useParams();
 const { data: product, isLoading, error } = useGetProductDetailsQuery(productId);

 return (
  <>
   <Meta title='Edit Product | iBreeCrafts Admin' />
   <Link to='/admin/productlist' className='btn btn-light my-3'>
    Go Back
   </Link>
   <FormContainer>
    <h1>EDIT PRODUCT</h1>
    {isLoading ? (
     <Loader />
    ) : error ? (
     <Message variant='danger'>{errorMessage(error)}</Message>
    ) : (
     <ProductForm key={product._id} product={product} />
    )}
   </FormContainer>
  </>
 );
};

export default ProductEditScreen;
