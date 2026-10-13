import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext.jsx';

const ROLE_LABELS = { buyer: 'Buyer', seller: 'Seller', admin: 'Admin' };

export default function AccountOverview() {
  const { user } = useAuth();
  return (
    <>
      <title>My account · TICSTO</title>
      <h1>Hello, {user.name}</h1>
      <dl>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Account type</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
      </dl>
      <p>
        <Link to="/account/profile">Edit your details</Link>
      </p>
    </>
  );
}
