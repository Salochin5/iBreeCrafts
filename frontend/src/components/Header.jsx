import { useDispatch } from "react-redux";
import { Link, useNavigate } from "react-router";
import { Navbar, Nav, Container, NavDropdown } from "react-bootstrap";
import SearchBox from "./SearchBox";
import CurrencySwitcher from "./CurrencySwitcher";
import useStore from "../hooks/useStore";
import { forgetLogin, useGetSessionQuery, useLogoutMutation } from "../slices/usersApi";

const Header = () => {
 const dispatch = useDispatch();
 const navigate = useNavigate();
 const { data: userInfo } = useGetSessionQuery();
 const { storeName, logoUrl } = useStore();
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
  <header>
   <Navbar bg='dark' variant='dark' expand='lg' collapseOnSelect>
    <Container>
     <Navbar.Brand as={Link} to='/'>
      {logoUrl ? (
       <img src={logoUrl} alt={storeName} className='logo' />
      ) : (
       <span className='store-name'>{storeName}</span>
      )}
     </Navbar.Brand>
     <Navbar.Toggle aria-controls='basic-navbar-nav' />
     <Navbar.Collapse id='basic-navbar-nav'>
      <SearchBox />
      <Nav className='align-items-lg-center'>
       <CurrencySwitcher />
       <Nav.Link as={Link} to='/cart'>
        <i className='fas fa-shopping-cart'></i> Cart
       </Nav.Link>
       {userInfo ? (
        <NavDropdown title={userInfo.name} id='username'>
         <NavDropdown.Item as={Link} to='/profile'>
          Profile
         </NavDropdown.Item>
         <NavDropdown.Item onClick={logoutHandler}>Logout</NavDropdown.Item>
        </NavDropdown>
       ) : (
        <Nav.Link as={Link} to='/login'>
         <i className='fas fa-user'></i> Sign In
        </Nav.Link>
       )}
       {userInfo && userInfo.isAdmin && (
        <NavDropdown title='Admin' id='adminmenu'>
         <NavDropdown.Item as={Link} to='/admin/userlist'>
          Users
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/productlist'>
          Products
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/orderlist'>
          Orders
         </NavDropdown.Item>
         <NavDropdown.Item as={Link} to='/admin/settings'>
          Settings
         </NavDropdown.Item>
        </NavDropdown>
       )}
      </Nav>
     </Navbar.Collapse>
    </Container>
   </Navbar>
  </header>
 );
};

export default Header;
