export function GripIcon() {
  return (
    <svg className="grip-icon" width="14" height="18" viewBox="0 0 14 18" aria-hidden="true">
      {[3, 9, 15].flatMap((cy) =>
        [4, 10].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.35" fill="currentColor" />),
      )}
    </svg>
  );
}