import { Browser } from '../components/Browser.tsx';

export default function Information() {
  return (
    <div className="fb-info-page">
      <Browser platforms={['facebook', 'messenger']} base="/facebook/information" title="Your information" theme="fb" />
    </div>
  );
}
