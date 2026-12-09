"use client";

interface ClassicPaginationProps {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}

export function ClassicPagination({
  page,
  totalPages,
  total,
  onPageChange,
}: ClassicPaginationProps) {
  if (total === 0) return null;

  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  const pages: number[] = [];
  for (let i = start; i <= end; i += 1) {
    pages.push(i);
  }

  return (
    <nav className="retro-pagination" aria-label="Pagination">
      <span>
        Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({total} total)
      </span>
      <div className="retro-pagination-pages">
        <button
          type="button"
          className="retro-page-btn"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          &laquo; Prev
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            className={`retro-page-btn${p === page ? " retro-page-btn-active" : ""}`}
            aria-current={p === page ? "page" : undefined}
            onClick={() => onPageChange(p)}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          className="retro-page-btn"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next &raquo;
        </button>
      </div>
    </nav>
  );
}
