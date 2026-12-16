import { useGetSettingsQuery } from "../slices/settingsApi";

// Used while the settings load (and if they fail): neutral, never a brand.
const FALLBACK = {
 storeName: "",
 tagline: "",
 logoUrl: "",
 hero: {},
 colors: {},
 contact: {},
 displayCurrency: "",
 chargeCurrency: "",
 exchangeRate: 1,
 viewCurrencies: [],
 deliveryZones: [],
 paymentMethods: { paypal: false, manual: false, mpesa: false },
 productRequests: false,
 manualPaymentInstructions: "",
 serviceFollowUp: "",
};

// The server puts the shop's name and logo in the page, so the header shows
// them at once instead of a blank space while the settings load.
const pageMeta = (name) =>
 typeof document === "undefined"
  ? ""
  : document.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? "";

/** The store's public settings (name, currency, contact...). */
export default function useStore() {
 const { data, isLoading } = useGetSettingsQuery();
 const early = data ? {} : { storeName: pageMeta("store-name"), logoUrl: pageMeta("store-logo") };
 return { ...FALLBACK, ...early, ...data, isLoading };
}
