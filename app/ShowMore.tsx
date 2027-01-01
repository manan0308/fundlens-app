type Props = {
  shown: number;
  total: number;
  first: number;
  onChange: (count: number) => void;
};
const STEP = 50;

export default function ShowMore({ shown, total, first, onChange }: Props) {
  if (total <= first) return null;
  const next = Math.min(total, shown + STEP);
  return (
    <button
      className="pill"
      onClick={() => onChange(shown >= total ? first : next)}
    >
      {shown >= total
        ? "Show fewer"
        : next === total
          ? `Show all ${total}`
          : `Show ${next - shown} more`}
    </button>
  );
}
