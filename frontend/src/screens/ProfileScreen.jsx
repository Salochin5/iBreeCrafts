import { useState } from "react";
import { Link } from "react-router";
import { Form, Button, Row, Col, Table } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import VerifyEmail from "../components/VerifyEmail";
import useStore from "../hooks/useStore";
import { useGetProfileQuery, useUpdateProfileMutation } from "../slices/usersApi";
import { useGetMyOrdersQuery } from "../slices/ordersApi";
import { errorMessage, formatPrice } from "../utils/format";
import { statusLabel } from "../utils/tracking";

const ProfileForm = ({ user }) => {
 const [name, setName] = useState(user.name);
 const [email, setEmail] = useState(user.email);
 const [password, setPassword] = useState("");
 const [confirmPassword, setConfirmPassword] = useState("");
 const [message, setMessage] = useState(null);

 const [updateProfile, { isLoading, error, isSuccess }] = useUpdateProfileMutation();

 const submitHandler = async (e) => {
  e.preventDefault();
  if (password !== confirmPassword) {
   setMessage("Passwords do not match");
   return;
  }
  setMessage(null);
  try {
   await updateProfile({ name, email, ...(password ? { password } : {}) }).unwrap();
   setPassword("");
   setConfirmPassword("");
  } catch {
   // shown below
  }
 };

 return (
  <>
   {message && <Message variant='danger'>{message}</Message>}
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
   {isSuccess && <Message variant='success'>Profile Updated</Message>}
   {isLoading && <Loader />}
   <Form onSubmit={submitHandler}>
    <Form.Group controlId='name'>
     <Form.Label>Name</Form.Label>
     <Form.Control
      type='text'
      placeholder='Enter name'
      value={name}
      onChange={(e) => setName(e.target.value)}
     ></Form.Control>
    </Form.Group>
    <Form.Group controlId='email'>
     <Form.Label>Email Address</Form.Label>
     <Form.Control
      type='email'
      placeholder='Enter email'
      value={email}
      onChange={(e) => setEmail(e.target.value)}
     ></Form.Control>
    </Form.Group>

    <Form.Group controlId='password'>
     <Form.Label>Password</Form.Label>
     <Form.Control
      type='password'
      placeholder='Enter password'
      autoComplete='new-password'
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

    <Button type='submit' variant='primary' className='my-2' disabled={isLoading}>
     Update
    </Button>
   </Form>
  </>
 );
};

const NotYet = () => <i className='fas fa-times' style={{ color: "red" }}></i>;

const ProfileScreen = () => {
 const { data: user, isLoading, error } = useGetProfileQuery();
 const { emailCodes } = useStore();
 const { data: orders, isLoading: loadingOrders, error: errorOrders } = useGetMyOrdersQuery();

 return (
  <Row>
   <Meta title='Profile' />
   <Col md={3}>
    <h2>User profile</h2>
    {isLoading ? (
     <Loader />
    ) : error ? (
     <Message variant='danger'>{errorMessage(error)}</Message>
    ) : (
     <>
      {emailCodes && !user.isAdmin && !user.emailVerified && (
       <VerifyEmail email={user.email} />
      )}
      <ProfileForm key={`${user._id}-${user.email}`} user={user} />
     </>
    )}
   </Col>
   <Col md={9}>
    <h2>My Orders</h2>
    {loadingOrders ? (
     <Loader />
    ) : errorOrders ? (
     <Message variant='danger'>{errorMessage(errorOrders)}</Message>
    ) : (
     <Table striped bordered hover responsive className='table-sm'>
      <thead>
       <tr>
        <th>ID</th>
        <th>DATE</th>
        <th>TOTAL</th>
        <th>PAID</th>
        <th>STATUS</th>
        <th></th>
       </tr>
      </thead>
      <tbody>
       {orders.map((order) => (
        <tr key={order._id}>
         <td>{order._id}</td>
         <td>{order.createdAt.substring(0, 10)}</td>
         <td>{formatPrice(order.totalPrice, order.currency)}</td>
         <td>{order.isPaid ? order.paidAt.substring(0, 10) : <NotYet />}</td>
         <td>{statusLabel(order)}</td>
         <td>
          <Button as={Link} to={`/order/${order._id}`} className='btn-sm me-1' variant='light'>
           Details
          </Button>
         </td>
        </tr>
       ))}
      </tbody>
     </Table>
    )}
   </Col>
  </Row>
 );
};

export default ProfileScreen;
