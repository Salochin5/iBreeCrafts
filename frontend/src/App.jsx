import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router";
import { Container } from "react-bootstrap";
import Header from "./components/Header";
import Footer from "./components/Footer";
import Loader from "./components/Loader";
import StoreTheme from "./components/StoreTheme";
import ScrollToTop from "./components/ScrollToTop";
import { PrivateRoute, AdminRoute } from "./components/RouteGuards";
import HomeScreen from "./screens/HomeScreen";
import ProductScreen from "./screens/ProductScreen";
import CartScreen from "./screens/CartScreen";
import LoginScreen from "./screens/LoginScreen";
import RegisterScreen from "./screens/RegisterScreen";
import ProfileScreen from "./screens/ProfileScreen";
import MyOrdersScreen from "./screens/MyOrdersScreen";
import ShippingScreen from "./screens/ShippingScreen";
import PaymentScreen from "./screens/PaymentScreen";
import PlaceOrderScreen from "./screens/PlaceOrderScreen";
import OrderScreen from "./screens/OrderScreen";
import RequestScreen from "./screens/RequestScreen";
import RequestDetailsScreen from "./screens/RequestDetailsScreen";
import InfoScreen from "./screens/InfoScreen";

// Admin screens load only when an admin opens them.
const UserListScreen = lazy(() => import("./screens/UserListScreen"));
const UserEditScreen = lazy(() => import("./screens/UserEditScreen"));
const ProductListScreen = lazy(() => import("./screens/ProductListScreen"));
const ProductEditScreen = lazy(() => import("./screens/ProductEditScreen"));
const OrderListScreen = lazy(() => import("./screens/OrderListScreen"));
const SettingsScreen = lazy(() => import("./screens/SettingsScreen"));
const RequestListScreen = lazy(() => import("./screens/RequestListScreen"));

function App() {
 return (
  <>
   <StoreTheme />
   <ScrollToTop />
   <Header />
   <main>
    <Container>
     <Suspense fallback={<Loader />}>
     <Routes>
      <Route path='/' element={<HomeScreen />} />
      <Route path='/search/:keyword' element={<HomeScreen />} />
      <Route path='/page/:pageNumber' element={<HomeScreen />} />
      <Route path='/search/:keyword/page/:pageNumber' element={<HomeScreen />} />
      <Route path='/category/:category' element={<HomeScreen />} />
      <Route path='/category/:category/page/:pageNumber' element={<HomeScreen />} />
      <Route path='/product/:id' element={<ProductScreen />} />
      <Route path='/cart/:id?' element={<CartScreen />} />
      <Route path='/login' element={<LoginScreen />} />
      <Route path='/register' element={<RegisterScreen />} />
      <Route path='/info/:page' element={<InfoScreen />} />

      <Route element={<PrivateRoute />}>
       <Route path='/shipping' element={<ShippingScreen />} />
       <Route path='/payment' element={<PaymentScreen />} />
       <Route path='/placeorder' element={<PlaceOrderScreen />} />
       <Route path='/order/:id' element={<OrderScreen />} />
       <Route path='/profile' element={<ProfileScreen />} />
       <Route path='/orders' element={<MyOrdersScreen />} />
       <Route path='/request' element={<RequestScreen />} />
       <Route path='/request/:id' element={<RequestDetailsScreen />} />
      </Route>

      <Route element={<AdminRoute />}>
       <Route path='/admin/userlist' element={<UserListScreen />} />
       <Route path='/admin/user/:id/edit' element={<UserEditScreen />} />
       <Route path='/admin/productlist' element={<ProductListScreen />} />
       <Route path='/admin/productlist/:pageNumber' element={<ProductListScreen />} />
       <Route path='/admin/product/:id/edit' element={<ProductEditScreen />} />
       <Route path='/admin/orderlist' element={<OrderListScreen />} />
       <Route path='/admin/settings' element={<SettingsScreen />} />
       <Route path='/admin/requests' element={<RequestListScreen />} />
      </Route>
     </Routes>
     </Suspense>
    </Container>
   </main>
   <Footer />
  </>
 );
}

export default App;
