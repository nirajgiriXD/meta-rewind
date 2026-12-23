export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status">
      <span className="spinner" />
      {label && <span>{label}</span>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

/** While a page loads: a spinner, or what went wrong. */
export function Waiting({ error }: { error?: string }) {
  return error ? <ErrorBox error={error} /> : <Spinner />;
}

export function ErrorBox({ error }: { error: string }) {
  return <div className="error-box">Something went wrong: {error}</div>;
}
