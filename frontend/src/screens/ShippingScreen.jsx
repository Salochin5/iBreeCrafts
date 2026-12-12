import { useState } from "react";
import { useNavigate } from "react-router";
import { Form, Button } from "react-bootstrap";
import { useDispatch, useSelector } from "react-redux";
import FormContainer from "../components/FormContainer";
import CheckoutSteps from "../components/CheckoutSteps";
import Meta from "../components/Meta";
import { saveShippingAddress } from "../slices/cartSlice";

const Field = ({ id, label, value, onChange, autoComplete }) => (
 <Form.Group controlId={id}>
  <Form.Label>{label}</Form.Label>
  <Form.Control
   type='text'
   placeholder={`Enter ${label.toLowerCase()}`}
   autoComplete={autoComplete}
   value={value}
   required
   onChange={(e) => onChange(e.target.value)}
  ></Form.Control>
 </Form.Group>
);

const ShippingScreen = () => {
 const { shippingAddress } = useSelector((state) => state.cart);

 const [address, setAddress] = useState(shippingAddress.address ?? "");
 const [city, setCity] = useState(shippingAddress.city ?? "");
 const [postalCode, setPostalCode] = useState(shippingAddress.postalCode ?? "");
 const [country, setCountry] = useState(shippingAddress.country ?? "");

 const dispatch = useDispatch();
 const navigate = useNavigate();

 const submitHandler = (e) => {
  e.preventDefault();
  dispatch(saveShippingAddress({ address, city, postalCode, country }));
  navigate("/payment");
 };

 return (
  <FormContainer>
   <Meta title='Shipping | iBreeCrafts' />
   <CheckoutSteps step1 step2 />
   <h1>Shipping</h1>
   <Form onSubmit={submitHandler}>
    <Field id='address' label='Address' value={address} onChange={setAddress} autoComplete='street-address' />
    <Field id='city' label='City' value={city} onChange={setCity} autoComplete='address-level2' />
    <Field
     id='postalCode'
     label='Postal Code'
     value={postalCode}
     onChange={setPostalCode}
     autoComplete='postal-code'
    />
    <Field id='country' label='Country' value={country} onChange={setCountry} autoComplete='country-name' />

    <Button type='submit' variant='primary' className='my-2'>
     Continue
    </Button>
   </Form>
  </FormContainer>
 );
};

export default ShippingScreen;
