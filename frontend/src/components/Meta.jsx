import useStore from "../hooks/useStore";

// React 19 moves <title> and <meta> rendered anywhere into <head>.
// `title` is the page's own title; the store name is added from settings.
const Meta = ({ title, description, keywords }) => {
 const { storeName, tagline } = useStore();
 const full = title ? (storeName ? `${title} | ${storeName}` : title) : storeName;
 return (
  <>
   <title>{full}</title>
   <meta name='description' content={description ?? tagline} />
   {keywords && <meta name='keywords' content={keywords} />}
  </>
 );
};

export default Meta;
