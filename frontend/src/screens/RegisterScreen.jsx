import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { Form, Button, Row, Col } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import FormContainer from "../components/FormContainer";
import Meta from "../components/Meta";
import { useGetSessionQuery, useRegisterMutation } from "../slices/usersApi";
import { errorMessage, safeRedirect } from "../utils/format";

const RegisterScreen = () => {
 const [name, setName] = useState("");
 const [email, setEmail] = useState("");
 const [password, setPassword] = useState("");
 const [confirmPassword, setConfirmPassword] = useState("");
 const [message, setMessage] = useState(null);

 const [searchParams] = useSearchParams();
 const redirectParam = searchParams.get("redirect");
 const redirect = safeRedirect(redirectParam);

 const { data: userInfo } = useGetSessionQuery();
 const [register, { isLoading, error }] = useRegisterMutation();

 const submitHandler = async (e) => {
  e.preventDefault();
  if (password !== confirmPassword) {
   setMessage("Passwords do not match");
   return;
  }
  if (password.length < 8) {
   setMessage("Password must be at least 8 characters");
   return;
  }
  setMessage(null);
  try {
   await register({ name, email, password }).unwrap();
  } catch {
   // shown below
  }
 };

 if (userInfo) return <Navigate to={redirect} replace />;

 return (
  <FormContainer>
   <Meta title='Sign Up' />
   <h1>Sign up</h1>
   {message && <Message variant='danger'>{message}</Message>}
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   {isLoading && <Loader />}
   <Form onSubmit={submitHandler}>
    <Form.Group controlId='name'>
     <Form.Label>Name</Form.Label>
     <Form.Control
      type='text'
      placeholder='Enter name'
      autoComplete='name'
      value={name}
      onChange={(e) => setName(e.target.value)}
     ></Form.Control>
    </Form.Group>
    <Form.Group controlId='email'>
     <Form.Label>Email Address</Form.Label>
     <Form.Control
      type='email'
      placeholder='Enter email'
      autoComplete='email'
      value={email}
      onChange={(e) => setEmail(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Form.Group controlId='password'>
     <Form.Label>Password</Form.Label>
     <Form.Control
      type='password'
      placeholder='At least 8 characters'
      autoComplete='new-password'
      minLength={8}
      value={password}
      onChange={(e) => setPassword(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Form.Group controlId='confirmpassword'>
     <Form.Label>Confirm Password</Form.Label>
     <Form.Control
      type='password'
      placeholder='Confirm password'
      autoComplete='new-password'
      value={confirmPassword}
      onChange={(e) => setConfirmPassword(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Button type='submit' variant='primary' size='lg' className='w-100 mt-3' disabled={isLoading}>
     Register
    </Button>
    <p className='form-note mt-2 mb-0'>
     By registering you agree to our <Link to='/info/terms'>Terms of sale</Link> and{" "}
     <Link to='/info/privacy'>Privacy</Link> notice.
    </p>
   </Form>

   <Row className='py-3'>
    <Col>
     Have an account?{" "}
     <Link to={redirectParam ? `/login?redirect=${encodeURIComponent(redirectParam)}` : "/login"}>
      Login
     </Link>
    </Col>
   </Row>
  </FormContainer>
 );
};

export default RegisterScreen;
