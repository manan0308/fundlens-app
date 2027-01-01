type Props = {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
};

export default function Pager({ page, size, total, onPage }: Props) {
  if (total <= size) return null;
  const from = page * size;
  const to = Math.min(total, from + size);
  return (
    <div className="pager">
      <span>
        {from + 1} to {to} of {total}
      </span>
      <button className="pill" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <button className="pill" disabled={to === total} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}
