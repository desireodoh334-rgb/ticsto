// The user fields the API sends to the browser.
export function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    country: user.country,
    phone: user.phone ?? '',
    emailVerified: user.emailVerified,
    // Saved delivery address(es), for prefilling checkout. Only sent to the user themselves.
    addresses: (user.addresses ?? []).map(({ fullName, phone, line1, line2, city, region, postalCode, country }) => ({ fullName, phone, line1, line2, city, region, postalCode, country })),
  };
}
