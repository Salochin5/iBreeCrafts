import { Link } from "react-router";
import { Button, Table } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { useGetMyOrdersQuery } from "../slices/ordersApi";
import { errorMessage, formatPrice } from "../utils/format";
import { statusLabel } from "../utils/tracking";

const NotYet = () => <i className='fas fa-times' style={{ color: "red" }}></i>;

/** The buyer's own orders, each with a link to its details and tracking. */
const MyOrdersScreen = () => {
 const { data: orders, isLoading, error } = useGetMyOrdersQuery();

 return (
  <>
   <Meta title='My orders' />
   <h1>My orders</h1>
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : orders.length === 0 ? (
    <Message>
     You haven't ordered anything yet. <Link to='/'>Start shopping</Link>
    </Message>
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
  </>
 );
};

export default MyOrdersScreen;
