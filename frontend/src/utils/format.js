// Display only: every amount shown comes from the server already worked out.
export const formatPrice = (amount) =>
 amount == null || Number.isNaN(Number(amount)) ? "" : `$${Number(amount).toFixed(2)}`;

export const errorMessage = (error) =>
 error?.data?.message || error?.error || error?.message || "Something went wrong";

// ?redirect=shipping -> "/shipping". Always a path inside this app.
export const safeRedirect = (value) => {
 if (!value) return "/";
 return `/${String(value).replace(/^[/\\]+/, "")}`;
};
