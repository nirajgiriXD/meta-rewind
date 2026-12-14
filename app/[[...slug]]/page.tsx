import { ClientApp } from './client.tsx';

// Every address that is not an API route opens the app; the app's own router picks the page.
export default function Page() {
  return <ClientApp />;
}
