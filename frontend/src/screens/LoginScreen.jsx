import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { Form, Button, Row, Col } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import FormContainer from "../components/FormContainer";
import Meta from "../components/Meta";
import { useGetSessionQuery, useLoginMutation } from "../slices/usersApi";
import { errorMessage, safeRedirect } from "../utils/format";

const LoginScreen = () => {
 const [email, setEmail] = useState("");
 const [password, setPassword] = useState("");

 const [searchParams] = useSearchParams();
 const redirectParam = searchParams.get("redirect");
 const redirect = safeRedirect(redirectParam);

 const { data: userInfo } = useGetSessionQuery();
 const [login, { isLoading, error }] = useLoginMutation();

 const submitHandler = async (e) => {
  e.preventDefault();
  try {
   await login({ email, password }).unwrap();
  } catch {
   // shown below
  }
 };

 if (userInfo) return <Navigate to={redirect} replace />;

 return (
  <FormContainer>
   <Meta title='Sign In | iBreeCrafts' />
   <h1>SIGN IN</h1>
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   {isLoading && <Loader />}
   <Form onSubmit={submitHandler}>
    <Form.Group controlId='email'>
     <Form.Label>Email Address</Form.Label>
     <Form.Control
      type='email'
      placeholder='Enter email'
      autoComplete='username'
      value={email}
      onChange={(e) => setEmail(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Form.Group controlId='password'>
     <Form.Label>Password</Form.Label>
     <Form.Control
      type='password'
      placeholder='Enter password'
      autoComplete='current-password'
      value={password}
      onChange={(e) => setPassword(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Button type='submit' variant='outline-warning' className='my-2' disabled={isLoading}>
     SIGN IN
    </Button>
   </Form>

   <Row className='py-3'>
    <Col>
     New Customer?{" "}
     <Link
      to={redirectParam ? `/register?redirect=${encodeURIComponent(redirectParam)}` : "/register"}
     >
      Register
     </Link>
    </Col>
   </Row>
  </FormContainer>
 );
};

export default LoginScreen;
