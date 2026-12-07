import { clsx } from 'clsx';

/** The assistant's "presence" indicator. */
export default function Orb({ active = false, size = 36 }: { active?: boolean; size?: number }) {
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div className={clsx('absolute inset-0 rounded-full bg-sky-400/20 blur-md', active && 'orb-pulse')} />
      <div className="absolute inset-0 rounded-full border-2 border-sky-400/80" />
      <div className={clsx('absolute inset-[30%] rounded-full bg-sky-400', active && 'orb-pulse')} />
    </div>
  );
}
