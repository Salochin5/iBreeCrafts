import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Form, Button } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import FormContainer from "../components/FormContainer";
import Meta from "../components/Meta";
import {
 useGetProductDetailsQuery,
 useGetCategoriesQuery,
 useUpdateProductMutation,
 useUploadProductImageMutation,
 useUploadDigitalFileMutation,
} from "../slices/productsApi";
import useStore from "../hooks/useStore";
import { errorMessage } from "../utils/format";

const TextField = ({ id, label, value, onChange, type = "text", placeholder, list }) => (
 <Form.Group controlId={id}>
  <Form.Label>{label}</Form.Label>
  <Form.Control
   list={list}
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
 // The shop's categories, offered as choices so "Phones" doesn't become "phone".
 const { data: categories } = useGetCategoriesQuery();
 const [countInStock, setCountInStock] = useState(product.countInStock);
 const [description, setDescription] = useState(product.description);
 const [type, setType] = useState(product.type ?? "physical");
 const [isPublished, setIsPublished] = useState(product.isPublished !== false);
 const [externalUrl, setExternalUrl] = useState(product.externalUrl ?? "");
 const [externalLabel, setExternalLabel] = useState(product.externalLabel ?? "");
 const [serviceNote, setServiceNote] = useState(product.serviceNote ?? "");
 // A newly uploaded file (sent with the update); the current one is product.digitalFile.
 const [newFile, setNewFile] = useState(null);
 const { displayCurrency } = useStore();
 const [uploadDigital, { isLoading: uploadingFile, error: errorFile }] =
  useUploadDigitalFileMutation();

 const digitalFileHandler = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const formData = new FormData();
  formData.append("file", file);
  try {
   setNewFile(await uploadDigital(formData).unwrap());
  } catch {
   // shown below
  }
 };
 const currentFile = newFile ?? product.digitalFile;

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
    countInStock: type === "physical" ? Number(countInStock) : 0,
    type,
    isPublished,
    externalUrl,
    externalLabel,
    serviceNote,
    ...(newFile ? { digitalFile: newFile } : {}),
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
    <TextField
     id='price'
     label={`Price (${displayCurrency})`}
     type='number'
     value={price}
     onChange={setPrice}
     placeholder='Enter Price'
    />

    <Form.Group controlId='type' className='mt-2'>
     <Form.Label>Type</Form.Label>
     <Form.Select value={type} onChange={(e) => setType(e.target.value)}>
      <option value='physical'>Physical (shipped, with stock)</option>
      <option value='digital'>Digital (download after payment)</option>
      <option value='service'>Service (nothing shipped)</option>
      <option value='external'>External (sold on another site)</option>
     </Form.Select>
    </Form.Group>

    {type === "external" && (
     <>
      <TextField
       id='externalUrl'
       label='Link to the shop'
       value={externalUrl}
       onChange={setExternalUrl}
       placeholder='https://www.etsy.com/listing/...'
      />
      <TextField
       id='externalLabel'
       label='Shop name'
       value={externalLabel}
       onChange={setExternalLabel}
       placeholder='Etsy, Amazon...'
      />
     </>
    )}

    {type === "service" && (
     <Form.Group controlId='serviceNote'>
      <Form.Label>After payment, tell the buyer</Form.Label>
      <Form.Control
       as='textarea'
       rows={2}
       placeholder='Leave empty to use the note from Settings'
       value={serviceNote}
       onChange={(e) => setServiceNote(e.target.value)}
      />
     </Form.Group>
    )}

    {type === "digital" && (
     <Form.Group controlId='digital-file' className='mt-2'>
      <Form.Label>File the buyer downloads</Form.Label>
      <p className='small mb-1' data-testid='digital-file'>
       {currentFile
        ? `${currentFile.originalName} (${Math.ceil(currentFile.size / 1024)} KB)${newFile ? " - new, saved on Update" : ""}`
        : "No file yet"}
      </p>
      <Form.Control type='file' onChange={digitalFileHandler} />
      {uploadingFile && <Loader />}
      {errorFile && <Message variant='danger'>{errorMessage(errorFile)}</Message>}
     </Form.Group>
    )}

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
{type === "physical" && (
    <TextField
     id='countInStock'
     label='count In Stock'
     type='number'
     value={countInStock}
     onChange={setCountInStock}
     placeholder='Enter countInStock'
    />
    )}
    <TextField
     id='category'
     label='Category'
     value={category}
     onChange={setCategory}
     list='category-options'
     placeholder='Pick one or type a new category'
    />
    <datalist id='category-options'>
     {(categories ?? []).map((c) => (
      <option key={c.name} value={c.name} />
     ))}
    </datalist>
    <TextField id='description' label='Description' value={description} onChange={setDescription} />

    <Form.Group controlId='isPublished' className='mt-2'>
     <Form.Check
      type='checkbox'
      label='Published (visible in the shop)'
      checked={isPublished}
      onChange={(e) => setIsPublished(e.target.checked)}
     />
    </Form.Group>

    <Button
     type='submit'
     variant='primary'
     className='my-2'
     disabled={loadingUpdate || uploading || uploadingFile}
    >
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
   <Meta title='Admin: Edit Product' />
   <Link to='/admin/productlist' className='btn btn-light my-3'>
    Go Back
   </Link>
   <FormContainer>
    <h1>Edit product</h1>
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
