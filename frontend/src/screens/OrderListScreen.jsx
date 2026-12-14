import { Link } from "react-router";
import { Table, Button } from "react-bootstrap";
import Message from "../components/Message";
import Loader from "../components/Loader";
import Meta from "../components/Meta";
import { useGetOrdersQuery } from "../slices/ordersApi";
import { errorMessage, formatPrice, paymentLabel } from "../utils/format";
import { statusLabel } from "../utils/tracking";

const NotYet = () => <i className='fas fa-times' style={{ color: "red" }}></i>;

const OrderListScreen = () => {
 const { data: orders, isLoading, error } = useGetOrdersQuery();

 return (
  <>
   <Meta title='Admin: Orders' />
   <h1>ORDERS</h1>
   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <Table striped bordered hover responsive className='table-sm'>
     <thead>
      <tr>
       <th>ID</th>
       <th>USER</th>
       <th>DATE</th>
       <th>TOTAL</th>
       <th>METHOD</th>
       <th>PAID</th>
       <th>STATUS</th>
       <th></th>
      </tr>
     </thead>
     <tbody>
      {orders.map((order) => (
       <tr key={order._id}>
        <td>{order._id}</td>
        <td>{order.user && order.user.name}</td>
        <td>{order.createdAt.substring(0, 10)}</td>
        <td>{formatPrice(order.totalPrice, order.currency)}</td>
        <td>{paymentLabel(order.paymentMethod)}</td>
        <td>{order.isPaid ? order.paidAt.substring(0, 10) : <NotYet />}</td>
        <td>{statusLabel(order)}</td>
        <td>
         <Button
          as={Link}
          to={`/order/${order._id}`}
          style={{ backgroundColor: "#e69500" }}
          className='btn-sm my-2'
         >
          DETAILS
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

export default OrderListScreen;
