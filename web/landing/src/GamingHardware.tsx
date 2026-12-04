export function ProxyAppliance() {
  return (
    <svg className="hardware-drawing" viewBox="0 0 176 166" aria-hidden="true">
      <rect className="hardware-shell" x="10" y="8" width="156" height="144" rx="16" />
      {[0, 1, 2].map((bay) => (
        <g key={bay} transform={`translate(0 ${bay * 41})`}>
          <rect className="hardware-panel" x="21" y="22" width="134" height="34" rx="7" />
          <circle
            className="activity-light"
            cx="35"
            cy="39"
            r="3"
            style={{ animationDelay: `${-bay * 0.6}s` }}
          />
          <circle className="hardware-status" cx="46" cy="39" r="2" />
          {[0, 1, 2, 3, 4, 5, 6].map((vent) => (
            <path key={vent} className="hardware-detail" d={`M ${78 + vent * 9} 34 v 10`} />
          ))}
        </g>
      ))}
      <path className="hardware-foot" d="M 31 152 v 6 h 20 v -6 M 125 152 v 6 h 20 v -6" />
    </svg>
  );
}

export function GamingComputer({ index }: { index: number }) {
  return (
    <svg className="hardware-drawing" viewBox="0 0 100 112" aria-hidden="true">
      <path className="hardware-foot" d="M 25 102 v 5 h 12 v -5 M 63 102 v 5 h 12 v -5" />
      <rect className="hardware-shell" x="16" y="6" width="68" height="96" rx="12" />
      <rect className="hardware-panel" x="24" y="14" width="52" height="80" rx="7" />
      <circle
        className="activity-light"
        cx="50"
        cy="23"
        r="2.5"
        style={{ animationDelay: `${-index * 0.7}s` }}
      />
      {[45, 77].map((center) => (
        <g key={center} transform={`translate(50 ${center})`}>
          <circle className="hardware-fan-ring" r="13" />
          {[0, 120, 240].map((angle) => (
            <path
              key={angle}
              className="hardware-fan-blade"
              transform={`rotate(${angle})`}
              d="M 0 -2 C -10 -12 -14 1 -3 3 C 0 4 3 0 0 -2 Z"
            />
          ))}
          <circle className="hardware-status" r="2.5" />
        </g>
      ))}
    </svg>
  );
}
