import type { FbProfile } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Waiting } from '../components/Spinner.tsx';
import { Intro } from './Profile.tsx';

export default function About() {
  const { data: profile, error } = useApi<FbProfile>('/api/facebook/profile');
  if (!profile) return <Waiting error={error} />;
  return (
    <div className="fb-about">
      <Intro profile={profile} />
      <div className="fb-card">
        <h2>Profile details</h2>
        <dl className="fb-dl">
          {profile.fields.map((f, i) => (
            <div key={i}>
              <dt>{f.label}</dt>
              <dd>{f.href ? <a href={f.href} target="_blank" rel="noreferrer">{f.value}</a> : f.value.split(' · ').map((v, j) => <div key={j}>{v}</div>)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
