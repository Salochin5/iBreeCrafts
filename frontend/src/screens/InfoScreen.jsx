import { useEffect, useRef } from "react";
import { Link, useParams } from "react-router";
import Meta from "../components/Meta";
import Loader from "../components/Loader";
import useStore from "../hooks/useStore";
import { INFO_PAGES, INFO_LINKS } from "../content/infoPages";

/** The shop's help and policy pages: /info/how-it-works, /info/delivery... */
const InfoScreen = () => {
 const { page } = useParams();
 const store = useStore();
 const info = INFO_PAGES[page];
 const nav = useRef(null);

 // On a phone the page links scroll sideways: keep the open one in view.
 useEffect(() => {
  nav.current?.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "center" });
 }, [page]);

 if (!info) {
  return (
   <div className='info-page'>
    <h1>Page not found</h1>
    <p>
     Try <Link to='/info/how-it-works'>How it works</Link> or go back to the <Link to='/'>shop</Link>.
    </p>
   </div>
  );
 }

 return (
  <div className='info-wrap'>
   <Meta title={info.title} description={info.description} />
   <nav className='info-nav' aria-label='Help pages' ref={nav}>
    {INFO_LINKS.map(([slug, label]) => (
     <Link key={slug} to={`/info/${slug}`} className={slug === page ? "active" : undefined}>
      {label}
     </Link>
    ))}
   </nav>
   <article className='info-page' data-testid='info-page'>
    <h1>{info.title}</h1>
    {store.isLoading ? <Loader /> : info.render(store)}
   </article>
  </div>
 );
};

export default InfoScreen;
