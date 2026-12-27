import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Form, Button } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import FormContainer from "../components/FormContainer";
import Meta from "../components/Meta";
import { useGetUserDetailsQuery, useUpdateUserMutation } from "../slices/usersApi";
import { errorMessage } from "../utils/format";

const UserForm = ({ user }) => {
 const navigate = useNavigate();
 const [name, setName] = useState(user.name);
 const [email, setEmail] = useState(user.email);
 const [isAdmin, setIsAdmin] = useState(user.isAdmin);
 const [password, setPassword] = useState("");
 const [confirmPassword, setConfirmPassword] = useState("");
 const [message, setMessage] = useState(null);

 const [updateUser, { isLoading, error }] = useUpdateUserMutation();

 const submitHandler = async (e) => {
  e.preventDefault();
  if (password !== confirmPassword) {
   setMessage("Passwords do not match");
   return;
  }
  if (password && password.length < 8) {
   setMessage("Password must be at least 8 characters");
   return;
  }
  setMessage(null);
  try {
   await updateUser({
    _id: user._id,
    name,
    email,
    isAdmin,
    ...(password ? { password } : {}),
   }).unwrap();
   navigate("/admin/userlist");
  } catch {
   // shown below
  }
 };

 return (
  <>
   {isLoading && <Loader />}
   {message && <Message variant='danger'>{message}</Message>}
   {error && <Message variant='danger'>{errorMessage(error)}</Message>}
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
      placeholder='Leave blank to keep the current password'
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

    <Form.Group controlId='isadmin'>
     <Form.Check
      type='checkbox'
      label='Set as +Admin'
      checked={isAdmin}
      onChange={(e) => setIsAdmin(e.target.checked)}
     ></Form.Check>
    </Form.Group>

    <Button type='submit' variant='primary' className='my-2' disabled={isLoading}>
     Update
    </Button>
   </Form>
  </>
 );
};

const UserEditScreen = () => {
 const { id: userId } = useParams();
 const { data: user, isLoading, error } = useGetUserDetailsQuery(userId);

 return (
  <>
   <Meta title='Admin: Edit User' />
   <Link to='/admin/userlist' className='btn btn-light my-3'>
    Go Back
   </Link>
   <FormContainer>
    <h1>Edit user</h1>
    {isLoading ? (
     <Loader />
    ) : error ? (
     <Message variant='danger'>{errorMessage(error)}</Message>
    ) : (
     <UserForm key={user._id} user={user} />
    )}
   </FormContainer>
  </>
 );
};

export default UserEditScreen;
