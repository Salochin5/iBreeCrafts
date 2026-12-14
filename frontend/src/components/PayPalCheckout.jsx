import { PayPalScriptProvider, PayPalButtons } from "@paypal/react-paypal-js";
import Loader from "./Loader";
import Message from "./Message";
import {
 useGetPayPalConfigQuery,
 useCreatePayPalOrderMutation,
 useCapturePayPalOrderMutation,
} from "../slices/ordersApi";
import { errorMessage } from "../utils/format";

// Loaded lazily, only on an unpaid PayPal order. The server creates the
// PayPal order from the stored charge total and captures it after
// re-checking stock: the browser never sends an amount.
const PayPalCheckout = ({ orderId, currency, onError }) => {
 const { data: config, isLoading, error } = useGetPayPalConfigQuery();
 const [createPayPalOrder] = useCreatePayPalOrderMutation();
 const [capturePayPalOrder, { isLoading: capturing }] = useCapturePayPalOrderMutation();

 if (isLoading) return <Loader />;
 if (error || !config?.clientId) {
  return <Message variant='danger'>PayPal is not available right now.</Message>;
 }

 return (
  <PayPalScriptProvider options={{ clientId: config.clientId, currency, intent: "capture" }}>
   {capturing && <Loader />}
   <PayPalButtons
    style={{ layout: "vertical" }}
    createOrder={async () => {
     onError(null);
     try {
      const { id } = await createPayPalOrder(orderId).unwrap();
      return id;
     } catch (err) {
      onError(errorMessage(err));
      throw err;
     }
    }}
    onApprove={async (data, actions) => {
     try {
      await capturePayPalOrder({ orderId, paypalOrderId: data.orderID }).unwrap();
     } catch (err) {
      // A declined card: let the buyer pick another way to pay.
      if (err?.data?.issue === "INSTRUMENT_DECLINED") return actions.restart();
      onError(errorMessage(err));
     }
    }}
    onError={() => onError((msg) => msg ?? "PayPal could not complete the payment.")}
   />
  </PayPalScriptProvider>
 );
};

export default PayPalCheckout;
