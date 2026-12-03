"use client";

export function WearableDateSelector({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-textSecondary">
      Date
      <input
        type="date"
        aria-label="Wearable summary date"
        value={value}
        disabled={disabled || value === ""}
        onChange={(event) => {
          const next = event.target.value;
          if (next !== "" && next !== value) onChange(next);
        }}
        className="rounded-lg border border-border bg-bg px-3 py-2 text-sm font-medium text-textPrimary disabled:cursor-not-allowed disabled:opacity-45"
      />
    </label>
  );
}
