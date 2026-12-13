import { useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { Form, Button } from "react-bootstrap";
import { useDispatch, useSelector } from "react-redux";
import FormContainer from "../components/FormContainer";
import CheckoutSteps from "../components/CheckoutSteps";
import Loader from "../components/Loader";
import Message from "../components/Message";
import Meta from "../components/Meta";
import { saveContactDetails, saveShippingAddress, selectOrderLines } from "../slices/cartSlice";
import { useGetQuoteQuery } from "../slices/ordersApi";
import { useGetSessionQuery } from "../slices/usersApi";
import { errorMessage } from "../utils/format";

const Field = ({ id, label, value, onChange, autoComplete, type = "text", placeholder, hint }) => (
 <Form.Group controlId={id} className='mb-2'>
  <Form.Label>{label}</Form.Label>
  <Form.Control
   type={type}
   placeholder={placeholder ?? `Enter ${label.toLowerCase()}`}
   autoComplete={autoComplete}
   value={value}
   required
   onChange={(e) => onChange(e.target.value)}
  ></Form.Control>
  {hint && <Form.Text muted>{hint}</Form.Text>}
 </Form.Group>
);

const AddressForm = ({ onDone }) => {
 const { shippingAddress } = useSelector((state) => state.cart);
 const dispatch = useDispatch();
 const [address, setAddress] = useState(shippingAddress.address ?? "");
 const [city, setCity] = useState(shippingAddress.city ?? "");
 const [postalCode, setPostalCode] = useState(shippingAddress.postalCode ?? "");
 const [country, setCountry] = useState(shippingAddress.country ?? "");

 const submitHandler = (e) => {
  e.preventDefault();
  dispatch(saveShippingAddress({ address, city, postalCode, country }));
  onDone();
 };

 return (
  <>
   <h1>Shipping</h1>
   <Form onSubmit={submitHandler}>
    <Field id='address' label='Address' value={address} onChange={setAddress} autoComplete='street-address' />
    <Field id='city' label='City' value={city} onChange={setCity} autoComplete='address-level2' />
    <Field id='postalCode' label='Postal Code' value={postalCode} onChange={setPostalCode} autoComplete='postal-code' />
    <Field id='country' label='Country' value={country} onChange={setCountry} autoComplete='country-name' />
    <Button type='submit' variant='primary' className='my-2'>
     Continue
    </Button>
   </Form>
  </>
 );
};

// Nothing ships: how to reach the buyer instead.
const ContactForm = ({ onDone }) => {
 const { contactDetails } = useSelector((state) => state.cart);
 const { data: user } = useGetSessionQuery();
 const dispatch = useDispatch();
 const [name, setName] = useState(contactDetails.name || user?.name || "");
 const [email, setEmail] = useState(contactDetails.email || user?.email || "");
 const [whatsapp, setWhatsapp] = useState(contactDetails.whatsapp ?? "");

 const submitHandler = (e) => {
  e.preventDefault();
  dispatch(saveContactDetails({ name, email, whatsapp }));
  onDone();
 };

 return (
  <>
   <h1>Your details</h1>
   <p>Nothing in your order is shipped. Tell us how to reach you.</p>
   <Form onSubmit={submitHandler}>
    <Field id='contactName' label='Name' value={name} onChange={setName} autoComplete='name' />
    <Field id='contactEmail' label='Email' type='email' value={email} onChange={setEmail} autoComplete='email' />
    <Field
     id='contactWhatsapp'
     label='WhatsApp number'
     type='tel'
     value={whatsapp}
     onChange={setWhatsapp}
     autoComplete='tel'
     placeholder='+971 50 123 4567'
     hint='With the country code.'
    />
    <Button type='submit' variant='primary' className='my-2'>
     Continue
    </Button>
   </Form>
  </>
 );
};

const ShippingScreen = () => {
 const navigate = useNavigate();
 const lines = useSelector(selectOrderLines);
 // Whether anything ships is the server's call (it knows each product's type).
 const { data: quote, isLoading, error } = useGetQuoteQuery(lines, { skip: lines.length === 0 });

 if (lines.length === 0) return <Navigate to='/cart' replace />;

 return (
  <FormContainer>
   <Meta title='Details' />
   <CheckoutSteps step1 step2 />
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : quote.requiresShipping ? (
    <AddressForm onDone={() => navigate("/payment")} />
   ) : (
    <ContactForm onDone={() => navigate("/payment")} />
   )}
  </FormContainer>
 );
};

export default ShippingScreen;
