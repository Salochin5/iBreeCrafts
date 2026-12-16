import { Link } from "react-router";
import Loader from "./Loader";
import Message from "./Message";
import Meta from "./Meta";
import useStore from "../hooks/useStore";
import { useGetDashboardQuery } from "../slices/dashboardApi";
import { useGetSessionQuery } from "../slices/usersApi";
import { errorMessage, formatPrice, paymentLabel, siteOf } from "../utils/format";

// The admin's front page: what sold, and what needs the shop next.

const greeting = (hour) => (hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");

const shortDate = (value) =>
 new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short" });

const ago = (value) => {
 const mins = Math.round((Date.now() - new Date(value)) / 60000);
 if (mins < 1) return "just now";
 if (mins < 60) return `${mins} min ago`;
 const hours = Math.round(mins / 60);
 if (hours < 24) return `${hours} h ago`;
 const days = Math.round(hours / 24);
 return days === 1 ? "yesterday" : `${days} days ago`;
};

const money = (amount, currency) =>
 formatPrice(amount, currency).replace(/\.00$/, "");

const Tile = ({ tone, icon, label, value, note, to }) => {
 const body = (
  <>
   <span className='dash-tile-icon'>
    <i className={`fas ${icon}`}></i>
   </span>
   <span className='dash-tile-label'>{label}</span>
   <strong className='dash-tile-value'>{value}</strong>
   {note && <small className='dash-tile-note'>{note}</small>}
  </>
 );
 return to ? (
  <Link to={to} className={`dash-tile tone-${tone}`}>
   {body}
  </Link>
 ) : (
  <div className={`dash-tile tone-${tone}`}>{body}</div>
 );
};

const WeekChart = ({ days, currency }) => {
 const top = Math.max(...days.map((d) => d.total), 0);
 return (
  <div className='dash-chart' role='img' aria-label='Sales for the last 7 days'>
   {top === 0 && <p className='dash-chart-empty'>No paid orders this week yet. The bars fill in as money comes in.</p>}
   {days.map((d, i) => {
    const date = new Date(`${d.day}T12:00:00`);
    const today = i === days.length - 1;
    const height = top ? Math.max(4, Math.round((d.total / top) * 100)) : 4;
    return (
     <div key={d.day} className={`dash-bar${today ? " is-today" : ""}`} title={`${money(d.total, currency)} · ${d.orders} paid`}>
      <span className='dash-bar-value'>{d.total ? money(d.total, "") : ""}</span>
      <span className='dash-bar-fill' style={{ height: `${height}%` }}></span>
      <span className='dash-bar-day'>{today ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" })}</span>
     </div>
    );
   })}
  </div>
 );
};

const Panel = ({ icon, tone, title, count, to, linkText, empty, children }) => (
 <section className={`dash-panel tone-${tone}`}>
  <header>
   <span className='dash-panel-icon'>
    <i className={`fas ${icon}`}></i>
   </span>
   <h3>{title}</h3>
   {count > 0 && <span className='dash-count'>{count}</span>}
   {to && (
    <Link to={to} className='dash-more'>
     {linkText} <i className='fas fa-arrow-right'></i>
    </Link>
   )}
  </header>
  {count > 0 ? (
   <ul className='dash-list'>{children}</ul>
  ) : (
   <p className='dash-empty'>
    <i className='fas fa-check-circle'></i> {empty}
   </p>
  )}
 </section>
);

const AdminHome = () => {
 const { storeName } = useStore();
 const { data: userInfo } = useGetSessionQuery();
 const { data, isLoading, error } = useGetDashboardQuery(undefined, {
  pollingInterval: 60000,
  refetchOnMountOrArgChange: true,
  refetchOnFocus: true,
 });
 const firstName = userInfo?.name?.split(" ")[0] ?? "";
 const now = new Date();

 return (
  <div className='dash'>
   <Meta title='Dashboard' />
   <section className='dash-hello'>
    <div>
     <span className='eyebrow'>
      {now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
     </span>
     <h1>
      {greeting(now.getHours())}
      {firstName && <em>, {firstName}</em>}
     </h1>
     <p className='lead'>Here's how {storeName || "the shop"} is doing and what needs you next.</p>
    </div>
    <div className='dash-hello-actions'>
     <Link to='/admin/productlist' className='btn btn-primary'>
      <i className='fas fa-box'></i> Products
     </Link>
     <Link to='/?shop=1' className='btn btn-outline-secondary'>
      <i className='fas fa-store'></i> See the shop as a buyer
     </Link>
    </div>
   </section>

   {isLoading ? (
    <Loader />
   ) : error ? (
    <Message variant='danger'>{errorMessage(error)}</Message>
   ) : (
    <>
     <section className='dash-tiles'>
      <Tile
       tone='green'
       icon='fa-coins'
       label='Sales today'
       value={money(data.sales.today, data.currency)}
       note={data.sales.todayOrders === 1 ? "1 paid order" : `${data.sales.todayOrders} paid orders`}
       to='/admin/orderlist'
      />
      <Tile
       tone='orange'
       icon='fa-tags'
       label='Requests to price'
       value={data.requests.waiting}
       note={
        data.requests.draftsReady
         ? `${data.requests.draftsReady} priced by ${data.scoutName || "Millie"}, ready for you`
         : data.requests.waiting
         ? "Waiting for a price"
         : "Nothing waiting"
       }
       to='/admin/requests'
      />
      <Tile
       tone='blue'
       icon='fa-hand-holding-usd'
       label='Payments to confirm'
       value={data.payments.toConfirm.length}
       note={data.payments.unpaid ? `${data.payments.unpaid} unpaid in the last 2 weeks` : "No unpaid orders"}
      />
      <Tile
       tone='purple'
       icon='fa-truck'
       label='Ready to ship'
       value={data.shipping.count}
       note={data.shipping.count ? "Paid and waiting to go out" : "All sent"}
      />
     </section>

     <section className='dash-week'>
      <header>
       <div>
        <h2>Last 7 days</h2>
        <p>
         <strong>{money(data.sales.week, data.currency)}</strong> from {data.sales.weekOrders} paid{" "}
         {data.sales.weekOrders === 1 ? "order" : "orders"}
        </p>
       </div>
      </header>
      <WeekChart days={data.sales.byDay} currency={data.currency} />
     </section>

     <div className='dash-panels'>
      <Panel
       icon='fa-tags'
       tone='orange'
       title='Requests to price'
       count={data.requests.waiting}
       to='/admin/requests'
       linkText='All requests'
       empty='No requests waiting for a price.'
      >
       {data.requests.latest.map((r) => (
        <li key={r._id}>
         <div className='dash-item-main'>
          <b>{siteOf(r.url)}</b>
          <small>
           {r.qty > 1 ? `${r.qty} × ` : ""}
           {r.details ? r.details.slice(0, 60) : "No details"}
           {r.screenshots > 0 && (
            <>
             {" "}
             · <i className='fas fa-camera'></i> {r.screenshots}
            </>
           )}{" "}
           · {ago(r.createdAt)}
          </small>
         </div>
         {r.draft ? (
          r.draft.unavailable ? (
           <span className='dash-pill is-warn'>Price by hand</span>
          ) : (
           <span className='dash-pill is-ok'>
            {data.scoutName || "Millie"}: {money(r.draft.total, r.draft.currency)}
           </span>
          )
         ) : null}
         <Link to={`/request/${r._id}`} className='btn btn-primary btn-sm'>
          Price it
         </Link>
        </li>
       ))}
      </Panel>

      <Panel
       icon='fa-hand-holding-usd'
       tone='blue'
       title='Payments to confirm'
       count={data.payments.toConfirm.length}
       empty='No buyer is waiting for you to confirm a payment.'
      >
       {data.payments.toConfirm.map((o) => (
        <li key={o._id}>
         <div className='dash-item-main'>
          <b>
           {o.buyer || "Buyer"} · {money(o.total, o.currency)}
          </b>
          <small>
           Says paid {ago(o.paymentReportedAt)}
           {o.paymentReportNote ? ` · ${o.paymentReportNote.slice(0, 60)}` : ""}
          </small>
         </div>
         <Link to={`/order/${o._id}`} className='btn btn-primary btn-sm'>
          Check
         </Link>
        </li>
       ))}
      </Panel>

      <Panel
       icon='fa-truck'
       tone='purple'
       title='Ready to ship'
       count={data.shipping.count}
       to='/admin/orderlist'
       linkText='All orders'
       empty='Every paid order is on its way.'
      >
       {data.shipping.oldest.map((o) => (
        <li key={o._id}>
         <div className='dash-item-main'>
          <b>
           {o.buyer || "Buyer"} · {o.items === 1 ? o.firstItem : `${o.items} items`}
          </b>
          <small>Paid {o.paidAt ? ago(o.paidAt) : ""}</small>
         </div>
         <Link to={`/order/${o._id}`} className='btn btn-outline-secondary btn-sm'>
          Ship
         </Link>
        </li>
       ))}
      </Panel>

      <Panel
       icon='fa-box-open'
       tone='red'
       title='Running low'
       count={data.lowStock.length}
       to='/admin/productlist'
       linkText='Products'
       empty='Stock looks healthy.'
      >
       {data.lowStock.map((p) => (
        <li key={p._id}>
         <img src={p.image} alt='' className='dash-thumb' />
         <div className='dash-item-main'>
          <b>{p.name}</b>
          <small>{p.countInStock === 0 ? "Sold out" : `${p.countInStock} left`}</small>
         </div>
         <Link to={`/admin/product/${p._id}/edit`} className='btn btn-outline-secondary btn-sm'>
          Restock
         </Link>
        </li>
       ))}
      </Panel>
     </div>

     <section className='dash-recent'>
      <header>
       <h2>Latest orders</h2>
       <Link to='/admin/orderlist' className='dash-more'>
        All orders <i className='fas fa-arrow-right'></i>
       </Link>
      </header>
      {data.recentOrders.length === 0 ? (
       <p className='dash-empty'>No orders yet. They'll show here as they come in.</p>
      ) : (
       <ul className='dash-list'>
        {data.recentOrders.map((o) => (
         <li key={o._id}>
          <div className='dash-item-main'>
           <b>
            <Link to={`/order/${o._id}`}>{o.buyer || "Buyer"}</Link> · {money(o.total, o.currency)}
           </b>
           <small>
            {shortDate(o.createdAt)} · {paymentLabel(o.paymentMethod)}
           </small>
          </div>
          <span className={`dash-pill ${o.isPaid ? "is-ok" : "is-warn"}`}>
           {o.isDelivered ? "Delivered" : o.isPaid ? "Paid" : o.paymentReportedAt ? "Says paid" : "Not paid"}
          </span>
         </li>
        ))}
       </ul>
      )}
     </section>
    </>
   )}
  </div>
 );
};

export default AdminHome;
