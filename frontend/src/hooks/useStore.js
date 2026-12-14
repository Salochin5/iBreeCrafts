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

/** The store's public settings (name, currency, contact...). */
export default function useStore() {
 const { data, isLoading } = useGetSettingsQuery();
 return { ...FALLBACK, ...data, isLoading };
}
