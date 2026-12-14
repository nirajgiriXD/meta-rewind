import { Browser } from '../components/Browser.tsx';

export default function Activity() {
  return <Browser platforms={['instagram']} base="/instagram/activity" title="Your activity" theme="ig" />;
}
