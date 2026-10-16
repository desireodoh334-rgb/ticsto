import styles from './Alert.module.css';

// Red is the brand color, so feedback never relies on color alone:
// every alert has an icon, a visible label and a message.
const VARIANTS = {
  error: { label: 'Error', role: 'alert', icon: 'M12 2 1 21h22L12 2Zm0 6 .01 6M12 17.5v.01' },
  warning: { label: 'Warning', role: 'status', icon: 'M12 2 1 21h22L12 2Zm0 6 .01 6M12 17.5v.01' },
  success: { label: 'Success', role: 'status', icon: 'M4 12.5 9.5 18 20 6' },
};

export default function Alert({ variant = 'error', title, children }) {
  const { label, role, icon } = VARIANTS[variant];
  return (
    <div className={`${styles.alert} ${styles[variant]}`} role={role}>
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d={icon} />
      </svg>
      <div>
        <p className={styles.title}>
          {title ?? label}
          {title && <span className="visually-hidden"> ({label})</span>}
        </p>
        {children && <div className={styles.body}>{children}</div>}
      </div>
    </div>
  );
}
