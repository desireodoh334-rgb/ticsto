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
  };
}
