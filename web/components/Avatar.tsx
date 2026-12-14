import { useContext } from 'react';
import { OverviewContext } from '../owner.tsx';
import { colorFor, initials, thumb } from '../util.ts';

/** A person's picture. Meta's exports only include your own, so everyone else gets coloured initials. */
export function Avatar({ name, src, size = 40, ring }: { name: string; src?: string; size?: number; ring?: 'story' | 'seen' }) {
  const owner = useContext(OverviewContext)?.owner;
  if (!src && owner?.avatar && owner.names.some((n) => n.toLowerCase() === name.toLowerCase())) src = owner.avatar;
  const inner = src ? (
    <img className="avatar" src={thumb(src, size > 120 ? 640 : size > 60 ? 320 : 160)} alt={name} style={{ width: size, height: size }} />
  ) : (
    <span className="avatar avatar-initials" style={{ width: size, height: size, background: colorFor(name), fontSize: size * 0.38 }} aria-label={name}>
      {initials(name)}
    </span>
  );
  if (!ring) return inner;
  return <span className={`avatar-ring avatar-ring-${ring}`}>{inner}</span>;
}

/** Overlapping avatars for group chats. */
export function GroupAvatar({ names, size = 40 }: { names: string[]; size?: number }) {
  const [a, b] = names;
  if (!b) return <Avatar name={a ?? '?'} size={size} />;
  const s = Math.round(size * 0.68);
  return (
    <span className="group-avatar" style={{ width: size, height: size }}>
      <span style={{ top: 0, right: 0 }}><Avatar name={b} size={s} /></span>
      <span style={{ bottom: 0, left: 0 }}><Avatar name={a} size={s} /></span>
    </span>
  );
}
