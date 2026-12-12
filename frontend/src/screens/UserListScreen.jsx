import { Link } from "react-router";
import { Table, Button } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { useGetUsersQuery, useDeleteUserMutation } from "../slices/usersApi";
import { errorMessage } from "../utils/format";

const UserListScreen = () => {
 const { data: users, isLoading, error } = useGetUsersQuery();
 const [deleteUser, { error: errorDelete }] = useDeleteUserMutation();

 const deleteHandler = (id) => {
  if (window.confirm("Are you sure you want to delete this user?")) {
   deleteUser(id);
  }
 };

 return (
  <>
   <Meta title='Users | iBreeCrafts Admin' />
   <h1>USERS</h1>
   {errorDelete && <Message variant='danger'>{errorMessage(errorDelete)}</Message>}
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <Table striped bordered hover responsive className='table-sm'>
     <thead>
      <tr>
       <th>ID</th>
       <th>NAME</th>
       <th>EMAIL</th>
       <th>ADMIN</th>
       <th></th>
      </tr>
     </thead>
     <tbody>
      {users.map((user) => (
       <tr key={user._id}>
        <td>{user._id}</td>
        <td>{user.name}</td>
        <td>
         <a href={`mailto:${user.email}`}>{user.email}</a>
        </td>
        <td>
         {user.isAdmin ? (
          <i className='fas fa-check' style={{ color: "green" }}></i>
         ) : (
          <i className='fas fa-times' style={{ color: "red" }}></i>
         )}
        </td>
        <td>
         <Button
          as={Link}
          to={`/admin/user/${user._id}/edit`}
          variant='light'
          className='btn-sm my-2'
          aria-label={`Edit ${user.name}`}
         >
          <i className='fas fa-edit'></i>
         </Button>
         <Button
          variant='danger'
          className='btn-sm my-2'
          aria-label={`Delete ${user.name}`}
          onClick={() => deleteHandler(user._id)}
         >
          <i className='fas fa-trash'></i>
         </Button>
        </td>
       </tr>
      ))}
     </tbody>
    </Table>
   )}
  </>
 );
};

export default UserListScreen;
