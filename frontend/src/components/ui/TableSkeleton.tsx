import React from 'react';

interface TableSkeletonProps {
  columns: number;
  rows?: number;
}

/**
 * Static skeleton rows for loading tables — zero spinners per UI Spec Page 23 and Unslop motion rules.
 */
export const TableSkeleton: React.FC<TableSkeletonProps> = ({ columns, rows = 5 }) => {
  return (
    <div className="divide-y divide-[#EEF2F6]" aria-busy="true" aria-label="Loading table rows">
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          key={rowIdx}
          className="grid gap-4 px-4 py-3"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }).map((__, colIdx) => (
            <div key={colIdx} className="h-4 rounded bg-[#EDF0F3]" />
          ))}
        </div>
      ))}
    </div>
  );
};
