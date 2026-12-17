import { useDispatch, useSelector } from "react-redux";
import { Link, useNavigate } from "react-router";
import { Navbar, Nav, Container, NavDropdown } from "react-bootstrap";
import SearchBox from "./SearchBox";
import CurrencySwitcher from "./CurrencySwitcher";
import ThemeToggle from "./ThemeToggle";
import BrandName from "./BrandName";
import useStore from "../hooks/useStore";
import useMyRequestsBadge from "../hooks/useMyRequestsBadge";
import useWaitingRequests from "../hooks/useWaitingRequests";
import { forgetLogin, useGetSessionQuery, useLogoutMutation } from "../slices/usersApi";

const CartCount = () => {
 const count = useSelector((state) => state.cart.cartItems.reduce((n, i) => n + i.qty, 0));
 return count > 0 ? <span className='count'>{count}</span> : null;
};

const Header = () => {
 const dispatch = useDispatch();
 const navigate = useNavigate();
 const { data: userInfo } = useGetSessionQuery();
 const { storeName, logoUrl, productRequests } = useStore();
 const isAdmin = Boolean(userInfo?.isAdmin);
 const quotedCount = useMyRequestsBadge(Boolean(userInfo && productRequests && !isAdmin));
 const waitingCount = useWaitingRequests(Boolean(isAdmin && productRequests));
 const [logout] = useLogoutMutation();

 const logoutHandler = async () => {
  try {
   await logout().unwrap();
  } finally {
   // Same render batch: the private page unmounts before the cache is
   // cleared, so it never refetches without a login.
   navigate("/login");
   dispatch(forgetLogin());
  }
 };

 return (
  <header className='site-header'>
   <Navbar expand='lg' collapseOnSelect className='site-nav'>
    <Container>
     <Navbar.Brand as={Link} to='/'>
      <BrandName storeName={storeName} logoUrl={logoUrl} />
     </Navbar.Brand>
     <div className='d-flex align-items-center gap-2 d-lg-none ms-auto'>
      <ThemeToggle />
      <Link to='/cart' className='icon-btn' aria-label='Open cart'>
       <i className='fas fa-shopping-bag'></i>
       <CartCount />
      </Link>
     </div>
     <Navbar.Toggle aria-controls='basic-navbar-nav' className='ms-2' />
     <Navbar.Collapse id='basic-navbar-nav'>
      <SearchBox className='d-none d-lg-flex mx-lg-4' />
      <Nav className='align-items-lg-center ms-auto gap-lg-1'>
       <CurrencySwitcher />
       {productRequests && isAdmin && (
        <Nav.Link as={Link} to='/admin/requests' className='nav-accent'>
         <i className='fas fa-inbox me-1'></i> Requests to price
         {waitingCount > 0 && (
          <span className='count ms-1' title='Requests waiting for a price'>
           {waitingCount}
          </span>
         )}
        </Nav.Link>
       )}
       {productRequests && !isAdmin && (
        <Nav.Link as={Link} to='/request' className='nav-accent'>
         <i className='fas fa-plus me-1'></i> Request a product
         {quotedCount > 0 && (
          <span className='count ms-1' title='Prices waiting for you'>
           {quotedCount}
          </span>
         )}
        </Nav.Link>
       )}
       {userInfo ? (
        <NavDropdown title={userInfo.name} id='username' align='end'>
         <NavDropdown.Item as={Link} to='/profile'>
          <i className='fas fa-user me-2' aria-hidden='true'></i>Profile
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/orders'>
          <i className='fas fa-box me-2' aria-hidden='true'></i>Orders
         </NavDropdown.Item>
         <NavDropdown.Divider />
         <NavDropdown.Item onClick={logoutHandler}>
          <i className='fas fa-sign-out-alt me-2' aria-hidden='true'></i>Logout
         </NavDropdown.Item>
        </NavDropdown>
       ) : (
        <Nav.Link as={Link} to='/login'>
         Sign In
        </Nav.Link>
       )}
       {userInfo && userInfo.isAdmin && (
        <NavDropdown title='Admin' id='adminmenu' align='end'>
         <NavDropdown.Item as={Link} to='/'>
          Dashboard
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/userlist'>
          Users
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/productlist'>
          Products
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/orderlist'>
          Orders
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/requests'>
          Requests
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/settings'>
          Settings
         </NavDropdown.Item>
        </NavDropdown>
       )}
       <Nav.Link as={Link} to='/cart' className='cart-pill d-none d-lg-flex'>
        <i className='fas fa-shopping-bag'></i> Cart
        <CartCount />
       </Nav.Link>
       <ThemeToggle className='d-none d-lg-inline-flex ms-lg-1' />
      </Nav>
     </Navbar.Collapse>
    </Container>
   </Navbar>
   <Container className='d-lg-none pb-3'>
    <SearchBox />
   </Container>
  </header>
 );
};

export default Header;
